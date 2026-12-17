import json
import unicodedata

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import PermissionDenied, ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_http_methods

from .models import Athlete
from .services import account, invites

# Sign-up requires 13+ (COPPA); under-16s confirm a parent or guardian agreed
# (GDPR Art. 8's highest default age of digital consent).
MIN_AGE = 13
GUARDIAN_CONSENT_UNDER = 16
# Failed logins allowed per email, and auth attempts per client IP, per 15 minutes.
LOGIN_FAILURES_PER_EMAIL = 5
AUTH_ATTEMPTS_PER_IP = 30
TOO_MANY = {'detail': 'Too many attempts. Wait a few minutes and try again.'}
# The sign-up form shows the request-an-invite form on this code instead of an error.
INVITE_REQUIRED = {'detail': 'Accounts are invite-only for now. Ask for an invite with this email address.',
                   'code': 'invite_required'}


class NotInvited(Exception):
    pass


def clean_birth_year(value):
    """Returns (birth_year, age), raising ValidationError when missing, implausible or under MIN_AGE."""
    try:
        year = int(value)
    except (TypeError, ValueError):
        raise ValidationError('Enter your year of birth.')
    this_year = timezone.now().year
    if not this_year - 120 <= year <= this_year:
        raise ValidationError('Enter a valid year of birth.')
    age = this_year - year
    if age < MIN_AGE:
        raise ValidationError(f'You must be at least {MIN_AGE} to create an account.')
    return year, age


def privacy_status(user):
    athlete = getattr(user, 'athlete', None)
    return {
        'email_verified': bool(athlete and athlete.email_verified_at),
        'health_consent': bool(athlete and athlete.has_health_consent),
        'coach_route_sharing': bool(athlete and athlete.coach_route_sharing_at),
        'is_minor': bool(athlete and athlete.is_minor),
    }

# The login email is also stored as User.username, whose column is 150 chars.
MAX_EMAIL_LENGTH = 150


def normalize_email(value):
    """The stored and compared form of a login email: trimmed and lower-cased."""
    return unicodedata.normalize('NFKC', value).strip().lower()


def clean_login_email(value):
    """Normalizes an email entered as a login, raising ValidationError if unusable."""
    email = normalize_email(value) if isinstance(value, str) else ''
    if not email:
        raise ValidationError('Enter your email address.')
    if len(email) > MAX_EMAIL_LENGTH:
        raise ValidationError(f'Email addresses longer than {MAX_EMAIL_LENGTH} characters aren’t supported.')
    validate_email(email)
    return email


class EmailBackend(ModelBackend):
    """Signs in by email, case-insensitively.

    A wrong password for a known email raises PermissionDenied, which stops
    Django trying ModelBackend next. ModelBackend stays in
    AUTHENTICATION_BACKENDS for accounts created before email sign-in that
    haven't added an email yet (they still sign in with their old username),
    and so sessions it started stay valid.
    """

    def authenticate(self, request, username=None, password=None, email=None, **kwargs):
        identifier = email or username
        if not isinstance(identifier, str) or '@' not in identifier or password is None:
            return None
        User = get_user_model()
        try:
            user = User._default_manager.get(email__iexact=normalize_email(identifier))
        except (User.DoesNotExist, User.MultipleObjectsReturned):
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        # Migration 0021 leaves a username-only account alone when its
        # email-shaped username is another account's email; let it through.
        if User._default_manager.filter(username=identifier).exclude(pk=user.pk).exists():
            return None
        raise PermissionDenied


def display_name_for(user):
    # Never fall back to the username: for accounts made since email sign-in
    # it is the email address, and display names are shown to other riders.
    username = user.get_username()
    return user.get_full_name() or ('Athlete' if '@' in username else username)


def current_athlete(request):
    return Athlete.objects.get_or_create(
        user=request.user,
        defaults={'name': display_name_for(request.user)},
    )[0]


def _email_taken(email, exclude_pk=None):
    return get_user_model()._default_manager.filter(email__iexact=email).exclude(pk=exclude_pk).exists()


@require_http_methods(['GET', 'POST'])
@csrf_protect
def session(request):
    if request.method == 'POST':
        try:
            data = json.loads(request.body)
        except (ValueError, UnicodeDecodeError):
            return JsonResponse({'detail': 'Invalid request.'}, status=400)
        if not isinstance(data, dict):
            return JsonResponse({'detail': 'Invalid request.'}, status=400)
        action = data.get('action', 'login')
        if action in ('login', 'register') and account.hit('ip', account.client_ip(request), AUTH_ATTEMPTS_PER_IP):
            return JsonResponse(TOO_MANY, status=429)
        if action == 'logout':
            logout(request)
        elif action in ('login', 'register'):
            # 'username' is still read so a page loaded before the switch to
            # email sign-in keeps working until it is refreshed.
            identifier = data.get('email', data.get('username', ''))
            password = data.get('password', '')
            if not isinstance(identifier, str) or not isinstance(password, str) or not identifier.strip() or not password:
                return JsonResponse({'detail': 'Email address and password are required.'}, status=400)
            if action == 'register':
                role = data.get('role', 'athlete')
                if role not in ('athlete', 'coach'):
                    return JsonResponse({'detail': 'Invalid role.'}, status=400)
                name = data.get('name', '')
                name = name.strip() if isinstance(name, str) else ''
                if not name:
                    return JsonResponse({'detail': 'Enter the name other riders and coaches will see.'}, status=400)
                if len(name) > Athlete._meta.get_field('name').max_length:
                    return JsonResponse({'detail': 'That name is too long.'}, status=400)
                if data.get('health_consent') is not True:
                    return JsonResponse({'detail': 'Agree to the processing of your training and heart-rate data to create an account.'}, status=400)
                try:
                    birth_year, age = clean_birth_year(data.get('birth_year'))
                    if age < GUARDIAN_CONSENT_UNDER and data.get('guardian_consent') is not True:
                        raise ValidationError('Riders under 16 need a parent or guardian to agree before signing up.')
                    email = clean_login_email(identifier)
                    if _email_taken(email):
                        raise IntegrityError
                    invite_id = invites.signup_invite(email, data.get('invite_token'))
                    if invite_id is None:
                        raise NotInvited
                    user = get_user_model()(username=email, email=email)
                    # username holds the email, which the username validator
                    # would reject for valid characters like ' or !.
                    user.full_clean(exclude=['password', 'username'])
                    validate_password(password, user=user)
                    now = timezone.now()
                    with transaction.atomic():
                        user.set_password(password)
                        user.save()
                        Athlete.objects.create(
                            user=user, name=name, role=role, birth_year=birth_year,
                            guardian_consent_at=now if age < GUARDIAN_CONSENT_UNDER else None,
                            health_data_consent_at=now, health_data_consent_version=settings.HEALTH_CONSENT_VERSION,
                        )
                        if not invites.claim(email, invite_id, user, now):
                            raise NotInvited
                except NotInvited:
                    return JsonResponse(INVITE_REQUIRED, status=400)
                except ValidationError as exc:
                    return JsonResponse({'detail': ' '.join(exc.messages)}, status=400)
                except IntegrityError:
                    return JsonResponse({'detail': 'An account with this email address already exists. Log in, or reset your password.'}, status=400)
                login(request, user, backend='training.auth.EmailBackend')
                account.send_verification_email(user)
            else:
                ident = normalize_email(identifier)
                if account.over('login', ident, LOGIN_FAILURES_PER_EMAIL):
                    return JsonResponse(TOO_MANY, status=429)
                user = authenticate(request, username=identifier.strip(), password=password)
                if user is None:
                    account.hit('login', ident, LOGIN_FAILURES_PER_EMAIL)
                    return JsonResponse({'detail': 'Incorrect email address or password.'}, status=400)
                account.clear('login', ident)
                login(request, user)
            current_athlete(request)
        elif action == 'change_email':
            # Adds or changes the login email; this is also how an account
            # created with a username moves to email sign-in.
            if not request.user.is_authenticated:
                return JsonResponse({'detail': 'Log in first.'}, status=403)
            password = data.get('password', '')
            if not isinstance(password, str) or not request.user.check_password(password):
                return JsonResponse({'detail': 'Your current password is incorrect.'}, status=400)
            try:
                email = clean_login_email(data.get('email'))
            except ValidationError as exc:
                return JsonResponse({'detail': ' '.join(exc.messages)}, status=400)
            taken = JsonResponse({'detail': 'Another account already uses this email address.'}, status=400)
            if _email_taken(email, exclude_pk=request.user.pk):
                return taken
            # username follows the email so a released address can be reused.
            request.user.email = request.user.username = email
            try:
                with transaction.atomic():
                    request.user.save(update_fields=['email', 'username'])
            except IntegrityError:
                request.user.refresh_from_db()
                return taken
            # The new address is unconfirmed until its owner follows the link.
            Athlete.objects.filter(user=request.user).update(email_verified_at=None)
            request.session.cycle_key()
            account.send_verification_email(request.user)
        else:
            return JsonResponse({'detail': 'Unknown action.'}, status=400)
    # Only ever describes the signed-in user, so returning their email is fine.
    return JsonResponse({
        'user': {'id': request.user.pk, 'email': request.user.email, 'username': request.user.username,
                 **privacy_status(request.user)} if request.user.is_authenticated else None,
        'csrf_token': get_token(request),
        'invite_only': settings.ACCOUNTS_INVITE_ONLY,
    })
