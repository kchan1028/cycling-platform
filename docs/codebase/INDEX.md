# Codebase map

<!-- codebase-map: commit=a3acaa65778d date=2026-12-15 -->

<!-- codebase-map: commit=pending date=2026-12-15 -->

Where to start reading for a change, which tests cover each area, and what is
easy to miss. Navigation only: open the files it names and check the current
code before changing anything. If this map and the code disagree, the code wins;
fix the map in the same change.

## What this is

SurgeIQ Lab: a cycling training platform. Riders import rides (Strava, FIT
upload), get a generated weekly plan and ride analysis, and send structured
workouts to Garmin or Wahoo; coaches manage a roster, assign plans as drafts and
comment on rides. A public, pre-rendered content site (guides and calculators)
ships from the same frontend. Stack: Django + DRF (`backend/`), Postgres
(Supabase in production, SQLite in CI), React 18 + TypeScript + Vite
(`frontend/`), Playwright end-to-end tests (`tests/`).

## Commands

| Task | Command |
|---|---|
| Local stack (Postgres + backend) | `docker compose up --build` |
| Backend deps | `cd backend && pip install -r requirements.txt` |
| Backend dev server | `cd backend && python manage.py runserver` (needs `DATABASE_URL`, `DJANGO_DEBUG=true`) |
| One backend test module | `cd backend && DATABASE_URL=sqlite:///ci.sqlite3 DJANGO_DEBUG=true python manage.py test training.tests.test_bikes` |
| All backend tests | `cd backend && python manage.py test training` |
| Frontend deps / dev | `cd frontend && npm ci` / `npm run dev` (port 5173) |
| Frontend typecheck | `cd frontend && npm run typecheck` |
| Frontend unit tests (all / one) | `cd frontend && npm test` / `npx tsx --test src/tests/pages/rideFueling.test.ts` |
| Frontend build (+ SSR prerender) | `cd frontend && npm run build` |
| E2E (all / one spec) | repo root: `npm ci && npx playwright test` / `npx playwright test tests/week-budget.spec.ts` |

## How the pieces fit

- **Entry points.** `backend/core/urls.py` mounts everything under `/api/` via
  `backend/training/urls.py`. `frontend/src/main.tsx` mounts `BrowserRouter` →
  `frontend/src/routes/RootRoutes.tsx`, which serves public pages and, behind
  `AuthGate`, the signed-in app (`frontend/src/App.tsx` →
  `frontend/src/routes/AppRoutes.tsx`).
- **Layers.** One Django app, `training`: `views/` (HTTP, auth, ownership
  checks) → `services/` (domain logic, no request objects) → `models/`.
  The backend is authoritative for every calculation the app shows.
- **Data.** Models in `backend/training/models/__init__.py` (plus
  `equipment.py`, `messaging.py`, `climbs.py`); migrations in
  `backend/training/migrations/`; column-level notes in `docs/data-model.md`.

## Main flows

1. **Ride import (Strava):** `frontend/src/hooks/useStrava.ts` → `frontend/src/api/strava.ts` →
   `backend/training/views/__init__.py:strava_sync` / `strava_webhook` → `backend/training/services/strava.py` → `Activity`.
2. **FIT upload:** `frontend/src/pages/Today.tsx` → `backend/training/views/__init__.py:upload_fit` →
   `backend/training/services/fit_import.py` → `Activity` (+ `SavedRecording` if the rider keeps the file).
   A zip of FIT files: `frontend/src/hooks/useFitArchiveImport.ts` (runs batches app-wide) →
   `backend/training/views/fit_archive.py` → `services/fit_archive.py` (safe unzip, batches, report) →
   `fit_import.import_activity(force=True)`, so overlapping rides land in the duplicate review (`test_fit_archive.py`).
3. **Weekly plan:** `frontend/src/pages/WeeklyPlan.tsx` → `frontend/src/api/trainingWeek.ts` →
   `backend/training/views/training_week.py:generate_training_week` → `backend/training/services/coaching/planner.py` →
   `backend/training/services/coaching/persist.py` → `TrainingWeek` + `Workout`.
4. **Ride analysis page:** `frontend/src/pages/RideAnalysis.tsx` → `frontend/src/api/rideAnalysis.ts` →
   `backend/training/views/__init__.py:ActivityViewSet` → `services/ride_timeline.py`, `best_efforts.py`, `ride_zones.py`, `interval_analysis.py`.
5. **Send to device:** `frontend/src/components/BikeComputerPanel.tsx` → `backend/training/views/garmin.py` / `wahoo.py` / `device_export.py` →
   `services/workout_structure.py` (canonical workout) → `services/garmin.py`, `services/wahoo.py`, `services/exporters/`.
6. **Coach assigns a plan:** `frontend/src/pages/Coaching.tsx` → `frontend/src/api/coach.ts` →
   `backend/training/views/coach.py:assign_training_plan` (drafts) → `publish_draft_workouts`.

## By task area

Backend tests are in `backend/training/tests/`; e2e specs in `tests/`.

| Area | Start here | Shared rules | Tests |
|---|---|---|---|
| Auth, account, privacy | `backend/training/auth.py`, `backend/training/views/account.py` | `auth.py:current_athlete`, `privacy_status` | `test_email_login.py`, `test_privacy.py` |
| Invite-only sign-up (gate, public request form, admin invite list) | `backend/training/views/invites.py` (`public/invite-request/`, `admin/invites/`, `admin/invite-requests/<id>/`), `frontend/src/pages/AdminInvites.tsx` (`/admin/invites`), `frontend/src/public/RequestInvite.tsx` (on `/accounts/` and in `auth/auth.tsx` on the `invite_required` code) | `services/invites.py` (`may_sign_up`, `claim`), `models/invites.py`, `ACCOUNTS_INVITE_ONLY` in `core/settings.py`, `features.ts:accountsEnabled` | `test_invites.py`, `src/tests/auth/accountsAvailability.test.ts`, `tests/invite-only-accounts.spec.ts` |
| Rides and analysis | `backend/training/views/__init__.py:ActivityViewSet` | `services/best_efforts.py`, `services/ride_timeline.py` | `test_ride_timeline.py`, `test_best_efforts.py` |
| Weekly planner | `backend/training/services/coaching/planner.py` | `services/coaching/types.py`, `budget.py` | `test_weekly_plan.py`, `test_week_load.py`, `test_limiter_training.py`, `tests/week-budget.spec.ts` |
| Workouts and devices | `backend/training/services/workout_structure.py` | `services/device_capabilities.py` | `test_workout_export.py`, `test_garmin.py`, `test_wahoo.py` |
| Move or copy a workout block | `backend/training/views/workout_block.py`, `frontend/src/components/WorkoutBlockDialog.tsx` | `services/workout_block.py`, `services/coaching/availability.py:conflict`, `garmin.py:mark_needs_sync`/`sync_change` | `test_workout_block.py`, `src/tests/pages/workoutBlock.test.ts`, `tests/workout-block.spec.ts` |
| Preview plan changes (rider) | `backend/training/views/plan_preview.py`, `frontend/src/components/PlanPreviewDialog.tsx` (on `WeeklyPlan.tsx` and `Calendar.tsx`) | `services/plan_preview.py`; `season_analysis.season_load(sessions=...)` and `planned_workouts`; `coaching/swaps.swap_options` (shorter versions); `workout_block.stand_in` + `availability.conflict`; confirm posts `plan-preview/save/` with the `plan_token`, saving every change in one transaction (`persist.adjust`, the workout edit's Garmin marking, queued device removals) | `test_plan_preview.py`, `src/tests/pages/planPreview.test.ts`, `tests/plan-preview.spec.ts` |
| Coaching | `backend/training/views/coach.py`, `coach_plans.py`, `coach_rides.py` | `views/coach.py:visible_to` | `test_coach_*.py`, `tests/coach-*.spec.ts` |
| Performance and trends | `backend/training/views/trends.py`, `season_analysis.py` | `services/performance.py`, `services/trends.py`, `services/threshold_trend.py` (Training analysis season chart) | `test_season_analysis.py`, `test_threshold_trend.py`, `test_cycling_comparison.py`, `test_power_profile.py`, `frontend/src/tests/pages/thresholdTrend.test.ts`, `tests/training-analysis.spec.ts` |
| Aerobic progress (Training Analysis: EF per steady ride, 28-day line, decoupling) | `services/aerobic_progress.py` (steady-ride rule, trend), returned by `views/season_analysis.py:training_analysis`; `frontend/src/components/AerobicProgress.tsx` | decoupling saved as `best_efforts['aerobic_decoupling']` by `best_efforts.calculate_efforts`, `ride_zones.save_timeline_records` and `effort_backfill.refresh_zone_records`/`rides_lacking_decoupling` | `test_aerobic_progress.py`, `test_effort_backfill.py`, `frontend/src/tests/pages/aerobicProgress.test.ts`, `tests/training-analysis.spec.ts` |
| Interval results at analysis and Lab's Interval execution card | `backend/training/services/interval_results.py`, `backend/training/views/interval_execution.py`, `frontend/src/components/IntervalExecution.tsx` | `interval_results.refresh` from `effort_backfill` (queue, backfill), `correction_refresh`, `analysis_queue.refresh_after_match` (manual match); season in `services/interval_execution.py`; block review reads `held_work_target`/`up_to_date` | `test_interval_results_at_analysis.py`, `test_block_review.py`, `test_workout_compliance.py`, `frontend/src/tests/pages/intervalExecution.test.ts`, `tests/interval-execution.spec.ts` |
| Repeatability and time to exhaustion (Lab card, coach athlete page) | `backend/training/views/repeatability.py`, `frontend/src/components/Repeatability.tsx` | `services/repeatability.py` (rules in `analysis_rules.py`), saved as `best_efforts['repeatability']` by `best_efforts.calculate_efforts`, `ride_timeline.build_timeline` (via `ride_zones.save_timeline_records`) and `effort_backfill.refresh_zone_records`/`rides_lacking_repeatability`; W′ balance from `season_analysis.w_prime_track` | `test_repeatability.py`, `test_effort_backfill.py`, `frontend/src/tests/pages/repeatability.test.ts`, `tests/repeatability.spec.ts` |
| Recovery trends (Lab's Recovery/readiness card, coach athlete page) | `backend/training/views/recovery.py`, `frontend/src/components/Recovery.tsx` (`RecoveryPanel` on `CoachAthleteCalendar.tsx`) | `services/recovery.py`: usual level, flag line and flag days from `check_in_flags.py` (`check_ins_for`, `usual_level`, `flags_on`, `starts_in`), load and form from `season_analysis.season_load`; logged weight with W/kg, and weekly work (kJ, each ride once through `copies_of_each`); title in `frontend/src/utils/recovery.ts` | `test_recovery.py`, `test_check_in_flags.py`, `frontend/src/tests/pages/recovery.test.ts`, `tests/recovery.spec.ts` |
| Block response (Training Analysis: weekly dose against rolling best power and EF, plan blocks) | `services/block_response.py`, served by `views/season_analysis.py:block_response_view` (`performance/block-response/`, `coach/athletes/<id>/block-response/`, same checks as `training_analysis` via `_analysed`); `frontend/src/components/BlockResponse.tsx` | `weekly_zone_time.weekly_zone_seconds`/`zone_split` (high share), `aerobic_progress.steady_reason`, `season_analysis.season_load` (load), `TrainingWeek.objective` and `analysis['season']` (blocks), rule values in `analysis_rules.py` | `test_block_response.py`, `frontend/src/tests/pages/blockResponse.test.ts`, `tests/block-response.spec.ts` |
| Season comparison (Training Analysis: this calendar year over last, by week) | `services/season_comparison.py`, served by `views/season_analysis.py:season_comparison_view` (`performance/season-comparison/`, `coach/athletes/<id>/season-comparison/`); `frontend/src/components/SeasonComparison.tsx`, `utils/seasonComparison.ts` | `block_response.read_rides`/`rolling_best`/`rolling_efficiency` (shared), `season_analysis.season_load` (fitness), the `block_response` rule values; `effort_backfill.rides_lacking_season_zones` picks older rides to fetch zones for | `test_season_comparison.py`, `test_effort_backfill.py`, `frontend/src/tests/pages/seasonComparison.test.ts` |
| Variability Index over time (Training Analysis: how evenly the rider rides) | `services/variability.py`, served by `views/season_analysis.py:variability_view` (`performance/variability/`, `coach/athletes/<id>/variability/`); `frontend/src/components/VariabilityTrend.tsx`, `utils/variability.ts` | `trends.cycling_rides`, `STEADY_INTENSITY_BAND` and the `variability` rule values in `analysis_rules.py` | `test_variability.py`, `frontend/src/tests/pages/variability.test.ts`, `tests/variability-trend.spec.ts` |
| Power at the same heart rate (Training Analysis: monthly watts per heart-rate band) | `services/power_at_heart_rate.py`, served by `views/season_analysis.py:power_at_heart_rate_view` (`performance/power-at-heart-rate/`, `coach/athletes/<id>/power-at-heart-rate/`); `frontend/src/components/PowerAtHeartRate.tsx`, `utils/powerAtHeartRate.ts` | saved as `best_efforts['power_at_heart_rate']` by `best_efforts.calculate_efforts`, `ride_timeline.build_timeline` (via `ride_zones.save_timeline_records`) and `effort_backfill.refresh_zone_records`/`rides_lacking_power_at_heart_rate`; rules in `analysis_rules.py` | `test_power_at_heart_rate.py`, `frontend/src/tests/pages/powerAtHeartRate.test.ts` |
| Fueling and late-ride fade (Lab's Fueling card) | `services/fueling_fade.py`, returned as `fueling_fade` by the performance view (`views/__init__.py`); `frontend/src/components/FuelingFade.tsx` in `pages/Lab.tsx` | decoupling from `aerobic_progress.saved_decoupling`; retention from `performance.add_retention`, `power_after_retention_kj`, `retention_pct`; carbs an hour from `fueling.carbs_per_hour`; rule values `FUELING_*` in `analysis_rules.py` | `test_fueling_fade.py`, `frontend/src/tests/pages/fuelingFade.test.ts`, `tests/lab-real-numbers.spec.ts` |
| Heat and altitude (Lab's Environment card) | `services/ride_environment.py`, served by `views/ride_environment.py` (`performance/environment/`, needs consent); `frontend/src/components/EnvironmentComparison.tsx` in `pages/Lab.tsx`, wording in `utils/environment.ts`, charts from `RideScatter.tsx` (shared with `FuelingFade.tsx`) | `best_efforts['ride_conditions']` and `['power_at_heart_rate']`; `power_at_heart_rate.py` (`copies_of_each`, `ride_outcome`, `why_missing`, `band_of`), `aerobic_progress.steady_reason`; rule values `ENVIRONMENT_*` in `analysis_rules.py` | `test_ride_environment.py`, `frontend/src/tests/pages/environment.test.ts`, `tests/environment.spec.ts` |
| Out-and-back drag test (ride page and Lab's Aerodynamics card) | `services/drag_test.py` (finds the passes, solves wind and CdA), `services/drag_results.py` (positions), `models/drag_test.py`, served by `views/drag_test.py`; `frontend/src/components/RideDragTest.tsx`, `Aerodynamics.tsx` and `DragPositions.tsx`, wording in `utils/dragTest.ts` | `best_efforts['drag_runs']`, saved by `ride_timeline.build_timeline`; rule values `DRAG_*` in `analysis_rules.py` | `test_drag_test.py`, `test_drag_results.py`, `frontend/src/tests/pages/dragTest.test.ts`, `tests/drag-test.spec.ts`, `tests/drag-test-screens.spec.ts` |
| Torque and cadence (Training Analysis and the ride page: four quadrants) | `services/pedal_quadrants.py`, served by `views/season_analysis.py:pedal_quadrants_view` (`performance/pedalling/`, `coach/athletes/<id>/pedalling/`; `?activity=` for one ride, else `?weeks=`); `frontend/src/components/PedalQuadrants.tsx`, `utils/pedalQuadrants.ts` | grids saved by `services/pedalling.py` as `best_efforts['pedalling']`; `power_at_heart_rate.why_missing`, `trends.cycling_rides`; rule values `QUADRANT_*` in `analysis_rules.py` | `test_pedal_quadrants.py`, `frontend/src/tests/pages/pedalQuadrants.test.ts`, `tests/pedal-quadrants.spec.ts` |
| Climb efforts (scan on upload and first open, coach view) | `backend/training/views/climbs.py` | `services/climbs.py`, `services/effort_backfill.py:scan_climbs` | `test_climbs.py` |
| Scheduled background jobs (schedule, run records, owner alerts, admin status page) | `backend/training/management/commands/run_scheduler.py` (the compose `scheduler` service), `frontend/src/pages/AdminJobs.tsx` (`/admin/jobs`, admin role) → `GET /api/admin/jobs/` (`views/scheduled_jobs.py`) | `services/scheduler.py` (`JOBS` is the schedule; slots, misses, alerts, pruning), `models/scheduled_jobs.py:JobRun`, `OWNER_EMAIL` in `core/settings.py` | `test_scheduler.py` |
| Error and uptime monitoring (error reports, public health check, scheduler heartbeat ping) | `backend/core/error_reporting.py`, `GET /api/health/` (`views/health.py`), `frontend/src/errorReporting.ts` | `scrub_event`/`utils/errorScrub.ts:scrubEvent` (what an error report may carry; keep the two alike), `scheduler.is_alive` (the heartbeat is the newest `JobRun`), `scheduler.ping_heartbeat_url`; setup in README, "Monitoring" | `test_monitoring.py`, `frontend/src/tests/pages/errorScrub.test.ts` |
| Strava rides analysed on arrival (webhook queue) | `views/__init__.py:strava_webhook` → `management/commands/analyse_new_rides.py` | `services/analysis_queue.py` (claim, retry, consent), `models/analysis_queue.py`; shares `effort_backfill.claim_climb_scan` with the ride page | `test_analysis_queue.py` |
| Why ride data is missing (Activities analysis status filter) | `frontend/src/pages/Activities.tsx` → `GET /api/activities/data-status/` (`views/__init__.py:ActivityViewSet.data_status`) | `services/ride_data_status.py` (reads the analysis queue, `best_efforts` markers, kept FIT files, `import_context['gps']` set by `fit_import.py` and `strava.py:strava_recorded_gps`); copy and filter in `frontend/src/utils/rideDataStatus.ts`; "Add FIT file" opens the ride page's FIT loader with `?fit=1` | `test_ride_data_status.py`, `rideDataStatus.test.ts`, `tests/ride-data-status.spec.ts` |
| Goal tracking, suggested goals and past goals | `backend/training/views/goals.py` (`goal/`, `goal/suggestion/`, `goal/history/` and the coach's), `frontend/src/components/GoalProgress.tsx`, `PastGoals.tsx` | `services/goals.py` (values, trend rule, `close` keeps a removed or replaced goal as a `PastGoal`), `services/goal_suggestion.py` (the limiter's suggested target and date, one rule), `services/power_profile.py`, `services/season_analysis.py:month_ends`, `power_model` | `test_goals.py`, `test_goal_suggestion.py`, `frontend/src/tests/pages/goalProgress.test.ts`, `tests/past-goals.spec.ts` |
| Goal tracking and suggested goals | `backend/training/views/goals.py` (`goal/`, `goal/suggestion/` and the coach's), `frontend/src/components/GoalProgress.tsx` | `services/goals.py` (values, trend rule), `services/goal_suggestion.py` (the limiter's suggested target and date, one rule), `services/power_profile.py`, `services/season_analysis.py:month_ends`, `power_model` | `test_goals.py`, `test_goal_suggestion.py`, `frontend/src/tests/pages/goalProgress.test.ts` |
| Coach notes on the goal and limiter (rider and active coaches read; any active coach writes) | `backend/training/views/coach_explanations.py` (`coach/athletes/<id>/notes/<goal|limiter>/`), `frontend/src/components/CoachExplanationNote.tsx` (in `GoalProgress.tsx` and `PowerProfile.tsx`) | `services/coach_explanations.py` (the shown note, added to `goal/` and `power-profile/` replies); `views/goals.py` deletes the goal note with the goal | `test_coach_explanations.py`, `tests/coach-goal-notes.spec.ts` |
| Goal progress notices (reached, behind, a month left; opt-in in Profile, Notifications) | `backend/training/management/commands/send_goal_notices.py` (daily) | `services/goal_notices.py` (`GoalWatch` is what the last run saw, `GoalNotice` one claim per change and recipient; browser alerts via `services/message_push.py` kind `goal`), `GoalProgress.tsx` (`#goal` anchor) | `test_goal_notices.py`, `tests/notification-settings.spec.ts`, `tests/power-profile-goals.spec.ts` |
| "How this is worked out" notes (profile, limiter sessions, suggested goals, polarization, aerobic progress, repeatability) | `backend/training/services/analysis_rules.py` (every rule value and `RULE_VALUES`; `confirmed()` reads the owner's `RuleConfirmation`; recorded in `docs/analysis-rules.md`), `frontend/src/components/RuleNote.tsx` | `utils/powerProfile.ts:profileHow`, `coaching/planner.py:limiter_rule`/`_limiter_how` (saved as `plan.limiter_how`), `goal_suggestion.py` (`how`), `aerobic_progress.py` (`how`), `weekly_zone_time.py` (rule values in the reply; `WeeklyZoneTime.tsx` words them) | `test_rule_explanations.py`, `test_weekly_zone_time.py`, `tests/weekly-zone-time.spec.ts`, `frontend/src/tests/pages/powerProfile.test.ts` |
| Owner rule review (admin confirms analysis rules; a changed value clears a confirmation) | `backend/training/views/analysis_rules.py` (`GET admin/rules/`, `POST`/`DELETE admin/rules/<rule>/confirmation/`), `frontend/src/pages/AdminRules.tsx` (`/admin/rules`, lazy-loaded) | `analysis_rules.py:RULE_VALUES`/`fingerprint`/`confirmed`, `models/rule_confirmations.py`; the page reads `docs/analysis-rules.md` itself (`utils/analysisRulesDoc.ts`, `?raw` import allowed by `frontend/vite.config.ts`) | `test_rule_confirmation.py`, `test_rule_explanations.py` (registry and doc agree), `frontend/src/tests/pages/analysisRulesDoc.test.ts`, `tests/admin-rules.spec.ts` |
| RPE drift (effort against intensity) | `backend/training/views/rpe_drift.py` | `services/rpe_drift.py`, `RpeDrift.tsx` | `test_rpe_drift.py`, `tests/rpe-drift.spec.ts` |
| Bikes and part wear | `backend/training/views/equipment.py` | `services/equipment.py` | `test_bikes.py` |
| Messaging | `backend/training/views/messaging.py` | `services/messaging.py` | `test_messaging.py` |
| Weekly summary (opt-in in Profile, Notifications; Today card, email turn-off link) | `backend/training/views/weekly_summary.py`, `frontend/src/components/WeeklySummaryCard.tsx` | `services/weekly_summary.py` (reuses `season_analysis.week_load`, `monthly_recap.power_bests`, `goals.progress`, `workout_reminders.is_long`) | `test_weekly_summary.py`, `frontend/src/tests/pages/weeklySummary.test.ts` |
| Notification settings (Profile, Notifications; all-emails-off switch) | `backend/training/views/notifications.py`, `frontend/src/components/NotificationsPanel.tsx` | `services/notifications.py:settings_link` (the link every email ends with); each sender checks `Athlete.all_emails_off` | `test_notifications.py`, `tests/notification-settings.spec.ts` |
| Fitness ramp band (shared between This Week and Training Analysis) | `backend/training/services/analysis_rules.py` | `season_analysis.py:steep_ramp`, `training_consistency.py` | `test_training_consistency.py` |
| Guides setup steps (Learn; goal, notifications and power profile steps stay ticked in `Athlete.setup_done`) | `backend/training/views/guides.py` (`guides/read/`, `guides/setup/`), `frontend/src/hooks/useGuideProgress.ts` | `services/setup_steps.py`, `frontend/src/pages/learn/guideContent.ts`, `utils/powerProfile.ts:profileGapNote` | `test_setup_steps.py`, `test_guide_marks.py`, `tests/in-app-guides.spec.ts` |
| Rider profile comparison (Lab and the coach view) | `backend/training/views/profile_shape.py:rider_profile_view` | `services/rider_profile.py` uses `power_profile.judge_shape`; `RiderProfileComparison.tsx`, `utils/riderProfile.ts` | `test_rider_profile.py`, `src/tests/pages/riderProfile.test.ts`, `tests/rider-profile.spec.ts` |
| Race types on rides and events | `backend/training/services/race_types.py`, `views/__init__.py:ActivityViewSet.race_type` and `.race` (marking a FIT or Wahoo ride), `serializers/events.py` | `RACE_TYPES` in `models/__init__.py`; `frontend/src/utils/raceTypes.ts`, `components/RideRaceMark.tsx`, `RideRaceType.tsx`, `EventForm.tsx`, `EventDetailModal.tsx`, `RacePacing.tsx` | `test_race_types.py`, `tests/race-types.spec.ts`, `tests/ranked-races.spec.ts` |
| Public site | `frontend/src/public/site.ts`, `frontend/src/public/routes.tsx` | `frontend/src/public/seo.ts` | `frontend/src/tests/public/` |
| Training consistency (12-month heatmap and weekly ramp) | `backend/training/views/season_analysis.py:training_analysis` | `services/training_consistency.py`, `TrainingConsistency.tsx` | `test_training_consistency.py`, `tests/training-consistency.spec.ts` |
| Frontend app screens | `frontend/src/routes/AppRoutes.tsx` | `frontend/src/api/index.ts:apiFetch` | `frontend/src/tests/pages/`, `tests/*.spec.ts` |

## Constraints that are easy to miss

- **Coach drafts are invisible to the athlete.** Every athlete-facing workout
  query filters `is_draft=False` (`views/__init__.py:WorkoutViewSet`,
  `views/device_export.py`). A new workout query must do the same.
- **Health-data consent gates ride analytics.** `Athlete.has_health_consent`;
  coaches see GPS routes only if the athlete opted in (`coach_route_sharing_at`,
  checked in `views/coach_rides.py`).
- **Accounts need an API and, deployed, an invite.** `frontend/src/features.ts:accountsEnabled`
  offers sign-in only on localhost or in a build with `VITE_API_BASE_URL`; the
  backend refuses sign-up without an unused invite while `ACCOUNTS_INVITE_ONLY`
  is on (`services/invites.py`, checked in `auth.py:session`, the only place
  accounts are made). Events, challenges and the AI coach are switched off by
  flags in `features.ts`.
- More in [Concerns](CONCERNS.md).

## Open questions

- [ASK USER] Where the backend is hosted in production. The background jobs run from the `scheduler` service
  beside `backend` (owner's choice, roadmap item 104), so the host must run that service too.

## More

- [Architecture](ARCHITECTURE.md), [Backend modules](BACKEND.md), [Frontend](FRONTEND.md),
  [Integrations](INTEGRATIONS.md), [Testing](TESTING.md), [Concerns](CONCERNS.md)
- Requirements: `PRODUCT.md`; roadmap: `ROADMAP.md`; feature inventory: `FEATURE.md`.
  Working rules: `AGENTS.md`. Setup detail: `README.md`.
