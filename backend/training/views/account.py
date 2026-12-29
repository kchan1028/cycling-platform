"""Data-subject rights and account security: export, deletion, health-data
consent, password reset and email verification."""
from zoneinfo import available_timezones

from django.conf import settings
from django.db import transaction
from django.contrib.auth import get_user_model, logout
from django.contrib.auth.forms import SetPasswordForm
from django.contrib.auth.tokens import default_token_generator
from django.utils import timezone
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle

from training.auth import current_athlete, normalize_email
from training.models import Athlete, PersonalAccessToken
from training.serializers import AthleteSerializer
from training.services import account, coach_follow_up, health_withdrawal
from training.services.account_export import download_account_data
from training.services.challenges import athlete_today
from training.services import garmin, wahoo
from training.services.strava import deauthorize, purge_strava_data

class AccountEmailThrottle(AnonRateThrottle):
    scope = 'account_email'
    rate = '5/hour'


class ResendVerificationThrottle(UserRateThrottle):
    scope = 'resend_verification'
    rate = '5/hour'


@never_cache
@api_view(['GET'])
def export_data(request):
    return download_account_data(current_athlete(request))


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
    disconnects Strava and deletes activities, the readiness history, daily check-ins, weekly summaries, FTP and
    weight with their history, and the figures saved plans and workouts took from them. The page sends the
    `consent_stamp` it was showing, so that a request that arrives late can't undo a change made since. A withdrawal always needs it."""
    consent = request.data.get('consent')
    if not isinstance(consent, bool):
        return Response({'detail': 'Send consent as true or false.'}, status=400)
    with transaction.atomic():
        # Read under the lock: another change at the same moment may have deleted what the reply would show.
        athlete = Athlete.objects.select_for_update().get(pk=current_athlete(request).pk)
        try:
            health_withdrawal.check_consent(athlete, request.data, required=athlete.has_health_consent and not consent)
        except health_withdrawal.StalePage:
            if consent != athlete.has_health_consent:
                raise
            # Else a repeat of a change already made, so there's nothing to do.
        else:
            if not consent:
                _withdraw_consent(athlete)
            # Given already, to the same text, a new time would only put open pages out of date.
            elif not athlete.has_health_consent or athlete.health_data_consent_version != settings.HEALTH_CONSENT_VERSION:
                _give_consent(athlete)
    # The profile as it now stands, so an open form can drop what was deleted without another request.
    return Response({'health_consent': athlete.has_health_consent, 'athlete': AthleteSerializer(athlete, context={'request': request}).data})


def _give_consent(athlete):
    """The new consent covers the FTP, weight and plan figures that a withdrawal left before withdrawals deleted them.
    The policies said then that they stay, and nothing tells such a rider from one who gives consent for the first
    time, whose FTP this must not delete."""
    athlete.health_data_consent_at = timezone.now()
    athlete.health_data_consent_version = settings.HEALTH_CONSENT_VERSION
    athlete.save(update_fields=['health_data_consent_at', 'health_data_consent_version'])


def _withdraw_consent(athlete):
    """`athlete` is locked, also while Strava is told, so that no consent given meanwhile loses its connection."""
    deauthorize(athlete)
    purge_strava_data(athlete)
    # The threshold heart rate and zones the rider entered are health data as well.
    athlete.training_zones = None
    athlete.save(update_fields=['training_zones'])
    athlete.share_links.all().delete()   # shared rides and recaps stop at once
    athlete.fit_archive_imports.all().delete()   # files waiting to be imported are ride data too
    athlete.activities.all().delete()
    athlete.daily_states.all().delete()
    athlete.check_ins.all().delete()
    athlete.weekly_summaries.all().delete()
    coach_follow_up.forget_health_reviews(athlete)
    # Not for a repeated request, which mustn't take what was typed since. A rider who withdrew before withdrawals
    # deleted figures still has them.
    if athlete.has_health_consent or not athlete.figure_deletions:
        health_withdrawal.forget_performance(athlete, withdrawn=True)
    athlete.heart_rate_zone_history.all().delete()   # last: saving the athlete records its zones
    athlete.health_data_consent_at = None
    athlete.health_data_consent_version = ''
    athlete.coach_route_sharing_at = None
    athlete.save(update_fields=['health_data_consent_at', 'health_data_consent_version', 'coach_route_sharing_at'])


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
    with transaction.atomic():
        form.save()  # Changing the password also signs out every existing session.
        PersonalAccessToken.objects.filter(athlete__user=user).delete()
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
