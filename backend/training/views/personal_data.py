"""Session-only token management and a separate, bearer-only data export."""
import re
import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.views.decorators.cache import never_cache
from rest_framework.authentication import BaseAuthentication, SessionAuthentication, get_authorization_header
from rest_framework.decorators import api_view, authentication_classes, throttle_classes
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from training.auth import current_athlete
from training.models import Athlete, PersonalAccessToken
from training.services import account
from training.services.account_export import download_account_data

TOKEN_PATTERN = re.compile(rb'siq_([1-9][0-9]{0,18})_[A-Za-z0-9_-]{43}')
TOKEN_LIFETIME = timedelta(days=90)
PASSWORD_ATTEMPTS = 5


def _eligible(athlete):
    # The year alone cannot tell whether the rider has had their 18th birthday.
    return athlete.birth_year is not None and timezone.now().year - athlete.birth_year > 18


def _digest(user, token):
    # Binding to the password also invalidates the token on password change/reset.
    return salted_hmac('training.personal-data-token', f'{user.password}:{token}', algorithm='sha256').hexdigest()


def _active(credential):
    return (credential.expires_at > timezone.now() and credential.athlete.user.is_active
            and _eligible(credential.athlete))


class PersonalDataAuthentication(BaseAuthentication):
    """Registered on the export endpoint only. It never authenticates a session or a write."""

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if not parts:
            return None
        if len(parts) == 2 and parts[0].lower() == b'bearer':
            match = TOKEN_PATTERN.fullmatch(parts[1])
            if match and (athlete_id := int(match[1])) <= 2**63 - 1:
                credential = PersonalAccessToken.objects.select_related('athlete__user').filter(
                    athlete_id=athlete_id, athlete__user__isnull=False,
                ).first()
                if credential and _active(credential):
                    user = credential.athlete.user
                    if constant_time_compare(credential.digest, _digest(user, parts[1].decode('ascii'))):
                        return user, credential
        raise AuthenticationFailed('The personal access token is invalid or expired.')

    def authenticate_header(self, request):
        return 'Bearer'


class PersonalDataThrottle(UserRateThrottle):
    scope = 'personal_data'
    rate = '15/hour'


@never_cache
@api_view(['GET'])
@authentication_classes([PersonalDataAuthentication])
@throttle_classes([PersonalDataThrottle])
def personal_data(request):
    return download_account_data(request.auth.athlete)


@never_cache
@api_view(['GET', 'POST', 'DELETE'])
@authentication_classes([SessionAuthentication])
def personal_access_token(request):
    athlete = current_athlete(request)
    if request.method == 'GET':
        credential = PersonalAccessToken.objects.filter(athlete=athlete, expires_at__gt=timezone.now()).first()
        return Response({'eligible': _eligible(athlete),
                         'expires_at': credential.expires_at if credential and _eligible(athlete) else None})

    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if request.method == 'DELETE':
            PersonalAccessToken.objects.filter(athlete=athlete).delete()
            return Response(status=204)

        if not _eligible(athlete):
            return Response({'detail': 'Personal access tokens require a birth year that confirms you are 18 or older.'},
                            status=403)
        if account.hit('personal-token', athlete.pk, PASSWORD_ATTEMPTS):
            return Response({'detail': 'Too many attempts. Wait a few minutes and try again.'}, status=429)
        password = request.data.get('password') if isinstance(request.data, dict) else None
        if not isinstance(password, str) or not athlete.user.check_password(password):
            return Response({'detail': 'Your password is incorrect.'}, status=400)

        account.clear('personal-token', athlete.pk)
        token = f'siq_{athlete.pk}_{secrets.token_urlsafe(32)}'
        expires_at = timezone.now() + TOKEN_LIFETIME
        PersonalAccessToken.objects.update_or_create(athlete=athlete, defaults={
            'digest': _digest(athlete.user, token), 'expires_at': expires_at,
        })
        return Response({'token': token, 'expires_at': expires_at}, status=201)
