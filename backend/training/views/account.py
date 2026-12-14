"""Data-subject rights and account security: export, deletion, health-data
consent, password reset and email verification."""
import json
from zoneinfo import available_timezones

from django.conf import settings
from django.db import transaction
from django.contrib.auth import get_user_model, logout
from django.contrib.auth.forms import SetPasswordForm
from django.contrib.auth.tokens import default_token_generator
from django.core.serializers.json import DjangoJSONEncoder
from django.forms.models import model_to_dict
from django.http import HttpResponse
from django.utils import timezone
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from training.auth import current_athlete, normalize_email
from training.models import Athlete, CoachNote, RecordedInterval, RideFeedback
from training.services import account
from training.services.challenges import athlete_today
from training.services import garmin, wahoo
from training.services.messaging import announcements_for, links_for
from training.services.strava import deauthorize, purge_strava_data

# Never exported: secrets (every provider's OAuth tokens), and internal
# bookkeeping with no meaning to the rider.
EXPORT_EXCLUDE = {f'{provider}_{kind}_token' for provider in ('strava', 'garmin', 'wahoo')
                  for kind in ('access', 'refresh')}


class AccountEmailThrottle(AnonRateThrottle):
    scope = 'account_email'
    rate = '5/hour'


class ResendVerificationThrottle(UserRateThrottle):
    scope = 'resend_verification'
    rate = '5/hour'


def _rows(queryset):
    return [model_to_dict(obj) for obj in queryset]


@api_view(['GET'])
def export_data(request):
    """Everything stored about the signed-in rider, as a JSON download (GDPR Art. 15/20)."""
    athlete = current_athlete(request)
    user = request.user
    payload = {
        'exported_at': timezone.now(),
        'account': {'email': user.email, 'date_joined': user.date_joined, 'last_login': user.last_login},
        'profile': {k: v for k, v in model_to_dict(athlete).items() if k not in EXPORT_EXCLUDE},
        'strava_connected': bool(athlete.strava_access_token),
        'garmin_connected': bool(athlete.garmin_access_token),
        'wahoo_connected': bool(athlete.wahoo_access_token),
        'activities': _rows(athlete.activities.all()),
        'recorded_intervals': _rows(RecordedInterval.objects.filter(activity__athlete=athlete)),
        'workouts': _rows(athlete.workouts.all()),
        'saved_workouts': _rows(athlete.saved_workouts.all()),
        'training_weeks': _rows(athlete.training_weeks.all()),
        'daily_states': _rows(athlete.daily_states.all()),
        'check_ins': _rows(athlete.check_ins.all()),
        'training_plans': _rows(athlete.created_template_groups.all()),
        'coaches': [{'coach': link.coach.name, 'status': link.status} for link in athlete.coaches.select_related('coach')],
        'athletes_coached': [{'athlete': link.athlete.name, 'status': link.status} for link in athlete.coached_athletes.select_related('athlete')],
        'events_joined': _rows(athlete.joined_events.all()),
        'ride_feedback_received': [{'ride': note.activity_id, 'coach': note.coach.name, 'body': note.body, 'created_at': note.created_at}
                                   for note in RideFeedback.objects.filter(activity__athlete=athlete).select_related('coach')],
        'coach_messages': _rows(CoachNote.objects.filter(link__in=links_for(athlete))),
        'team_announcements': list(announcements_for(athlete).values('id', 'coach_id', 'body', 'created_at')),
        'ride_feedback_given': [{'ride': note.activity_id, 'body': note.body, 'created_at': note.created_at}
                                for note in athlete.ride_feedback_given.all()],
    }
    response = HttpResponse(json.dumps(payload, cls=DjangoJSONEncoder, indent=2), content_type='application/json')
    response['Content-Disposition'] = 'attachment; filename="surgeiq-lab-data.json"'
    return response


@api_view(['GET'])
def timezones(request):
    """Every zone Profile can save: the same list the server validates against."""
    return Response(sorted(available_timezones()))


@api_view(['POST'])
def default_timezone(request):
    """Sets the rider's time zone from their browser only while none is stored,
    in one conditional update, so it never overwrites a zone chosen in Profile."""
    zone = request.data.get('timezone') if isinstance(request.data, dict) else None
    athlete = current_athlete(request)
    # A zone the server doesn't know is not stored, but the rider's saved zone is
    # still returned, so pages can work out "today" the way the API does.
    if isinstance(zone, str) and zone in available_timezones():
        Athlete.objects.filter(pk=athlete.pk, timezone='').update(timezone=zone)
    athlete.refresh_from_db(fields=['timezone'])
    # "Today" for this rider as the API counts it, so forms can default to it.
    return Response({'timezone': athlete.timezone, 'today': athlete_today(athlete).isoformat()})


@api_view(['POST'])
def delete_account(request):
    """Permanently deletes the account after re-entering the password. The
    Athlete cascade removes activities, workouts, plans, links and events."""
    password = request.data.get('password')
    if not isinstance(password, str) or not request.user.check_password(password):
        return Response({'detail': 'Your password is incorrect.'}, status=400)
    athlete = Athlete.objects.filter(user=request.user).first()
    if athlete:
        deauthorize(athlete)
        garmin.deregister(athlete)
        wahoo.deauthorize(athlete)
    user = request.user
    logout(request)
    user.delete()
    return Response({'status': 'deleted'})


@api_view(['POST'])
def health_consent(request):
    """{"consent": true} records explicit consent; false withdraws it, which
    disconnects Strava and deletes activities, the readiness history and daily check-ins."""
    athlete = current_athlete(request)
    if request.data.get('consent') is True:
        athlete.health_data_consent_at = timezone.now()
        athlete.health_data_consent_version = settings.HEALTH_CONSENT_VERSION
        athlete.save(update_fields=['health_data_consent_at', 'health_data_consent_version'])
    elif request.data.get('consent') is False:
        deauthorize(athlete)
        with transaction.atomic():
            athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
            purge_strava_data(athlete)
            athlete.activities.all().delete()
            athlete.daily_states.all().delete()
            athlete.check_ins.all().delete()
            athlete.health_data_consent_at = None
            athlete.health_data_consent_version = ''
            athlete.coach_route_sharing_at = None
            athlete.save(update_fields=['health_data_consent_at', 'health_data_consent_version', 'coach_route_sharing_at'])
    else:
        return Response({'detail': 'Send consent as true or false.'}, status=400)
    return Response({'health_consent': athlete.has_health_consent})


@api_view(['POST'])
def coach_route_sharing(request):
    """{"share": true} lets the athlete's coaches see their rides' GPS route maps; false stops it.
    Needs training data consent, since coaches see no rides without it."""
    athlete = current_athlete(request)
    share = request.data.get('share') if isinstance(request.data, dict) else None
    if not isinstance(share, bool):   # 1 == True in Python; only a JSON boolean counts
        return Response({'detail': 'Send share as true or false.'}, status=400)
    athletes = Athlete.objects.filter(pk=athlete.pk)
    if not share:
        athletes.update(coach_route_sharing_at=None)
    # One conditional write, so a withdrawal of consent racing this can't leave sharing on.
    elif not athletes.filter(health_data_consent_at__isnull=False).update(coach_route_sharing_at=timezone.now()):
        return Response({'detail': 'Turn on training data consent first.'}, status=400)
    return Response({'coach_route_sharing': share})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AccountEmailThrottle])
def password_reset_request(request):
    """Emails a reset link. Always answers the same way, so it can't be used
    to learn which addresses have accounts."""
    email = request.data.get('email')
    if isinstance(email, str) and email.strip():
        user = get_user_model()._default_manager.filter(email__iexact=normalize_email(email), is_active=True).first()
        if user and user.has_usable_password():
            account.send_password_reset_email(user)
    return Response({'detail': 'If an account uses that address, we’ve emailed it a reset link.'})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AccountEmailThrottle])
def password_reset_confirm(request):
    invalid = Response({'detail': 'This reset link is invalid or has expired. Request a new one.'}, status=400)
    try:
        uid = force_str(urlsafe_base64_decode(str(request.data.get('uid', ''))))
        user = get_user_model()._default_manager.get(pk=uid)
    except (TypeError, ValueError, OverflowError, get_user_model().DoesNotExist):
        return invalid
    if not default_token_generator.check_token(user, str(request.data.get('token', ''))):
        return invalid
    password = request.data.get('password')
    form = SetPasswordForm(user, {'new_password1': password, 'new_password2': password})
    if not form.is_valid():
        return Response({'detail': ' '.join(m for errs in form.errors.values() for m in errs)}, status=400)
    form.save()  # Changing the password also signs out every existing session.
    account.clear('login', normalize_email(user.email))
    return Response({'detail': 'Password changed. Log in with your new password.'})


@api_view(['POST'])
@permission_classes([AllowAny])
def verify_email(request):
    found = account.read_verification_token(str(request.data.get('token', '')))
    if not found:
        return Response({'detail': 'This confirmation link is invalid or has expired.'}, status=400)
    user_id, email = found
    updated = Athlete.objects.filter(user_id=user_id, user__email=email).update(email_verified_at=timezone.now())
    if not updated:
        return Response({'detail': 'This confirmation link is for an address no longer on the account.'}, status=400)
    return Response({'detail': 'Email address confirmed.'})


@api_view(['POST'])
@throttle_classes([ResendVerificationThrottle])
def resend_verification(request):
    if request.user.email:
        account.send_verification_email(request.user)
    return Response({'detail': 'Confirmation email sent.'})
