# Architecture (code view)

- **Two deployables.** `frontend/` builds a static site (client bundle, SSR
  bundle, pre-rendered public HTML, an app.html SPA fallback) deployed to S3
  with the aws-static-deploy settings in `frontend/` (`npm run deploy`). `backend/` is one Django project
  (`backend/core/`) with one app (`backend/training/`).
- **Backend layers.** `training/urls.py` → `training/views/*.py` (DRF function
  views and viewsets; resolve the caller with `auth.py:current_athlete`, check
  ownership or coach link) → `training/services/` (pure-ish domain functions
  taking models and dates) → `training/models/`. Validation for a few areas is in
  `training/serializers/`.
- **Frontend layers.** `pages/` (one per route) → `hooks/` (stateful data) →
  `api/` (thin wrappers over `api/index.ts:apiFetch`) → backend. `utils/` holds
  stateless helpers that are unit tested; `components/` is shared UI.

## Request lifecycle

1. Browser calls `API_BASE` (`VITE_API_BASE_URL`, default `http://localhost:8000/api`)
   with `credentials: 'include'`; mutating calls send `X-CSRFToken` from
   `GET /api/auth/session/` (`frontend/src/api/index.ts`).
2. Django session auth; DRF default permission is `IsAuthenticated`
   (`backend/core/settings.py:REST_FRAMEWORK`). Login is by email
   (`training/auth.py:EmailBackend`). Public exceptions: `auth/session/`,
   password reset, `strava/webhook/`, `public/fit-workout/`, OAuth callbacks.
3. View resolves the athlete, checks consent/ownership, calls services.
4. A 403 makes the frontend re-check the session and fire `session-expired`.

## Background work, schedules, webhooks

- **Strava webhook** `views/__init__.py:strava_webhook`, rate-limited through the
  database cache (`cache.add` cooldown keys; cache table from `createcachetable`); ignores every event
  outside DEBUG until `STRAVA_WEBHOOK_SUBSCRIPTION_ID` is set.
- **Scheduler**: `run_scheduler` (the `scheduler` service in `docker-compose.yml`, same image and env as `backend`,
  started with `--profile scheduler`) runs the jobs in `services/scheduler.py:JOBS` (the one schedule, UTC) one at a
  time with `--execute`, records each run as a `JobRun` (one `running` row per job, so runs never overlap), records
  missed slots, emails `OWNER_EMAIL` once per incident and prunes runs over 30 days. Admins see it at `/admin/jobs`
  (`GET /api/admin/jobs/`, `views/scheduled_jobs.py`). After each pass it pings `HEARTBEAT_URL` (if set) for an
  outside dead-man's switch; the public `GET /api/health/` (`views/health.py`) answers 503 when no run has shown life
  for 10 minutes (`scheduler.is_alive`). README, "Monitoring".
- **Owner rule review**: admins confirm analysis rules at `/admin/rules` (`views/analysis_rules.py`). A
  `RuleConfirmation` row holds a fingerprint of the rule's values (`analysis_rules.RULE_VALUES`), and
  `analysis_rules.confirmed` counts it only while the fingerprint matches, so a changed value clears it. The page
  takes each value's plain words from `docs/analysis-rules.md`, imported by the frontend (`frontend/vite.config.ts`
  lets the dev server serve it).
- **Management commands** in `backend/training/management/commands/`:
  `backfill_best_efforts` (Strava-rate-limited, resumable), `analyse_new_rides` (every 5 minutes; drains the
  `QueuedStravaRide` queue the webhook fills, `services/analysis_queue.py`), `send_coach_email`,
  `send_message_push` (dry run unless `--execute`), `send_workout_reminders` (hourly,
  `services/workout_reminders.py`; browser alerts go through the `send_message_push` queue), `send_weekly_summaries`
  (hourly, `services/weekly_summary.py`; also prunes old summaries), `send_bike_service_reminders` (daily,
  `services/bike_service.py`), `send_goal_notices` (daily, `services/goal_notices.py`), `purge_inactive_accounts`
  (retention; also deletes invite requests over 90 days old), `clean_accounts_without_consent` (one-off, run by the owner), `plan_week`, `import_strava_activities`, and seeds
  (`seed_demo_coach`, `seed_demo_admin`, `seed_test_users`). `create_first_admin` makes a new database's one admin.
- **Ride history zip import** (`services/fit_archive.py`): no worker process; the signed-in app calls
  `/api/fit/imports/<id>/continue/` repeatedly, each call importing about 8 seconds of files under a lease.
- **Device sync follow-up.** Garmin removals queue in `PendingGarminDeletion`
  and retry; Wahoo in `PendingWahooDeletion` (`services/device_removal.py`).
