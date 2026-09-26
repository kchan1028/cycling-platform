import os
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

BASE_DIR=Path(__file__).resolve().parent.parent
SECRET_KEY='dev-only-change-me'
# Off unless explicitly enabled: the debug error page shows the process
# environment, which includes DATABASE_URL.
DEBUG=os.environ.get('DJANGO_DEBUG', 'false').lower()=='true'
ALLOWED_HOSTS=['*']
INSTALLED_APPS=['django.contrib.contenttypes','django.contrib.auth','django.contrib.sessions','django.contrib.messages','django.contrib.staticfiles','corsheaders','rest_framework','training']
MIDDLEWARE=['corsheaders.middleware.CorsMiddleware','django.middleware.security.SecurityMiddleware','django.contrib.sessions.middleware.SessionMiddleware','django.middleware.common.CommonMiddleware','django.middleware.csrf.CsrfViewMiddleware','django.contrib.auth.middleware.AuthenticationMiddleware','django.contrib.messages.middleware.MessageMiddleware']
ROOT_URLCONF='core.urls'
# PostgreSQL everywhere (Supabase in production, the docker-compose `db`
# service locally). Supabase URLs should end in ?sslmode=require.
if not os.environ.get('DATABASE_URL'):
    raise ImproperlyConfigured('DATABASE_URL is not set. See .env.example.')
DATABASES={'default':dj_database_url.config(conn_max_age=60, conn_health_checks=True)}
CORS_ALLOWED_ORIGINS=[os.environ.get('FRONTEND_URL', 'http://localhost:5173')]
CORS_ALLOW_CREDENTIALS=True
# Lets the frontend read download filenames and export counts.
CORS_EXPOSE_HEADERS=['Content-Disposition','X-Exported-Count','X-Skipped-Count']
CSRF_TRUSTED_ORIGINS=CORS_ALLOWED_ORIGINS
FRONTEND_URL=CORS_ALLOWED_ORIGINS[0]
STATIC_URL='static/'
DEFAULT_AUTO_FIELD='django.db.models.BigAutoField'
REST_FRAMEWORK={'DEFAULT_PERMISSION_CLASSES':['rest_framework.permissions.IsAuthenticated'], 'DEFAULT_AUTHENTICATION_CLASSES':['rest_framework.authentication.SessionAuthentication']}

STRAVA_CLIENT_ID = os.environ.get('STRAVA_CLIENT_ID', '111989')
STRAVA_CLIENT_SECRET = os.environ.get('STRAVA_CLIENT_SECRET', '9913a222e1f0bd2e5b067ef057629b50a1f909a3')
STRAVA_REDIRECT_URI = os.environ.get('STRAVA_REDIRECT_URI', 'http://localhost:8000/api/strava/callback/')
STRAVA_WEBHOOK_VERIFY_TOKEN = os.environ.get('STRAVA_WEBHOOK_VERIFY_TOKEN', 'SurgeIQ Lab_strava_webhook_secret')

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
