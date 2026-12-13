"""Wahoo: connect (OAuth 2.0 PKCE), disconnect, and send a workout to the
rider's Wahoo account (ELEMNT / Wahoo app)."""
import secrets
import time
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.http import HttpResponseRedirect
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services import wahoo, wahoo_import
from training.services.exporters import blocking
from training.services.workout_structure import normalize_workout
from training.views.device_export import _format_issues, own_workout
from training.views.garmin import STATE_TTL_SECONDS, _return_path, state_matches


def _back(path, outcome):
    return HttpResponseRedirect(settings.FRONTEND_URL + path + '?' + urlencode({'wahoo': outcome}))


@api_view(['GET'])
def wahoo_status(request):
    athlete = current_athlete(request)
    # Removals that failed earlier are retried whenever the dashboard checks in;
    # a rejected grant disconnects Wahoo here.
    if athlete:
        wahoo.flush_removals(athlete)
        athlete.refresh_from_db()   # the flush may have disconnected Wahoo
    connected = wahoo.is_connected(athlete)
    return Response({'configured': wahoo.is_configured(), 'connected': connected,
                     'pending_removals': wahoo.pending_for_account(athlete).count() if connected else 0})


@api_view(['GET'])
def wahoo_connect(request):
    if not wahoo.is_configured():
        return Response({'detail': 'Wahoo is not configured.'}, status=503)
    state = secrets.token_urlsafe(32)
    verifier, challenge = wahoo.new_pkce_pair()
    request.session['wahoo_oauth'] = {'state': state, 'verifier': verifier, 'user_id': request.user.pk,
                                      'created': time.time(), 'return_to': _return_path(request.GET.get('return_to'))}
    return Response({'auth_url': wahoo.auth_url(state, challenge)})


@api_view(['GET'])
def wahoo_callback(request):
    pending = request.session.pop('wahoo_oauth', None)
    state = request.query_params.get('state', '')
    if (not pending or pending['user_id'] != request.user.pk
            or time.time() - pending['created'] > STATE_TTL_SECONDS
            or not state_matches(state, pending['state'])):
        return Response({'detail': 'Invalid or expired Wahoo authorization. Please connect again.'}, status=400)
    back = pending['return_to']
    code = request.query_params.get('code')
    if request.query_params.get('error') or not code:
        return _back(back, 'cancelled')
    try:
        linked = wahoo.connect(current_athlete(request), code, pending['verifier'])
    except (wahoo.WahooError, requests.RequestException, ValueError):
        return _back(back, 'error')
    return _back(back, 'connected' if linked else 'linked_elsewhere')


@api_view(['POST'])
def wahoo_sync(request):
    athlete = current_athlete(request)
    if not wahoo.is_configured():
        return Response({'detail': 'Wahoo is not configured.'}, status=503)
    try:
        result = wahoo_import.sync_recent(athlete)
    except wahoo_import.WahooImportConsentRequired as err:
        return Response({'detail': str(err)}, status=403)
    except wahoo.WahooPermissionDenied:
        return Response({'detail': 'Reconnect Wahoo and allow workout history, then try again.'}, status=403)
    except wahoo.WahooAuthLost as err:
        return Response({'detail': str(err)}, status=409)
    except wahoo.WahooError as err:
        return Response({'detail': str(err)}, status=502)
    except requests.RequestException:
        return Response({'detail': 'Couldn’t reach Wahoo. Try again in a moment.'}, status=502)
    return Response(result)


@api_view(['POST'])
def wahoo_disconnect(request):
    athlete = current_athlete(request)
    if wahoo.deauthorize(athlete) == 'failed':
        return Response({'detail': 'Couldn’t reach Wahoo to revoke our access, so Wahoo is still connected. '
                                   'Try again in a moment.'}, status=502)
    wahoo.purge_wahoo_data(athlete)
    return Response({'status': 'disconnected'})


@api_view(['POST'])
def send_workout_to_wahoo(request, workout_id):
    workout = own_workout(request, workout_id)
    if not workout:
        return Response({'detail': 'Workout not found'}, status=404)
    if not wahoo.is_configured():
        return Response({'detail': 'Wahoo is not configured.'}, status=503)
    if not wahoo.is_connected(workout.athlete):
        return Response({'detail': 'Connect Wahoo first.', 'code': 'wahoo_not_connected'}, status=409)
    normalized = normalize_workout(workout)
    issues = _format_issues(normalized, 'wahoo', workout.athlete)
    if normalized['status'] != 'ready' or blocking(issues):
        return Response({'detail': ' '.join(i['message'] for i in blocking(issues)) or
                                   'This workout can’t be sent to Wahoo.', 'issues': issues}, status=422)
    try:
        scheduled = wahoo.send_workout(workout)
    except wahoo.WorkoutGone:
        return Response({'detail': 'Workout not found'}, status=404)
    except wahoo.WahooAuthLost as err:
        return Response({'detail': str(err), 'code': 'wahoo_not_connected'}, status=409)
    except wahoo.WahooError as err:
        return Response({'detail': str(err)}, status=502)
    except requests.RequestException:
        return Response({'detail': 'Couldn’t reach Wahoo. Try again in a moment.'}, status=502)
    return Response({'status': 'sent', 'scheduled_date': scheduled.isoformat()})
