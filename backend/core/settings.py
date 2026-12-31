import os
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

BASE_DIR=Path(__file__).resolve().parent.parent
# Off unless explicitly enabled: the debug error page shows the process
# environment, which includes DATABASE_URL.
DEBUG=os.environ.get('DJANGO_DEBUG', 'false').lower()=='true'


def required_env(name, dev_default=''):
    """An env var that must be set in production; DEBUG may fall back to a dev value."""
    value = os.environ.get(name, '')
    if value:
        return value
    if DEBUG:
        return dev_default
    raise ImproperlyConfigured(f'{name} is not set. See .env.example.')


SECRET_KEY=required_env('DJANGO_SECRET_KEY', 'dev-only-insecure-key')
ALLOWED_HOSTS=[h.strip() for h in required_env('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,backend').split(',') if h.strip()]
INSTALLED_APPS=['django.contrib.contenttypes','django.contrib.auth','django.contrib.sessions','django.contrib.messages','django.contrib.staticfiles','corsheaders','rest_framework','training']
MIDDLEWARE=['corsheaders.middleware.CorsMiddleware','django.middleware.security.SecurityMiddleware','django.contrib.sessions.middleware.SessionMiddleware','django.middleware.common.CommonMiddleware','django.middleware.csrf.CsrfViewMiddleware','django.contrib.auth.middleware.AuthenticationMiddleware','django.contrib.messages.middleware.MessageMiddleware']
ROOT_URLCONF='core.urls'
# PostgreSQL everywhere (Supabase in production, the docker-compose `db`
# service locally). Supabase URLs should end in ?sslmode=require.
if not os.environ.get('DATABASE_URL'):
    raise ImproperlyConfigured('DATABASE_URL is not set. See .env.example.')
# TLS to the database is required outside DEBUG unless explicitly turned off.
DATABASES={'default':dj_database_url.config(conn_max_age=60, conn_health_checks=True,
    ssl_require=os.environ.get('DATABASE_SSL_REQUIRE', 'false' if DEBUG else 'true').lower()=='true')}
CORS_ALLOWED_ORIGINS=[os.environ.get('FRONTEND_URL', 'http://localhost:5173')]
CORS_ALLOW_CREDENTIALS=True
# Lets the frontend read download filenames and export counts.
CORS_EXPOSE_HEADERS=['Content-Disposition','X-Exported-Count','X-Skipped-Count']
CSRF_TRUSTED_ORIGINS=CORS_ALLOWED_ORIGINS
FRONTEND_URL=CORS_ALLOWED_ORIGINS[0]
STATIC_URL='static/'
DEFAULT_AUTO_FIELD='django.db.models.BigAutoField'
# Number of trusted reverse proxies in front of the app, so throttles key on
# the client's IP rather than the proxy's.
NUM_PROXIES=int(os.environ['DJANGO_NUM_PROXIES']) if os.environ.get('DJANGO_NUM_PROXIES') else None
REST_FRAMEWORK={'DEFAULT_PERMISSION_CLASSES':['rest_framework.permissions.IsAuthenticated'], 'DEFAULT_AUTHENTICATION_CLASSES':['rest_framework.authentication.SessionAuthentication'], 'NUM_PROXIES':NUM_PROXIES}
# Shared across worker processes so login and public-tool rate limits hold.
# Created by `manage.py createcachetable`.
CACHES={'default':{'BACKEND':'django.core.cache.backends.db.DatabaseCache','LOCATION':'django_cache'}}

if not DEBUG:
    SESSION_COOKIE_SECURE=True
    CSRF_COOKIE_SECURE=True
    SECURE_PROXY_SSL_HEADER=('HTTP_X_FORWARDED_PROTO','https')
    SECURE_SSL_REDIRECT=os.environ.get('DJANGO_SSL_REDIRECT', 'true').lower()=='true'
    SECURE_HSTS_SECONDS=31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS=True
SESSION_COOKIE_HTTPONLY=True
# Version of the health-data consent wording shown at sign-up and in Profile;
# bump it when that wording changes (see training.views.account).
HEALTH_CONSENT_VERSION='2026-10'

# Sign-up needs an unused invite for the email (training/services/invites.py). On by default outside DEBUG,
# so a deployed backend never opens sign-up by accident; off by default in DEBUG so local dev and tests can sign up.
# An empty value (docker-compose passes one when unset) counts as unset; anything but true or false stops start-up,
# so a typo can't open sign-up.
_invite_only=(os.environ.get('ACCOUNTS_INVITE_ONLY') or ('false' if DEBUG else 'true')).strip().lower()
if _invite_only not in ('true', 'false'):
    raise ImproperlyConfigured('ACCOUNTS_INVITE_ONLY must be true or false.')
ACCOUNTS_INVITE_ONLY=_invite_only=='true'

# Email (verification, password reset, retention notices). Console in DEBUG.
EMAIL_BACKEND=os.environ.get('EMAIL_BACKEND', 'django.core.mail.backends.console.EmailBackend' if DEBUG else 'django.core.mail.backends.smtp.EmailBackend')
EMAIL_HOST=os.environ.get('EMAIL_HOST', 'localhost')
EMAIL_PORT=int(os.environ.get('EMAIL_PORT', '587'))
EMAIL_HOST_USER=os.environ.get('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD=os.environ.get('EMAIL_HOST_PASSWORD', '')
EMAIL_USE_TLS=os.environ.get('EMAIL_USE_TLS', 'true').lower()=='true'
DEFAULT_FROM_EMAIL=os.environ.get('DEFAULT_FROM_EMAIL', 'SurgeIQ Lab <no-reply@localhost>')
# Where the scheduler reports a failed or missed background job (training/services/scheduler.py).
OWNER_EMAIL=os.environ.get('OWNER_EMAIL', '')
MESSAGE_PUSH_PUBLIC_KEY=os.environ.get('MESSAGE_PUSH_PUBLIC_KEY', '')
MESSAGE_PUSH_PRIVATE_KEY=os.environ.get('MESSAGE_PUSH_PRIVATE_KEY', '')
MESSAGE_PUSH_SUBJECT=os.environ.get('MESSAGE_PUSH_SUBJECT', '')

# Encrypts Strava OAuth tokens at rest. Defaults to a key derived from
# SECRET_KEY; set separately so SECRET_KEY can rotate without losing tokens.
FIELD_ENCRYPTION_KEY=os.environ.get('FIELD_ENCRYPTION_KEY', '')

# No fallbacks: Strava features report "not configured" until these are set.
STRAVA_CLIENT_ID = os.environ.get('STRAVA_CLIENT_ID', '')
STRAVA_CLIENT_SECRET = os.environ.get('STRAVA_CLIENT_SECRET', '')
STRAVA_REDIRECT_URI = os.environ.get('STRAVA_REDIRECT_URI', 'http://localhost:8000/api/strava/callback/')
STRAVA_WEBHOOK_VERIFY_TOKEN = os.environ.get('STRAVA_WEBHOOK_VERIFY_TOKEN', '')
# The push subscription id Strava returned; webhook events for any other id are ignored, and so is every event while
# it is unset, except in DEBUG.
STRAVA_WEBHOOK_SUBSCRIPTION_ID = os.environ.get('STRAVA_WEBHOOK_SUBSCRIPTION_ID', '')

# Garmin Connect Developer Program (Training API). Off until these are set.
GARMIN_CLIENT_ID = os.environ.get('GARMIN_CLIENT_ID', '')
GARMIN_CLIENT_SECRET = os.environ.get('GARMIN_CLIENT_SECRET', '')
GARMIN_REDIRECT_URI = os.environ.get('GARMIN_REDIRECT_URI', 'http://localhost:8000/api/garmin/callback/')

# Wahoo Cloud API (send workouts to ELEMNT / Wahoo app). Off until these are set.
WAHOO_CLIENT_ID = os.environ.get('WAHOO_CLIENT_ID', '')
WAHOO_CLIENT_SECRET = os.environ.get('WAHOO_CLIENT_SECRET', '')
WAHOO_REDIRECT_URI = os.environ.get('WAHOO_REDIRECT_URI', 'http://localhost:8000/api/wahoo/callback/')

# Email sign-in first; ModelBackend keeps username sign-in for accounts that
# predate it and haven't added an email yet (see training.auth.EmailBackend).
AUTHENTICATION_BACKENDS = ['training.auth.EmailBackend', 'django.contrib.auth.backends.ModelBackend']

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# Monitoring (README, "Monitoring"). Both are off unless set, so local runs, tests and CI are unchanged.
# SENTRY_DSN: where backend errors are reported, scrubbed of personal data (core/error_reporting.py);
# SENTRY_ENVIRONMENT optionally labels them (e.g. production).
SENTRY_DSN=os.environ.get('SENTRY_DSN', '')
# HEARTBEAT_URL: pinged by the scheduler after each pass, at most once a minute (services/scheduler.py).
HEARTBEAT_URL=os.environ.get('HEARTBEAT_URL', '')

from core import error_reporting  # noqa: E402
error_reporting.start(SENTRY_DSN, environment=os.environ.get('SENTRY_ENVIRONMENT', ''))
