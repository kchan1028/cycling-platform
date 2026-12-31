# Concerns

- **Draft workouts.** Coach-assigned workouts start `is_draft=True` and must not
  reach the athlete's calendar, dashboard, exports or devices until published
  (`backend/training/views/coach.py:publish_draft_workouts`). Every athlete-side
  `Workout` query filters `is_draft=False`; coach-side visibility is
  `views/coach.py:visible_to`.
- **Consent.** Ride data and analysis need `Athlete.has_health_consent`
  (`health_data_consent_at`). Withdrawing consent also clears
  `coach_route_sharing_at` (`views/account.py`), and FTP, weight and every saved
  figure taken from rides (`services/health_withdrawal.py`: a new field that
  stores such a figure must be cleared there too). Coaches get GPS routes only
  with route sharing on (`views/coach_rides.py`), whether the timeline comes from
  Strava or the FIT file the rider kept.
- **Strava rate limits are app-wide.** Webhook syncs use cache cooldowns
  (`views/__init__.py:_strava_check_allowed`); `backfill_best_efforts` runs one at
  a time and stops on a rate limit; `analyse_new_rides` waits while it runs and also stops on a rate limit. Ride analysis and backfill share one athlete
  lock (`services/effort_backfill.py:_locked_athlete`).
- **Dated settings.** FTP, weight and HR zones are histories
  (`AthleteSetting`, `HeartRateZoneSetting`); compute a ride with the value in
  effect at its start, not the current one.
- **Time zones and week boundaries.** Weeks are computed in the rider's own
  zone, not the server's `TIME_ZONE`; `tests/week-boundary.spec.ts` guards it.
- **One canonical workout shape.** Every exporter and the step chart read
  `services/workout_structure.py`; notes are parsed only if every line parses,
  otherwise the workout shows "Needs workout details". Don't add a second parser.
- **Encrypted tokens.** Provider tokens use `fields.py:EncryptedTextField`;
  without `FIELD_ENCRYPTION_KEY` the key derives from `DJANGO_SECRET_KEY`, so
  rotating the secret key breaks stored tokens.
- **Duplicate rides.** The same ride can arrive from Strava, FIT and Wahoo;
  matching is in `services/activity_matching.py` and `duplicate_rides.py`
  (`Activity.duplicate_of`). Load totals must skip duplicates.
- Nothing runs in production yet except the public site. The chosen hosting
  (Render and Supabase Pro, API at `api.getsurgeiq.com`) and the setup steps,
  scheduler included, are in `docs/production-launch.md`.
