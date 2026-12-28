# Integrations

Names only; values live in `.env` (git-ignored) or the host's secrets.

| Service | Used for | Code | Config |
|---|---|---|---|
| Postgres / Supabase | Database (Django ORM only, no Supabase SDK) | `backend/core/settings.py` | `DATABASE_URL`, `DATABASE_SSL_REQUIRE` |
| Strava | OAuth, ride import, history, webhook, streams for analysis | `backend/training/services/strava.py`, `views/__init__.py:strava_*` | `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_REDIRECT_URI`, `STRAVA_WEBHOOK_VERIFY_TOKEN`, `STRAVA_WEBHOOK_SUBSCRIPTION_ID`; frontend build flag `VITE_STRAVA_ENABLED` (`frontend/src/features.ts:STRAVA_ENABLED`, off in deployed builds by default; `tests/strava-off.spec.ts`) |
| Garmin Connect (Training API) | Send workouts, follow moves/edits/deletes | `backend/training/services/garmin.py`, `views/garmin.py` | `GARMIN_CLIENT_ID`, `GARMIN_CLIENT_SECRET`, `GARMIN_REDIRECT_URI` |
| Wahoo Cloud API | Send workouts (plan.json), recent ride summaries | `backend/training/services/wahoo.py`, `wahoo_import.py`, `views/wahoo.py` | `WAHOO_CLIENT_ID`, `WAHOO_CLIENT_SECRET`, `WAHOO_REDIRECT_URI` |
| Email (SMTP) | Verification, password reset, coach digest, message reminders | `services/account.py`, `coach_email.py`, `message_email.py` | `EMAIL_BACKEND`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, `DEFAULT_FROM_EMAIL` |
| Web Push | Coach message alerts | `services/message_push.py` | `MESSAGE_PUSH_PUBLIC_KEY`, `MESSAGE_PUSH_PRIVATE_KEY`, `MESSAGE_PUSH_SUBJECT` |
| Sentry (optional) | Error reports from the backend, the scheduler and the signed-in app, scrubbed of personal data; off unless the DSN is set | `backend/core/error_reporting.py` (started in `core/settings.py`), `frontend/src/errorReporting.ts` (lazy chunk, started in `App.tsx`), `frontend/src/utils/errorScrub.ts` | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`; frontend build: `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT` |
| Dead-man's-switch service (optional, any provider) | Notices when the scheduler stops pinging | `services/scheduler.py:ping_heartbeat_url` (called by `run_scheduler` after each pass) | `HEARTBEAT_URL` |
| AWS S3 + Cloudflare | Static frontend hosting | `frontend/package.json` (`deploy` script) | aws-static-deploy.config in `frontend/` |

Other backend settings: `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`,
`DJANGO_SSL_REDIRECT`, `DJANGO_NUM_PROXIES`, `FRONTEND_URL` (CORS/CSRF origin and
OAuth return), `FIELD_ENCRYPTION_KEY` (provider tokens, `backend/training/fields.py`).
Frontend: `VITE_API_BASE_URL`; `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT` (above).

Ride import is Strava and FIT upload; Garmin and Wahoo are for sending workouts
(Wahoo summary import exists in `wahoo_import.py`).
