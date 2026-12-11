"""Garmin Connect: connect (OAuth 2.0 PKCE), disconnect, and send a workout
to the rider's Garmin calendar through the Training API."""
import secrets
import time
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.http import HttpResponseRedirect
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services import garmin
from training.services.workout_structure import normalize_workout
from training.views.device_export import _format_issues, own_workout
from training.services.exporters import blocking

STATE_TTL_SECONDS = 600


def state_matches(given, expected):
    """Constant-time state check that treats malformed input (non-ASCII, not a
    string) as a mismatch instead of raising."""
    if not isinstance(given, str) or not isinstance(expected, str):
        return False
    return secrets.compare_digest(given.encode(), expected.encode())


def _return_path(value):
    # Only a same-site path, so the callback can't be used as an open redirect.
    if isinstance(value, str) and value.startswith('/') and not value.startswith('//') and '\\' not in value:
        return value.split('?')[0].split('#')[0][:200]
    return '/calendar'


def _back(path, outcome):
    return HttpResponseRedirect(settings.FRONTEND_URL + path + '?' + urlencode({'garmin': outcome}))


@api_view(['GET'])
def garmin_status(request):
    athlete = current_athlete(request)
    # Removals that failed earlier are retried whenever the dashboard checks in;
    # a rejected grant disconnects Garmin here.
    if athlete:
        garmin.flush_removals(athlete)
        athlete.refresh_from_db()   # the flush may have disconnected Garmin
    connected = garmin.is_connected(athlete)
    return Response({'configured': garmin.is_configured(), 'connected': connected,
                     'pending_removals': garmin.pending_for_account(athlete).count() if connected else 0})


@api_view(['GET'])
def garmin_connect(request):
    if not garmin.is_configured():
        return Response({'detail': 'Garmin Connect is not configured.'}, status=503)
    state = secrets.token_urlsafe(32)
    verifier, challenge = garmin.new_pkce_pair()
    request.session['garmin_oauth'] = {'state': state, 'verifier': verifier, 'user_id': request.user.pk,
                                       'created': time.time(), 'return_to': _return_path(request.GET.get('return_to'))}
    return Response({'auth_url': garmin.auth_url(state, challenge)})


@api_view(['GET'])
def garmin_callback(request):
    pending = request.session.pop('garmin_oauth', None)
    state = request.query_params.get('state', '')
    if (not pending or pending['user_id'] != request.user.pk
            or time.time() - pending['created'] > STATE_TTL_SECONDS
            or not state_matches(state, pending['state'])):
        return Response({'detail': 'Invalid or expired Garmin authorization. Please connect again.'}, status=400)
    back = pending['return_to']
    code = request.query_params.get('code')
    if request.query_params.get('error') or not code:
        return _back(back, 'cancelled')
    try:
        linked = garmin.connect(current_athlete(request), code, pending['verifier'])
    except (garmin.GarminError, requests.RequestException, ValueError):
        return _back(back, 'error')
    return _back(back, 'connected' if linked else 'linked_elsewhere')


@api_view(['POST'])
def garmin_disconnect(request):
    athlete = current_athlete(request)
    garmin.deregister(athlete)
    garmin.purge_garmin_data(athlete)
    return Response({'status': 'disconnected'})


@api_view(['POST'])
def send_workout_to_garmin(request, workout_id):
    workout = own_workout(request, workout_id)
    if not workout:
        return Response({'detail': 'Workout not found'}, status=404)
    if not garmin.is_configured():
        return Response({'detail': 'Garmin Connect is not configured.'}, status=503)
    if not garmin.is_connected(workout.athlete):
        return Response({'detail': 'Connect Garmin first.', 'code': 'garmin_not_connected'}, status=409)
    normalized = normalize_workout(workout)
    issues = _format_issues(normalized, 'garmin', workout.athlete)
    if normalized['status'] != 'ready' or blocking(issues):
        return Response({'detail': ' '.join(i['message'] for i in blocking(issues)) or
                                   'This workout can’t be sent to Garmin.', 'issues': issues}, status=422)
    try:
        outcome = garmin.send_workout(workout)
    except garmin.WorkoutGone:
        return Response({'detail': 'Workout not found'}, status=404)
    except garmin.GarminAuthLost as err:
        return Response({'detail': str(err), 'code': 'garmin_not_connected'}, status=409)
    except garmin.GarminError as err:
        return Response({'detail': str(err)}, status=502)
    except requests.RequestException:
        return Response({'detail': 'Couldn’t reach Garmin. Try again in a moment.'}, status=502)
    if outcome == 'superseded':
        return Response({'detail': 'This workout changed while it was being sent. Send it again.'}, status=409)
    return Response({'status': 'sent', 'scheduled_date': workout.scheduled_date.isoformat(),
                     'garmin_workout_id': workout.garmin_workout_id})
