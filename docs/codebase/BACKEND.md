# Backend modules (`backend/training/`)

## Models

`models/__init__.py` holds most tables; `models/equipment.py` (`Bike`,
`BikePart`), `models/messaging.py` (`CoachNote`, `TeamAnnouncement`,
push subscriptions) and `models/climbs.py` (`Climb`, `ClimbEffort`) hold the rest. Column notes: `docs/data-model.md`.

| Model | Owns |
|---|---|
| `Athlete` | Profile, role (`athlete`/`coach`/`admin`), FTP, zones, consents, encrypted provider tokens |
| `AthleteSetting`, `HeartRateZoneSetting` | Dated history of FTP/weight and HR zones (rides use the value in effect) |
| `Activity` | A ride or session; provider IDs, metrics, best efforts, `bike`, `duplicate_of` |
| `SavedRecording`, `RecordedInterval`, `RideFeedback` | Kept FIT file, rider-marked intervals, coach comments |
| `PerformanceGoal`, `GoalWatch`, `GoalNotice`, `CoachExplanation` (`models/goals.py`) | The rider's goal, what the notice job last saw, queued notices, and a coach's note on the goal or limiter |
| `TrainingWeek`, `Workout` | Planned weeks and sessions; `Workout.is_draft`, `assigned_by`, `completed_activity`, `interval_result` (cached time-in-target) |
| `WorkoutTemplate`, `WorkoutTemplateGroup(Item)`, `SavedWorkout` | Workout library and plan templates |
| `DailyState`, `DailyCheckIn` | Fitness/fatigue state and daily check-ins |
| `CoachAthlete` | Coach link (invitation state); messages hang off it |
| `MessageRead` | Per-person cursor for one private coaching thread or the announcements feed |
| `Event`, `RaceCourse`, `EventParticipant`, `Challenge*` | Calendar events, race courses, challenges |

## Views (`views/`)

| File | Endpoints (under `/api/`) |
|---|---|
| `__init__.py` | athletes/activities/workouts viewsets, `dashboard/`, `performance/`, `fit/upload/`, `strava/*`, `export-workout/` |
| `account.py` | password reset, email verification, export, delete, consents, time zones |
| `training_week.py` | `training-week/*` (generate, FTP, sessions, swaps, suggestions, availability), `season-plan/` |
| `coach.py`, `coach_plans.py`, `coach_rides.py`, `coach_follow_up.py` | `coach/*`, `my-coaches/`; `coach/follow-up/` (GET queue, POST mark reviewed or reopen) |
| `workout_block.py` | `workout-blocks/preview/` and `workout-blocks/` (rider), `coach/athletes/<id>/workout-blocks/*` (active coach): move or copy a date range of workouts, preview token checked under lock; Garmin follows like a single move |
| `device_export.py`, `garmin.py`, `wahoo.py` | FIT/zip export, device status, send to Garmin/Wahoo, OAuth |
| `trends.py`, `season_analysis.py`, `block_review.py` | `performance/trends/*`, weekly intensity, monthly recap, analysis, block review (its weekly execution reads `interval_results.held_work_target` and `weekly_intensity.ride_level`) |
| `repeatability.py` | `performance/repeatability/` and `coach/athletes/<id>/repeatability/` (active link + training data consent): Lab's repeatability card |
| Threshold trend in `season_analysis.py` | `performance/analysis/` includes `threshold_trend` for riders and in the consent-gated coach view. |
| `profile_shape.py` | `performance/power-profile/` and `coach/athletes/<id>/power-profile/` (active link + training data consent); `PATCH {train_limiter}` sets the limiter-training switch in `plan_preferences`. `performance/rider-profile/` and `coach/athletes/<id>/rider-profile/` (same checks, `_profile_athlete`; `?race_type=`) serve Lab's five-axis rider profile comparison. Not named `power_profile.py`: a submodule of that name would replace `views.power_profile` (the service function `__init__.py` imports) |
| `rpe_drift.py` | `performance/rpe-drift/` and `coach/athletes/<id>/rpe-drift/` |
| `equipment.py` | `bikes/*` (including `bikes/service-reminders/`), `activities/<id>/bike/` |
| `climbs.py` | `climbs/`, `climbs/<id>/`, the coach's `coach/athletes/<id>/climbs/` (and `<climb_id>/`), `climb_efforts` and `climbs_pending` on ride details, `activities/<id>/climbs/` (scan on first open), and the scan after a FIT upload |
| `benchmarks.py` | `benchmarks/` (the rider's climbs, route names and saved interval names to pick from) and `benchmarks/<kind>/?key=` (every attempt with time, W/kg, heart rate, Efficiency Factor, best and latest; `services/benchmarks.py`). Rider only, training data consent |
| `events.py`, `challenges.py` | events, race course/pacing/result, announcements, challenges |
| `messaging.py`, `check_ins.py`, `guides.py` | messages, inbox unread counts and read acknowledgements, check-ins, guide read marks and the server-side setup steps (`/api/guides/setup/`, `services/setup_steps.py`) |
| `workout_templates.py`, `calendar_import.py` | template library, saved workouts, CSV calendar import |
| `sensor_corrections.py`, `recorded_intervals.py`, `personal_data.py`, `public_tools.py`, `athlete_profile.py` | per-ride edits, personal access token data, public FIT tool, coach view of a profile |

## Services (`services/`)

| Group | Files |
|---|---|
| Training consistency | `training_consistency.py` (12-month day kinds and weekly fitness ramp against the `RAMP_BAND_*` band, from `season_analysis.season_load`); `season_analysis.steep_ramp` is the warning rule. |
| Weekly planner (`coaching/`) | `planner.py` (objective → layout → sessions → load checks; `limiter_lean` picks the midweek hard session for the power-profile limiter, fed by `power_profile.plan_limiter` in `persist.py`), `sessions.py` (session → canonical structure), `budget.py`, `state.py`, `metrics.py`, `adjustments.py` (reviewed week changes using recent work-step targets), `swaps.py`, `availability.py`, `season.py`, `season_plan.py`, `block_review.py`, `persist.py` (DB side), `types.py` |
| Ride data status | `ride_data_status.py` (each ride's read-only analysis status for the Activities filter) |
| Canonical workouts | `workout_block.py` (move or copy a date range: placements, skips, availability conflicts, preview fingerprint), `workout_structure.py` (the single normalization layer), `workout_import.py`, `calendar_import.py`, `exporters/fit.py`, `exporters/trainer.py` |
| Benchmarks | `benchmarks.py` (attempts on a climb, route name or saved interval name) |
| Providers | `strava.py`, `garmin.py`, `wahoo.py`, `wahoo_import.py`, `fit_import.py`, `fit_archive.py` (zip of FIT files, imported in leased batches), `activity_matching.py`, `duplicate_rides.py`, `device_capabilities.py`, `device_removal.py` |
| Ride analysis | `best_efforts.py`, `effort_backfill.py`, `analysis_queue.py` (webhook-queued Strava rides, drained by `analyse_new_rides`), `ride_timeline.py`, `ride_zones.py`, `ride_route.py`, `ride_distance.py`, `ride_highlights.py`, `ride_comparison.py`, `repeat_sessions.py`, `interval_analysis.py`, `suggested_intervals.py`, `recorded_intervals.py`, `sensor_corrections.py`, `correction_refresh.py`, `aerobic_decoupling.py` (saved per ride as `best_efforts['aerobic_decoupling']` by `best_efforts.calculate_efforts`), `repeatability.py` (hard efforts, fade and time to exhaustion per ride, saved as `best_efforts['repeatability']` by `best_efforts.calculate_efforts` with the CP and W′ from `season_analysis.ride_power_model`; season view for Lab), `workout_start.py`, `workout_compliance.py`, `interval_results.py` (saves time in target and the work-step breakdown onto the linked workout), `saved_recordings.py`, `climbs.py` (climb detection, matching, saving; scanned by `effort_backfill.scan_climbs`) |
| Performance | `performance.py` (power curve, peaks, durability, the durability trend with its last-45-days flag and the monthly retention after 2,000 kJ; `ride_power_bests` and `effort_weight` shared), `power_profile.py` (5 s–20 min strengths and limiters relative to the rider's own shape, in four 90-day blocks), `goal_suggestion.py` (a goal for the latest block's limiter: 90-day best plus 3–10% by its trend, 12 weeks out), `analysis_rules.py` (every value the profile, limiter sessions, suggested goals, polarization, aerobic progress, durability retention and repeatability use, and `OWNER_CONFIRMED`; recorded in `docs/analysis-rules.md`), `aerobic_progress.py` (Efficiency Factor and saved decoupling for steady endurance rides, indoor and outdoor apart, for Training Analysis), `trends.py`, `season_analysis.py` (also `ride_power_model` and `w_prime_track`, the W′ balance model shared by the ride page and `repeatability.py`), `weekly_intensity.py`, `weekly_zone_time.py` (weekly power and heart-rate zone seconds from each ride's saved zone records, period splits and polarization; `ride_power_bests` and `effort_weight` shared), `power_profile.py` (5 s–20 min strengths and limiters relative to the rider's own shape, in four 90-day blocks), `goal_suggestion.py` (a goal for the latest block's limiter: 90-day best plus 3–10% by its trend, 12 weeks out), `analysis_rules.py` (every value the profile, limiter sessions, suggested goals and durability retention use, and `OWNER_CONFIRMED`; recorded in `docs/analysis-rules.md`), `trends.py`, `season_analysis.py`, `weekly_intensity.py`, `monthly_recap.py`, `ftp_suggestion.py`, `category.py`, `training.py`, `activity_load.py`, `session_history.py`; recorded in `docs/analysis-rules.md`), `trends.py`, `season_analysis.py`, `threshold_trend.py` (12 months of CP, W′, set FTP and W/kg, FTP changes, whether W/kg moved with watts or weight, next A race and goal for Training analysis), `weekly_intensity.py`, `monthly_recap.py`, `ftp_suggestion.py`, `category.py`, `training.py`, `activity_load.py`, `session_history.py` |; `ride_power_bests` and `effort_weight` shared), `power_profile.py` (5 s–20 min strengths and limiters relative to the rider's own shape, in four 90-day blocks), `goal_suggestion.py` (a goal for the latest block's limiter: 90-day best plus 3–10% by its trend, 12 weeks out), `analysis_rules.py` (every value the profile, limiter sessions, suggested goals and polarization index use, and `OWNER_CONFIRMED`; recorded in `docs/analysis-rules.md`), `trends.py`, `season_analysis.py`, `weekly_intensity.py`, `weekly_zone_time.py` (weekly power and heart-rate zone seconds from each ride's saved zone records, period splits and polarization; `weekly_zone_seconds` and `zone_split` for other callers), `monthly_recap.py`, `ftp_suggestion.py`, `category.py`, `training.py`, `activity_load.py`, `session_history.py` |; `ride_power_bests` and `effort_weight` shared), `power_profile.py` (5 s–20 min strengths and limiters relative to the rider's own shape, in four 90-day blocks), `goal_suggestion.py` (a goal for the latest block's limiter: 90-day best plus 3–10% by its trend, 12 weeks out), `analysis_rules.py` (every value the profile, limiter sessions, suggested goals and aerobic progress use, and `OWNER_CONFIRMED`; recorded in `docs/analysis-rules.md`), `aerobic_progress.py` (Efficiency Factor and saved decoupling for steady endurance rides, indoor and outdoor apart, for Training Analysis), `trends.py`, `season_analysis.py`, `weekly_intensity.py`, `monthly_recap.py`, `ftp_suggestion.py`, `category.py`, `training.py`, `activity_load.py`, `session_history.py` |
| Races | `race_calendar.py`, `race_course.py`, `race_pacing.py`, `race_pacing_review.py`, `race_review.py`, `events.py`, `challenges.py` |
| Rider profile | `rider_profile.py` (Lab race demands for the last 90 days, the 90 before, all-time and races); `power_profile.judge_shape` is the limiter rule. |
| Coaching comms | `messaging.py`, `message_email.py`, `message_push.py`, `coach_email.py`, `team_report.py` (goal status from `goals.progress`, latest-block profile from `power_profile.team_profile`), `team_workout_quality.py` (shared consent-gated calendar grades and ride links, and `missed_key_sessions`), `check_in_flags.py` (`flag_starts`: the day each flag appeared), `coach_follow_up.py` (the follow-up queue from those same rules; per-coach `FollowUpReview` marks) |
| RPE drift | `rpe_drift.py` (session RPE against Intensity Factor by band, recent 21 days against the 42 before); its rule values are in `analysis_rules.py`. |
| Other | `account.py`, `account_export.py`, `equipment.py` (bike wear), `bike_service.py` (service limits and alerts), `goal_notices.py` (goal progress notices), `fueling.py`, `gamification.py`, `safe_xml.py` |

`backend/training/guide_catalog.json` lists in-app guides (shared with the
frontend guide catalog test). `backend/training/templates/training/coach_digest.html`
is the coach email.
