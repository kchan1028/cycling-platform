"""Account emails (verification, password reset) and auth rate limiting."""
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core import signing
from django.core.cache import cache
from django.core.mail import send_mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.throttling import BaseThrottle

VERIFY_SALT = 'training.verify-email'
VERIFY_MAX_AGE = 3 * 24 * 3600


def client_ip(request):
    # Honours REST_FRAMEWORK['NUM_PROXIES'] so a reverse proxy isn't one shared client.
    return BaseThrottle().get_ident(request)


def hit(scope, ident, limit, window=900):
    """Counts one attempt; True once more than `limit` happen within `window` seconds."""
    key = f'auth-throttle:{scope}:{ident}'
    cache.add(key, 0, window)
    try:
        count = cache.incr(key)
    except ValueError:
        cache.set(key, 1, window)
        count = 1
    return count > limit


def over(scope, ident, limit):
    return (cache.get(f'auth-throttle:{scope}:{ident}') or 0) >= limit


def clear(scope, ident):
    cache.delete(f'auth-throttle:{scope}:{ident}')


def verification_token(user):
    return signing.dumps({'u': user.pk, 'e': user.email}, salt=VERIFY_SALT)


def read_verification_token(token):
    """Returns (user_id, email) for a valid, unexpired token, else None."""
    try:
        data = signing.loads(token, salt=VERIFY_SALT, max_age=VERIFY_MAX_AGE)
    except signing.BadSignature:
        return None
    return data.get('u'), data.get('e')


def send_verification_email(user):
    link = f"{settings.FRONTEND_URL}/verify-email?token={verification_token(user)}"
    send_mail(
        'Confirm your SurgeIQ Lab email address',
        f'Confirm this address for your SurgeIQ Lab account:\n\n{link}\n\n'
        'The link works for 3 days. If you didn’t ask for this, ignore this email.',
        None, [user.email], fail_silently=True,
    )


def send_password_reset_email(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    link = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"
    send_mail(
        'Reset your SurgeIQ Lab password',
        f'Someone asked to reset the password for this SurgeIQ Lab account. To choose a new one:\n\n{link}\n\n'
        'If it wasn’t you, ignore this email; your password stays the same.',
        None, [user.email], fail_silently=True,
    )
