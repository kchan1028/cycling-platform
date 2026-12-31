# Data retention

| Data | Kept until | Mechanism |
|---|---|---|
| Account, profile (with its dated FTP, weight and heart-rate zone history), workouts, plans | FTP, weight and zones, with their history: consent withdrawn or account deletion. The rest: account deletion, or 24 months without sign-in (after a 30-day email warning; the 30 days start only once it has been sent, so a failed one is tried again daily and reported to the owner, and an account with no email address is reported and never deleted by the job) | `DELETE` via Profile → `account/delete/`; `manage.py purge_inactive_accounts --execute` |
| Strava tokens, zones, imported activities | Disconnect, Strava deauthorization, activity deleted on Strava, or consent withdrawn | `purge_strava_data` (views, webhook, consent endpoint). Strava doesn't sign webhook events, so a deauthorization or delete event is acted on once Strava confirms it with the rider's grant; if Strava can't be asked, the webhook answers 503 so Strava sends it again. |
| Activities (including imported recorder details, lap starts, climbs with their start and end points, and drag tests), heart-rate zones, readiness history and daily check-ins | Consent withdrawal (above) or account deletion | `account/health-consent/` |
| A ride's kept FIT file (GPS route and second-by-second data) | The rider removes it, withdraws consent or deletes their account | `SavedRecording`; database cascade from the ride |
| FIT files waiting in a zip import | Read, consent withdrawn or account deletion | `services/fit_archive.py`; `account/health-consent/` |
| Share links (with the route, if the rider included it) | The rider removes it, the ride is deleted, consent is withdrawn or the account is deleted | `ShareLink`; `account/health-consent/` |
| Coaching messages and team announcements | Either side ends the coaching link (announcements: the coach's account is deleted), or either account is deleted | Database cascade from the coach-athlete link |
| Weekly summaries | Eight weeks, consent withdrawn or account deletion | `send_weekly_summaries --execute`; `account/health-consent/` |
| Browser alert subscriptions (address and secret key encrypted; the public key isn't secret) | The rider turns alerts off, the browser's push service reports it expired, or account deletion | `MessagePushSubscription`; `send_message_push` |
| Figures worked out from rides: zones and ride figures in weekly plans, the power test model, planned vs actual interval results | Consent withdrawal or account deletion; disconnecting Strava leaves them | `services/health_withdrawal.py` (called by `account/health-consent/`), which clears `TrainingWeek.analysis`, `Athlete.tested_power_model` and `Workout.interval_result`; workouts a rider or coach built stay (in the notes of a workout the plan or race pacing wrote, or of a copy marked `from_plan`, every line with a number in it goes, whoever typed it, except the plan's own text by feel and strength exercises; in the steps of any workout the plan wrote, every sentence of an instruction with a number in it goes, except the app's own effort, cadence and gradient wording) |
| Garmin or Wahoo workouts waiting to be removed there (the account's ID and the workout's) | Removed there, or account deletion; disconnecting leaves them, for a reconnect to the same account | `PendingGarminDeletion`, `PendingWahooDeletion` |
| Races and their course files (route), bikes and parts | The rider deletes them, or the account is deleted | Database cascade from the athlete |
| Calendar links and personal access tokens (digest only) | Turned off or replaced; a token expires after 90 days; a coach's calendar link also ends with the coaching | `CalendarFeed`, `PersonalAccessToken` |
| Coach feedback on rides | The coach deletes it, or the ride, the athlete's account or the coach's account is deleted | Author `DELETE`; database cascade from the ride and both accounts |
| A coach's private athlete profile (goals, limiters, injury history, notes) | The coach clears it, either side ends the coaching link, or either account is deleted | Coach `PUT` with empty fields; stored on the coach-athlete link, so removing the link or an account deletes it |
| A coach's follow-up review marks (item key and time) | The coach reopens the item, either side ends the coaching link, or either account is deleted; marks on check-in flags and ride grades also go when the athlete withdraws training data consent | `POST coach/follow-up/` with `reviewed: false`; stored on the coach-athlete link; `account/health-consent/` |
| The rider's performance goal (FTP, W/kg or critical power by a date) | The rider or an active coach removes it, or the account is deleted | `DELETE` on `goal/` or `coach/athletes/<id>/goal/`; database cascade from the athlete |
| The rider's past goals (a removed or replaced goal with its target, date, last value and outcome) | The rider deletes it, or the account is deleted; the last value also goes when consent is withdrawn | `DELETE` on `goal/history/<id>/`; `services/health_withdrawal.py`; database cascade from the athlete |
| A coach's note on the rider's goal or power profile limiter | An active coach clears it, the goal is removed or changed (the goal note), or the rider's account is deleted; a deleted coach account leaves the note without a name | Coach `PUT` with a blank body on `coach/athletes/<id>/notes/<topic>/`; deleted with the goal in `views/goals.py`; database cascade from the athlete |
| Strava rides waiting for analysis (athlete and Strava activity id) | Analysed, five failed tries, deleted on Strava, Strava disconnected or deauthorized, consent withdrawn, or account deletion | `analyse_new_rides`; `purge_strava_data`; database cascade from the athlete |
| Scheduled job runs (start, end, outcome, the command's report and error) | 30 days | Deleted by the scheduler (`run_scheduler`) on every pass |
| Invite requests (email, optional note) from the public site | The owner invites the rider (the request is deleted and an invite replaces it) or dismisses it, or 90 days pass (owner's decision, 31 December 2026) | Admin `POST` / `DELETE` on `admin/invites/` and `admin/invite-requests/<id>/`; `manage.py purge_inactive_accounts --execute` |
| Account invites (email, when invited, emailed and used) | Unused: the owner removes it. Used: account deletion | Admin `DELETE` on `admin/invites/<id>/`; database cascade from the account |
| Sessions | 2 weeks (Django default) | `clearsessions`, run by the purge command |
| Rate-limit counters | 15 minutes to 1 hour | `django_cache` table |
| Database backups | Supabase plan's backup window | Provider-managed |

## Scheduling
The scheduler service (`python manage.py run_scheduler`, the `scheduler` service in `docker-compose.yml`) runs every job below with `--execute` on the schedule in `backend/training/services/scheduler.py` (README, "Scheduled jobs"). Times are UTC:

| Job | When |
|---|---|
| `analyse_new_rides --execute` | Every 5 minutes |
| `send_message_push --execute` | Every minute, once Web Push keys are set |
| `send_workout_reminders --execute` | Hourly |
| `send_weekly_summaries --execute` | Hourly |
| `send_coach_email --execute` | Daily at 13:00 (early morning in the Americas) |
| `send_bike_service_reminders --execute` | Daily at 15:00 |
| `send_goal_notices --execute` | Daily at 15:00 |
| `purge_inactive_accounts --execute` | Daily at 10:00 |

Each run is recorded, and a failed or missed run is emailed to `OWNER_EMAIL` and shown on Background jobs (admin accounts). A slot missed while the scheduler was stopped runs once when it's back; each command catches up as described below. The commands can still be run by hand:

    python manage.py purge_inactive_accounts --execute
    python manage.py send_coach_email --execute

Without `--execute` each only prints counts (dry run). Both need working email settings. `send_coach_email` (run it early morning) emails each coach what needs attention across their athletes, only on days with something to act on. Each run checks the athlete days that ended since the last one (up to 3 back), so a missed run is caught up; a coach gets at most one email per day of theirs, and only at a verified address.

Run hourly:

    python manage.py send_workout_reminders --execute
    python manage.py send_weekly_summaries --execute

It sends riders' opt-in workout reminders (Profile, Notifications): the morning one between 06:00 and 10:59 and the evening one before a long or key session between 19:00 and 21:59, in each rider's time zone. Each is sent at most once per training day, so reruns are safe: the day is saved before the email goes out, so a failed email is reported and not retried; a day stays open while the rider has neither a verified email nor a subscribed browser. Emails go only to verified addresses; browser alerts are queued for `send_message_push`.

`send_weekly_summaries` makes riders' opt-in weekly summaries (Profile) on Sunday between 19:00 and 23:59 in each rider's time zone, for Today and/or by email. Each week's summary is saved before the email goes out, so reruns are safe and a failed email is reported, not retried. Nothing is made during an illness or injury pause or without training data consent, and emails go only to verified addresses. Each email has a signed link that turns the emails off without signing in. Summaries more than eight weeks old are deleted by the same command.

Run daily:

    python manage.py send_bike_service_reminders --execute

The worker checks active parts at 90% of their distance or hours limit. It claims each limit once for opted-in message email and once for subscribed browsers. Emails go to verified addresses. Browser deliveries use `send_message_push` and expire after a day. That worker checks the current limit, wear, and part before delivery. Recording a replacement gives the new part its own reminder history. Deleting a part, bike, or account removes the corresponding claims and queued alerts. Omit `--execute` to count due alerts without sending them.

Run daily:

    python manage.py send_goal_notices --execute

It works out the progress of each goal whose rider has given training data consent and compares it with what the last run saw (`training_goalwatch`). When a goal is reached, falls from on track to behind, or has a month left before its target date (sent only between 30 and 24 days before it), the opted-in rider and each opted-in active coach get one notice for that change, by email to a verified address and/or a browser alert queued for `send_message_push`. Each change is claimed once per recipient and channel before sending, so reruns are safe and a failed email is reported, not retried. A queued browser alert expires after a day and is dropped if the goal changed, the change no longer holds, the rider withdrew consent or their account was deactivated, or the coach's link ended. Notices over three days old, and what was seen of goals whose rider withdrew consent, are deleted by the same command. Omit `--execute` to count due notices without saving or sending anything.

Run every 5 minutes:

    python manage.py analyse_new_rides --execute

It finds the best efforts and climbs of Strava rides the webhook queued, up to 10 a run (`--limit`, at most 30), each costing up to three Strava requests. Runs may overlap: each ride is claimed for 15 minutes, so a killed run's ride is taken again after that. The two never run together, as Strava's limits are shared: a run stops when `backfill_best_efforts` is running, and the backfill refuses to start within 5 minutes of a run taking a ride (try it again later). A rate limit ends the run. A ride Strava doesn't list yet counts as a failure. A failed ride waits 5 minutes, 15 minutes, 1 hour and 4 hours before its next tries and then leaves the queue: an imported ride is found by the backfill or when opened, and one never imported (Strava down for hours) is imported by the rider's next Strava sync, a later webhook event or Sync, and then analysed the same ways.


## Coaching message delivery

Deleting a coaching relationship deletes its private thread and the athlete’s access to team announcements sent through that relationship. Account exports include the coaching conversations currently available to the account.

The daily coach email includes a count of new private messages from each athlete and links to that conversation. Riders who enable the daily coaching message email in Profile, Notifications receive a count of new messages and team announcements from their coaches, with a link to each conversation and to team announcements. Both emails leave out the message text. The same `send_coach_email --execute` command handles both summaries. A private-thread read cursor is deleted with that coaching relationship. Every read cursor is deleted with the account. None are included in the account export.

To enable browser alerts, set `MESSAGE_PUSH_PUBLIC_KEY` to the base64url VAPID public key and `MESSAGE_PUSH_PRIVATE_KEY` to its private key file path or base64 DER value. Set `MESSAGE_PUSH_SUBJECT` to an operator contact URI such as `mailto:admin@example.com`. The scheduler runs `python manage.py send_message_push --execute` every minute once the keys are set. Read-only dry runs omit `--execute`. The worker retries temporary delivery failures and drops expired subscriptions. Coaching alerts show a generic update and open the signed-in Messages page. Workout reminder alerts name the rider's own planned session (name, duration, targets, carbohydrate target), open that day in Calendar, and are dropped if not delivered within six hours or before the day they're about changes (midnight), or if by then the session is done, moved, on a blocked date or during an illness pause, or the rider turned the reminder off.

## Accounts without consent from before
Riders who withdrew consent before withdrawals also deleted FTP, weight, their history, weekly summaries and saved figures still have them. `python manage.py clean_accounts_without_consent` counts those riders, and `--execute` deletes the data. It can't tell them from riders who never gave consent and typed in an FTP or weight, so it isn't scheduled and the owner decides when to run it.

## What a withdrawal deletes from plans: decisions and accepted limits

The owner chose one simple rule over guessing which numbers are whose. In the notes of a workout the app wrote, or of a copy of one, every line with a number goes, unless it's the plan's own text by feel. Both policies say so.

- **Pasted plan text:** a workout someone built counts as a copy once the plan's own text is in it. Which of its numbers are the plan's can't be told.
- **Step names:** a name loses every number except the kinds that can't be someone's figure: lengths (`20 min`, `km 1.2–3.4`), repeats (`3 × 12`), percentages, cadence, effort out of 10, road numbers and single digits. So `FTP (W): 293` and `Tempo 155` both lose theirs. The rest of the name stays. Both policies say so.
- **Library entries from before copies were marked:** one named `Race pacing: …` with watt targets counts as a copy, even if a rider chose that name. One with a new name and none of the plan's text left counts as the rider's own, and its targets stay. Nothing stored links it to a plan, and marking every old entry with watts would delete targets that riders set themselves.
- **Giving consent again after a withdrawal from before figures were deleted:** the FTP, weight and plan figures it left stay under the new consent, and go at the next withdrawal. The policies in force then didn't list them as deleted. Nothing stored tells such a rider from one giving consent for the first time, whose FTP must not be deleted.
- **Riders with no consent now:** `clean_accounts_without_consent` counts them, and deletes with `--execute`. The owner decides when to run it. It cleans each account once.
