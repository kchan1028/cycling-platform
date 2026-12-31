# Activity route labels

On `training_activity`, `route_label` is an optional string of up to 80 characters with an empty-string default. Migration `0057_activity_route_label` leaves existing rides ungrouped. The existing activity-to-athlete relationship scopes route groups to one rider. The owner can set or clear a label on their cycling activities through the comparison route endpoint while training data consent is active.

Repeat comparisons group labels without regard to capitalization. A label belongs to the activity, so deleting the activity also removes its label. The endpoint stores the name the rider enters. GPS belongs to the ride timeline and remains separate from route grouping.

## Activity import context

Migration `0059_activity_import_context` adds the `import_context` JSON field to `training_activity`. Existing rides start with an empty object. FIT imports can store the creator manufacturer and device name, each limited to 80 characters, a FIT product ID, and up to 500 sorted, unique lap starts in elapsed seconds. Reuploading the original file refreshes those values on the existing ride. Wahoo summaries can store a fitness app ID and the provider's manual and edited flags. A Strava summary that replaces a Wahoo summary clears this context. `gps` (true or false) says whether the ride recorded a route: set by a FIT import that has records (any record with a position) and by a Strava sync whose summary carries `start_latlng` or a map polyline; absent means not known. The Activities analysis status reads it (`services/ride_data_status.py`).

Ride details expose the stored context to the ride owner with training-data consent. It follows the activity's deletion and provider retention rules. File URLs, hardware serial numbers, sensor streams and GPS points are excluded. Recording-device information does not classify the ride's average power as measured or estimated.

## Heart-rate zone history

`training_heartratezonesetting` keeps each rider's heart-rate zones with the moment they took effect: `zones` is Strava's `hr_zones` list as saved on the athlete (or null for none), and `effective_at` is when it took effect. `rider_entered` (migration `0099_rider_heart_rate_zones`) marks zones the rider set or removed in Profile, from their threshold heart rate. The row with a null `effective_at` holds the zones in use before dated records began and covers every earlier ride; there is at most one per rider (`one_undated_heart_rate_zones`). Migration `0060_heart_rate_zone_history` seeds that row from each account's current zones.

`Athlete.save` writes the history whenever `training_zones` changes: a rider's first zones replace the empty undated row, and later changes (including clearing them on a Strava disconnect) add a dated row. Ride analysis, the ride chart, interval target bands and the past-ride heart-rate comparison use the zones in force when the ride started. Rows are deleted with the athlete, and when consent is withdrawn. A Strava disconnect or deauthorization deletes only the rows that came from Strava, together with the heart-rate zone records on remaining rides that used those zones. The rider's own rows stay, and the first of them then covers every earlier ride. Where Strava's zones had taken over again from the rider's, a row without zones stays instead, so the removed ones don't come back into force. `training_zones` marks the rider's zones with `"hr_zone_source": "rider"` and `threshold_hr`. Strava's zones, kept current by each import, wait in `strava_hr_zones` until the rider removes the threshold; a disconnect deletes them.

Migration `0100_strava_purged_at` adds `strava_purged_at` to `training_athlete`: when Strava's data was last deleted, by a disconnect, a deauthorization or withdrawn consent (null if never). An import that loaded the rider before that moment is refused, so it can't bring the data back.

## Race courses

`training_racecourse` holds one GPX course per race event. A rider or active coach can upload the course. The `profile` stores distance and smoothed elevation about every 50 m, alongside total distance and climbing. The pacing assumptions are `cda`, `crr` and `bike_kg`, with defaults of 0.32 m², 0.005 and 9 kg. Deleting the race event deletes its course.

Migration `0069_race_pacing_snapshot` adds course positions and a workout snapshot. `training_racecourse.route` stores separate GPX segments as lists of course distance, latitude and longitude. The course endpoint exposes whether those positions are available. When a rider adds or updates a pacing plan on race day or earlier, the calendar workout keeps the planned time, target power and course positions in `race_pacing_snapshot`. A completed match also locks that snapshot against later updates. Earlier courses and workouts may need a new GPX upload and save before their race.

The ride timeline compares recorded GPS and measured power against the snapshot. It returns section statistics and the elapsed time range without returning the saved course coordinates. Coaches need ride access and the rider’s route-sharing permission. The account archive includes course and workout snapshots for the rider.

## Race types

`training_activity.is_race` says whether a ride was a race. Strava sets it on rides imported from there (its race workout type or Competition tag), and every sync sets it again. On any other ride (a FIT upload, even one linked to Strava, or Wahoo) the rider sets it on the ride page (`PUT /api/activities/<id>/race/`), and unmarking a race clears its `race_type`. If Strava later replaces a Wahoo ride, Strava's answer replaces the rider's.

Migration `0092_race_type` adds `race_type` to `training_activity` and `training_event`: one of `road_race`, `criterium`, `time_trial`, `gravel`, `mountain_bike`, `track` or `other`, or blank when not set (`RACE_TYPES` in `models/__init__.py`). Existing rows stay blank. On a ride it is set only by the rider (`PUT /api/activities/<id>/race-type/`), only on a ride marked as a race, and a Strava sync never changes it. On an event it is set in the event form and cleared when the event stops being a race. Suggestions (`services/race_types.py`) are worked out when the ride page is read and never saved on their own. Both columns go with the account export (the whole activity and event rows) and are deleted with their row. Public share links don't include it.

## Saved workouts

Migration `0062_saved_workout` adds `training_savedworkout`. Each row belongs to one athlete and stores the name (160 characters), workout type (80 characters), duration in whole minutes (default 60), target intensity (default 0.65), notes, and optional structured steps. Saving a calendar workout copies those fields into the library. A later edit or deletion on the calendar leaves the saved workout available for reuse.

Migration `0101_workout_from_plan` adds `from_plan` (default false) to `training_workout` and `training_savedworkout`: the workout was copied from a planned session or race pacing plan the app wrote, so its targets and notes may hold the rider's own numbers. It's set when a workout is saved to the library, added from it, copied as part of a date range or added from Today's recommendation with the reasons as its notes, and can't be changed by a later edit. Withdrawing training data consent removes those numbers (`services/health_withdrawal.py`). Both keep the mark, so that figures typed in later go at the next withdrawal; a workout also gets `figures_removed` (default false, same migration), so `clean_accounts_without_consent` leaves alone what was typed, published or sent since. A withdrawal deletes every line with a number from the notes of a planned session, a race pacing workout or a copy marked `from_plan`, whoever typed it and whenever; only the plan's own text by feel and strength exercises stay. The migration marks earlier copies that have no plan details of their own by the app's own sentences in their notes or steps, in the version a coach published or Wahoo was sent, or by a race pacing plan's name with the empty plan a copy was left with. The server also sets it on anything sent with the app's own figures in it, so a workout a rider built counts as a copy once the plan's text is pasted into it (by choice: the policies say so). Once a withdrawal has deleted figures, a heart-rate summary beside a step with the same target may come from an old form: without a `consent_stamp`, anything new with one is refused (409) (unless a library entry of the rider's own has the same range beside the same target) with a request to leave the range out of the notes. The calendar's form also sends `page_stamp`, the stamp in force when it was opened: if it still is, what's in the form was written since, so both are accepted, and the plan's own text marks the workout as a copy. An old one is refused (409). An edit may add one, since its `content_version` shows that the form was opened after the withdrawal. The stamp is the time consent was given, `withdrawn-N` after the Nth withdrawal, or null for a rider who never did either. A copy of anything the app wrote is marked, whatever it holds. While consent is off, a new workout or library entry with them, or an edit that puts them back, is refused. Anything sent with a `consent_stamp` must match the current one, whatever its text says. A copy marked `from_plan` must send back the `consent_stamp` it was offered with, so one from before a withdrawal is refused (409) even once consent is given again. Once a rider has withdrawn, an edit of the notes or steps of any of their workouts must send back the `content_version` it was opened with, also once consent is given again, or it's refused (409). The version also changes when consent is withdrawn or given, so a form opened before is refused even if the workout itself stayed the same. A version that's sent must always match. A library entry named `Race pacing: …` with watt targets is marked too. Any other earlier copy whose wording was fully rewritten can't be recognised and isn't marked; the policies say so. A summary such as `2 × 20 min @ 147–163 bpm`, even beside a step with the same target, may be the rider's own, so it's never marked; it's only refused while consent is off.

The same migration adds `figure_deletions` (default 0) to `training_athlete`: how many times a withdrawal has deleted the rider's FTP, weight and plan figures. From the first on a new or cleared FTP, weight or threshold heart rate (`athletes/<id>/`, `training-week/ftp/`, `training-week/generate/`) must send back the current `consent_stamp`, given to the rider with the profile and the training week, or it's refused (409), so a page opened before the withdrawal can't restore them.

Only the athlete can list or save their workouts. A file import creates one row in the uploader’s library per readable file and stores the parsed steps. When the steps provide a duration or FTP intensity, the import uses that summary. Otherwise it uses the library defaults for the missing fields. The account export includes the library, and deleting the athlete deletes their saved workouts.

## Calendar imports

A calendar CSV adds planned workouts to `training_workout` under the uploader’s athlete account. The import keeps each workout’s scheduled date, name, type, duration, and notes. It uses 0.65 when the CSV supplies no target intensity. An identical workout on the uploader’s calendar is skipped. The CSV itself is discarded after the request.

## Recorded ride intervals

Migration `0063_recorded_interval` adds `training_recordedinterval`. Each row belongs to one activity and stores a name of up to 100 characters, whole-second elapsed start and end, the recording source, and average power, heart rate, and cadence with usable recorded seconds for each. The end must be later than the start. FIT entries keep the file’s SHA-256 digest so a boundary edit uses the same recording. Raw samples are read from Strava or the original FIT file when calculating a summary.

Only the rider can view or change the saved intervals. The account export includes them. Deleting an activity or withdrawing training data consent removes its intervals. Disconnecting Strava also removes Strava-derived intervals on FIT activities that remain in the account.

## Weekly plan baselines

`training_trainingweek.analysis.block_review_baseline` stores the first plan saved for a current or future week. It holds the save time, season block and goal race dates when available, and each planned cycling session’s ID, name, date, duration, target load, and key-session flag. The baseline includes published calendar sessions used by the planner. When a rebuild replaces a workout with an identical prescription, `session_links` maps the original ID to the replacement for later review.

Older weeks without a baseline retain their recorded rides. Reviews show the missing plan in those weeks. Only the rider and an active coach can read reviews with training data consent. The baseline follows the training week’s account export and deletion rules.

## Ride sensor corrections

Migration `0064_sensor_corrections` adds `training_activity.sensor_corrections` and `training_recordedinterval.sensor_revision`. The activity field is a JSON object keyed by a Strava activity ID or a FIT fingerprint. Each entry records sensor exclusions, the current revision, and the revision last analysed. Ranged exclusions have a start and an end in elapsed seconds. A missing end means the whole sensor recording is excluded. A reading held across the start of a range is excluded with that range. The interval field records which revision its saved sensor values used.

Only a consenting rider can add or restore exclusions on their rides. The original recording and imported ride totals stay intact. Loading the matching recording refreshes saved interval values and the best efforts and zone records for the ride’s primary recording. Corrected Strava rides waiting on a refresh remain in the effort-analysis queue. Exclusions are included in account export and deleted with the ride. Disconnecting Strava removes Strava exclusions from linked FIT rides.

## Coach follow-up

Migration `0089_coach_follow_up_review` adds `training_followupreview`: one coach's "reviewed" mark on an item in their follow-up queue (`services/coach_follow_up.py`). It stores the `CoachAthlete` link, an item key (`check_in:<kind>:<date>`, `missed:<workout id>` or `below_target:<workout id>`) and when it was marked, unique per link and key. The items themselves are worked out on each request and never stored. Reopening deletes the row; it is deleted with the link or either account, and check-in and ride marks are deleted when the athlete withdraws training data consent.

## Coaching messages

Migration `0065_coach_messaging` adds the following tables. Migration `0066_merge_coach_messaging_and_personal_access` joins the messaging and personal access token migrations.

| Table | What it stores |
| --- | --- |
| `training_coachnote` | One message in a `CoachAthlete` relationship. A client ID is unique for each sender in a thread, so retries cannot send it twice. |
| `training_teamannouncement` | A coach’s announcement. A client ID is unique per coach. |
| `training_teamannouncement_recipients` | The accepted relationships that were on the roster when the announcement was posted. New athletes do not receive earlier announcements. |
| `training_messagepushsubscription` | A browser’s encrypted delivery URL and authentication secret, public encryption key, and unique endpoint fingerprint. Saved under the account that enabled it. |
| `training_messagepushdelivery` | Pending browser alerts for a subscription. `kind` is `message` (a coaching update, `link` set to the relationship) or `workout_today` / `workout_tomorrow` (a workout reminder, `workout` set). Coaching alerts are retried for up to one day; reminders for up to six hours and never past the local midnight that makes them untrue, and each is rechecked against the rider's settings and the workout before it's sent. Successful and expired alerts are removed from the queue, and deleting the relationship or the workout deletes its alerts. |

A rider and their active coach can read their conversation. Removing the coaching relationship deletes its conversation and removes the athlete’s access to team announcements from that relationship. Deleting an account removes its messages, subscriptions, and pending alerts. Account export includes the messages and announcements the user can read. Push delivery credentials are excluded from export.

Migration `0072_message_read` adds `training_messageread`. Each row is one person’s read cursor. `viewer` is the account. `link` is the coaching relationship for a private thread, or null for that person’s team-announcement cursor. `last_read_id` is the newest message or announcement id marked read. A person has one cursor per thread (`one_thread_read_per_viewer`) and one announcement cursor (`one_announcement_read_per_viewer`). Fetching a page does not move a cursor. The client acknowledges the newest ID when its message or announcement enters the viewport. The server moves the cursor to that id only when it is a message or announcement that person can see, and the cursor never moves backward. Unread counts are messages or announcements from the other person with a higher id. The inbox’s relationship rules decide which counts a person can see and which cursors they can advance. Deleting the relationship deletes its thread cursors. Deleting the account deletes that person’s cursors. The account export does not include them.

The athlete’s `message_daily_email` field defaults to off. `message_push` (default on) lets coaching updates go to the rider's subscribed browsers; while it is off none are queued and queued ones are dropped. `message_email_checked_at` records the last daily check. Coach messages from athletes appear in the existing coach digest. Both emails omit message text and go only to verified addresses.

Migration `0078_workout_reminders` adds the rider's workout reminder settings to `training_athlete`: `workout_reminder_morning` and `workout_reminder_evening` (off until the rider turns them on in Profile), the channels `workout_reminder_email` (default on) and `workout_reminder_push` (default off; alerts go to the browsers subscribed in `training_messagepushsubscription`), and `workout_reminder_sent_on` / `workout_eve_reminder_sent_on`, the training day each reminder was last sent for, so a rerun the same day sends nothing twice. It also makes `training_messagepushdelivery.link` nullable and adds its `workout` and `kind` columns.

Migration `0080_weekly_summary` adds the weekly summary settings to `training_athlete`, `weekly_summary_today` and `weekly_summary_email` (both off until the rider turns them on in Profile), and adds `training_weeklysummary`, one row per rider and week (unique on athlete and `week_start`, the Monday the week began in the rider's time zone). `content` holds the week's figures as they stood when it was made: planned and ridden minutes, planned and done training load, fitness at the start and end of the week, the key sessions with their status and ride, new power bests (none while an earlier Strava ride is unanalysed, with `unanalysed_rides` saying how many), the goal's status and next week's key sessions. `emailed` is set once the email was handed to the mail backend; it stays false for a Today-only summary or a failed email. Today shows the summary only while the rider has training data consent. The row is saved before the email goes out, so a week is never summarised twice. `send_weekly_summaries` deletes rows more than eight weeks old, and withdrawing training data consent or deleting the account deletes them.

Migration `0085_notification_settings` adds `message_push` (above), `all_emails_off` (default off), `bike_service_email` (default off) and `bike_service_push` (default on) to `training_athlete`. Bike service reminders used the coaching message email setting before this, so riders with `message_daily_email` on start with `bike_service_email` on. While `all_emails_off` is on, no workout reminder, weekly summary, coaching message or coach daily email is sent, and each email's own field is left as it was, so turning it off again restores them. Browser alerts, the weekly summary on Today and account emails (email confirmation, password reset and deletion notices) are not affected. Every notification setting is read and changed through `/api/notifications/` (Profile, Notifications).

Migration `0086_goal_progress_notices` adds four switches to `training_athlete`, all off until turned on in Profile, Notifications: `goal_notice_email` and `goal_notice_push` for the rider's own goal, and `coach_goal_email` and `coach_goal_push`, which a coach sets for their athletes' goals. `training_messagepushdelivery` accepts kind `goal` and has a nullable `goal_notice` foreign key. The goal tables it adds are described under Performance goals.

Migration `0088_athlete_setup_done` adds `setup_done` to `training_athlete`: a list of the Guides setup steps the rider has finished that stay ticked once done (`goal`, `notifications`, `power_profile`). `GET /api/guides/setup/` adds `goal` while the rider has a goal (set by them or a coach) and `power_profile` while the latest 90 days can be judged; `notifications` is added when the rider changes a notification switch or keeps them with `POST /api/notifications/`. Steps are never removed, so removing the goal later leaves its step ticked. It is read-only on the athlete, goes with the account export with the athlete row, and is deleted with the athlete.

## Personal access tokens

`training_personalaccesstoken` stores at most one token per athlete. It holds the keyed digest and expiry. Profile shows the plaintext token once, when the rider creates or replaces it. The digest is tied to the account password, and replacing the token invalidates its previous value. Revoking it or deleting the account removes the row.

Only a session-authenticated rider with a birth year that establishes they are at least 18 can create a token. The same age check applies on every request that uses it. A token can only read the owner’s archive through `GET /api/account/personal-data/` with a bearer authorization header. The archive uses the same data as the signed-in download and excludes credentials and unpublished coach drafts.

## Date-specific availability

`training_athlete.plan_preferences` keeps the rider's date exceptions under `date_exceptions`. No migration is needed. Each entry has an `id` (12 hex characters), ISO `start` and `end` dates (one exception covers at most 120 days), `hours` (null for no riding, or 0.5 to 12 for the most the rider has each day), and a `note` of up to 120 characters. A rider keeps at most 50, and one that ended more than 90 days ago is dropped when the list is next saved. Only the rider adds or removes them. Their active coach can read them. Week generation, session swaps and make-up suggestions use them ahead of the standing weekday settings. Each generated week stores only the dates and hours it was planned around in `analysis.availability` (no ids or notes), so a later change can be flagged, and stores its preferences without the list. A removed exception's note is therefore not kept anywhere. The account export includes them with the athlete row, and deleting the athlete deletes them.

`training_athlete.plan_preferences.train_limiter` is the rider's switch for leaning the week's midweek hard session toward their power-profile limiter: `false` turns it off, and a missing key means on. The rider or their active coach sets it with the power profile (`PATCH` on its endpoint). No migration is needed. A generated session chosen this way keeps the reason in `training_workout.plan.limiter` (a sentence naming the limiter and its relative value); the key is absent on other sessions and is dropped when an edit changes the session's type.

## Duplicate ride records

Migration `0067_activity_duplicates` adds two fields to `training_activity`:

- `duplicate_of` is a nullable link to another activity of the same athlete. Set when the rider confirms this record is the same ride as that one, which then represents it.
- `distinct_from` is a symmetric many-to-many link between activities the rider marked as different rides.

Existing rides start with neither.

A record with `duplicate_of` set keeps all its data, including its workout match, notes, feedback and saved intervals. The activity list, training load, totals, best efforts, coaching state and new workout matching leave it out, so the ride counts once. Opening it by id still works. Clearing the field undoes the decision. Deleting the kept record clears the field too (`SET_NULL`), so the remaining record counts again. A record that other records already count as can't itself be confirmed as a duplicate, so each link is one decision by the rider and undoing it restores exactly what was there before. Only the rider decides, and only between their own overlapping records of the same sport. Both fields are removed with the activities when the athlete is deleted.

## Saved FIT recordings

Migration `0068_saved_recording` adds `training_savedrecording`, with at most one row per activity (a one-to-one link, deleted with the ride). Each row stores:

- the original FIT file's name;
- its SHA-256, which is also the key its sensor corrections and saved intervals use;
- the uploaded size, and the size after gzip compression;
- the compressed bytes.

The rider keeps a file only when they ask, either when importing it or by attaching it to an existing ride. An attached file must be that ride's own import (same SHA-256), or a recording that starts within two minutes of the ride or overlaps half of it.

Each rider can store up to 100 MB of compressed files. Ride analysis reads the kept copy when no file is sent. Only the rider can download or remove it. While it is kept, the rider's active coaches can open the ride's timeline worked out from it (`views/coach_rides.py`): they learn only that a file exists, not its name, and get the GPS route only with route sharing on. The choice to keep a file says so. Coaches gained this on 31 December 2026, before the backend was deployed and when the only database (local) held no kept files, so no file was kept under the earlier wording and none needs separate permission. Keeping a file needs training data consent. Withdrawing consent or deleting the account deletes the rides, and with them their files. The account export lists each file's details but not its contents, which the rider downloads from the ride.

## Bikes and component wear

Migration `0070_bikes` makes three changes:

- It adds `training_bike`, a rider's bike, with fields:
  - `name`;
  - `strava_gear_id`, the Strava gear the bike is linked to, or blank;
  - `is_default`, at most one per rider;
  - `retired`.
  A Strava gear id can be linked to only one bike per rider.
- It adds `training_bikepart`, a part on a bike, with fields:
  - `kind`: chain, cassette, chainring, front tyre, rear tyre, brake pads, or other;
  - `name`;
  - `installed_on`, and `removed_on` once replaced;
  - optional `limit_km` and `limit_hours`.
- It adds two fields to `training_activity`:
  - `strava_gear_id`, set by the Strava sync;
  - `bike`, the bike the rider chose (`SET_NULL`).

A ride counts for the bike the rider chose, else the bike linked to its Strava gear, else the default bike. Rides confirmed as duplicates count once. A part counts the rides on its bike from the day it was fitted to the day it was replaced (or today), using the rider's time zone. It is marked near at 90% of either limit, and over at 100%. Recording a replacement closes the part and starts a new one of the same kind and limits, and the old part's history stays.

Each rider can keep up to 20 bikes, and each bike up to 40 parts. Disconnecting Strava clears the gear links on bikes and remaining rides, but keeps the bikes. The account export includes bikes and parts. Deleting the athlete deletes them.

Migration `0084_bike_service_reminders` adds `training_bikeservicenotice`. Each row belongs to a fitted part and records one threshold by `metric` (`km` or `hours`) and the exact configured `limit` as a float. The unique key is `(part, metric, limit)`. The worker sets the `email_claimed` and `push_queued` booleans separately so either channel can be enabled later without repeating the other. `training_messagepushdelivery` accepts kind `bike_service` and has a nullable `bike_service_notice` foreign key. The reminder history stays with the part so recording a replacement starts a separate count. Deleting a part, bike or account cascades to the notices and queued deliveries.

## Saved interval results

Migration `0071_workout_interval_result` adds `training_workout.interval_result`, a nullable JSON object holding the time in target from the latest interval analysis of the workout's completed ride:

- `ride_id`;
- `metric`: power, or heart rate when the plan has no power targets;
- `within_seconds` and `targeted_seconds`;
- `intervals`: the number of intervals counted;
- `source`: Strava or FIT;
- `start_seconds`: the workout start the rider saw;
- `start_source`: how that start was set (`manual` from the ride page, `found` from the power, `not_found` or `ride_start`); a later analysis of the same ride keeps a `manual` start;
- `fingerprint`: a hash of the workout steps, the recording and its sensor exclusions, and the ride-day FTP and heart-rate zones; a result whose fingerprint no longer matches is ignored until the ride is analysed again (the analysis queue, `backfill_best_efforts` or its ride page);
- `started_at`: when the analysis began; a result never replaces one that began later.

A result with no time against a target (no recording, or nothing to compare) keeps `ride_id`, `source`, `start_seconds`, `start_source`, `fingerprint` and `started_at` only, so the backfill doesn't read the ride again until its inputs change. Results are worked out when a ride is analysed, not only when its ride page is opened (`interval_results.refresh`); no migration was needed.

The ride page writes it whenever it builds the timeline from the ride's own recording, meaning its Strava streams or the exact file it was imported from. The write applies only while that ride is still the workout's completed ride. Compliance uses it only while `ride_id` matches the completed ride, so a rematch ignores an old result. The field is read-only through the API. It goes with the workout and is included in the account export with the workout row.

## Calendar feeds

Migration `0073_calendar_feed` adds `training_calendarfeed`. Each row is a private calendar subscription to one athlete's planned workouts, held either by the athlete or by one of their coaches. A viewer has at most one row per athlete. The row stores:

- the viewer and the athlete;
- for a coach's feed, the coaching relationship (`link`), so ending the coaching deletes the feed;
- a keyed digest of the link's token, which is unique;
- when the link was made.

The token is shown once, when the link is made or replaced. Replacing or turning off the link deletes the row, and the old link stops working. A coach's link works only while the coaching relationship is active.

The public feed (`/api/calendar/<token>.ics`) needs no sign-in. It covers 30 days back to 120 days ahead and lists each workout that isn't a draft, with its name, date, duration, type, targets in words, carbohydrate target and a link to Calendar. It includes no ride, health or note data. Rows are deleted with either athlete.

## Critical power tests

Migration `0074_power_model_test` adds two nullable JSON fields to `training_athlete`:

- `tested_power_model` holds the accepted test's `cp_watts`, `w_prime_joules`, `ride_id`, `workout_id` and `tested_on`;
- `power_model_proposal` holds a test result waiting for the coach: the same fields, plus `id`, `sent_at` and the coaching `link_ids` it was sent through.

A scheduled test is an ordinary calendar workout marked `plan = {"cp_test": 1}`. Its result is fitted again on each request from the matched ride's best 3-minute and 12-minute power, and never stored. The accepted test is used for W′ balance and race pacing when it was taken within the 90 days before the date in question. Otherwise the fit from that window's efforts is used. The fields go with the athlete. The profile API neither shows nor writes them.

## Climbs and climb efforts

Migration `0075_climbs` adds `training_climb`, `training_climbeffort`, and `climbs_checked` and `climbs_denied` on `training_activity`.

- `training_climb` is one climb a rider has ridden: the athlete, start and end latitude and longitude (rounded to 5 decimal places), distance in metres, elevation gain in metres and average grade in percent, all taken from its earliest surviving effort. An effort on a later ride belongs to the same climb when its start and end are each within 100 m and its distance within 10%.
- `training_climbeffort` is one ride's effort on a climb: the climb, the ride (`activity`), start and end in elapsed seconds on the ride's timeline, where that ride's stretch started and ended (latitude and longitude, rounded to 5 decimal places), its distance and gain, time in seconds, average power (only from measured power covering most of the climb), W/kg (from the rider's confirmed weight on the ride's day), average heart rate (`avg_hr`, only from heart rate covering most of the climb; `heart_rate_read` is false on efforts saved before heart rate was read; both from migration `0091_climb_effort_heart_rate`), and VAM in metres an hour. A ride can have more than one effort on the same climb; each `(climb, activity, start_seconds)` is unique.
- `climbs_checked` marks a ride whose distance, elevation and position were scanned, with or without climbs found. Indoor rides and other sports are marked with no efforts. A power correction on the ride clears the efforts' power and W/kg and clears `climbs_checked`, so the ride is scanned again. Rides are scanned when uploaded as a FIT file, when the rider first opens them, within minutes of arriving from Strava (`analyse_new_rides`), and by the `backfill_best_efforts` command.
- Migration `0091_climb_effort_heart_rate` clears `climbs_checked` on rides with climb efforts that can be read again (from Strava or a kept FIT file), so they are scanned again and their efforts gain heart rate in place. Until then Benchmarks says their heart rate is not read yet.
- `climbs_denied` marks a Strava ride whose streams Strava refused for the scan; it is skipped until the rider reconnects Strava, which clears it.

Efforts are saved under the athlete row lock, only while training data consent is unchanged since the samples were read, and scanning a ride again replaces its efforts. Efforts are deleted with their ride, and a climb then takes its geometry from its earliest remaining effort, or is deleted when none is left (a `post_delete` receiver in `models/climbs.py`). So a deleted ride leaves none of its positions behind, and withdrawing consent, removing Strava rides or deleting the account removes the climbs too. A steep climb after a long gentle drag is kept: a rise too gentle overall is shortened from its gentler end until it qualifies. Listings leave out rides confirmed as duplicates and indoor rides. The account export includes both tables.

## Strava rides waiting for analysis

Migration `0081_strava_ride_queue` adds `training_queuedstravaride`, a Strava ride the webhook reported that waits for `analyse_new_rides` to find its best efforts and climbs. Each row has:

- the athlete, and `strava_id`, Strava's activity id (the ride may not be imported yet); each `(athlete, strava_id)` is unique;
- `attempts`, the failed tries so far;
- `next_attempt_at`, when a run may take it: after a failure's wait, or once a run's 15-minute claim lapses (indexed);
- `created_at`.

A rider has at most 50 rows, as Strava doesn't sign webhook events. A row is deleted once its ride is analysed, after the fifth failure (the backfill then finds the ride; a ride Strava doesn't list counts as a failure), when Strava confirms the ride deleted, and with the rider's Strava data (`purge_strava_data`: disconnect, deauthorization or consent withdrawal) or account. The account export leaves it out: it holds only an id from Strava.

## Performance goals

Migration `0079_performance_goal` adds `training_performancegoal`, the rider's one measurable goal (one row per athlete at most). The row stores:

- the athlete (unique);
- `metric`: `ftp`, `wkg` or `cp`, or a power profile measure (below);
- `target`: watts, or W/kg for `wkg` and the `w` measures;
- `target_date`;
- `set_by`: the rider or the coach who saved it last (set to null if that account is deleted);
- `created_at` and `updated_at`.

The rider and each coach with an active link can read, save and remove it. A save or removal carries a revision worked out from the row, and the athlete row is locked while it's checked, so a change made from an older copy is refused. Progress is worked out on each request from the dated FTP and weight history and the saved best efforts, and never stored. It's shown only with training data consent. The row is deleted with the athlete, and the account export includes it.

Migration `0082_power_profile_goals` widens `training_performancegoal.metric` to 5 characters and adds the power profile measures: `p5`, `p60`, `p300` and `p1200` (best power in watts over that many seconds) and `w5`, `w60`, `w300` and `w1200` (the same in W/kg). Their `target` is in watts or W/kg to match; progress is still worked out on each request from the rides' best efforts, never stored.

Migration `0086_goal_progress_notices` adds two tables for goal progress notices (`services/goal_notices.py`):

- `training_goalwatch`, one row per goal (unique, deleted with it): what the daily `send_goal_notices` run last saw, as the goal's `revision` then, its `status` (`reached`, `on_track`, `behind`, `missed` or `too_little_data`) and `month_left` (the month before the target date has been seen for that revision). A run compares the goal with it to find what changed, so each change is noticed once. A goal saved since starts again. Rows for riders without training data consent are deleted, so consent given again starts afresh.
- `training_goalnotice`, one row per change and recipient (the rider or an active coach who opted in): the goal, the `recipient`, the goal's `revision` when it was seen, `event` (`reached`, `behind` or `month_left`), `created_at`, and the `email_claimed` and `push_queued` claims, each set once. Browser alerts in `training_messagepushdelivery` point to it. A row is only needed while its alert may still be queued, so the same command deletes rows over three days old. Deleting the goal, or the rider's or recipient's account, deletes its rows and their queued alerts.

Migration `0087_coach_explanations` adds `training_coachexplanation`, a coach's short note to the athlete on their goal or power profile limiter (`views/coach_explanations.py`, read through `services/coach_explanations.py`). One row per athlete and `topic` (`goal` or `limiter`, unique together), with:

- the athlete;
- `body`, up to 500 characters (a blank save deletes the row);
- `written_by`: the coach who saved it last (set to null if that account is deleted, shown as "A former coach");
- `updated_at`, which a save must match, so one made from an older copy is refused.

Only a coach with an active link writes it; the `limiter` note also needs the rider's training data consent. The rider and their active coaches read it. Removing the goal, or saving it with a different measure, target or date, deletes the `goal` row in the same transaction, under the athlete row lock; a goal note save carries the goal's revision and is refused if the goal changed since. Rows are deleted with the athlete, and the account export includes them (`coach_notes_on_goal_and_limiter`, with the coach's name).

Migration `0090_past_goals` adds `training_pastgoal`, the rider's past goals. `goal/` writes a row in the same transaction when the rider or an active coach removes the goal, or saves one with a different `metric`, `target` or `target_date` (a save with the same values, or a refused stale change, writes none). Each row stores:

- the athlete (deleted with them);
- `metric`, `target` and `target_date` as the goal had them;
- `set_by` and `set_at`: who saved the goal last and when (`set_by` null once that account is deleted);
- `closed_by` and `closed_at`: who removed or replaced it and when (null once that account is deleted); `closed_on`, that moment's date in the rider's time zone then, which the outcome was judged on;
- `closing`: `replaced` or `removed`;
- `outcome`: the goal's status at that moment, `reached`, `missed`, `on_track` or `behind` (both closed before the target date) or `too_little_data` (also used without training data consent, when nothing is judged);
- `closed_early`: not reached and closed on or before the target date, in the rider's time zone;
- `last_value`: the rider's value on the day it closed, null when unknown or without consent, and cleared when the rider withdraws it.

The rider lists their rows (`goal/history/`) and deletes one (`goal/history/<id>/`). An active coach lists them (`coach/athletes/<id>/goal/history/`) only while the rider has given training data consent, and can't delete them. Nothing else reads the table: Today, the weekly summary, the team table and goal notices use only `training_performancegoal`. The account export includes the rows, and they go with the account.

## Shared links

Migration `0076_share_links` adds `training_sharelink`, a public link to one ride or one monthly recap. Each row has:

- the athlete;
- a unique random `slug` (16 bytes, URL-safe);
- `kind`: ride or recap;
- the `activity` for a ride (deleted with it), or `month` (its first day) for a recap;
- `route`, set only when the rider included the route, read once from the ride's kept FIT file;
- `created_at`.

The public read (`/api/shared/<slug>/`, no sign-in) shows only FIT and Wahoo data. Strava's API terms don't allow showing Strava data to other people, so Strava rides can't be shared and recaps leave them out. It never shows notes, health check-ins, coach messages or other rides. Revoking a link deletes the row. Withdrawing training data consent deletes all of the athlete's links, and so does deleting the athlete.

## Ride history imports

Migration `0077_fit_archive_imports` adds two tables for a rider's zip of FIT files.

`training_fitarchiveimport` is one uploaded zip, with:

- the athlete;
- the zip's file name;
- `keep_files`, whether each imported file is kept with its ride (as a saved FIT recording);
- `status`: running, done or stopped, and why it stopped;
- `ignored_entries`, how many entries in the zip weren't `.fit` files;
- `working_until`, a short lease held by the request importing a batch, so two tabs can't import the same files at once;
- when it was created and finished.

`training_fitarchivefile` is one `.fit` entry of that zip, with:

- its name, without the zip's folders (never used as a path);
- `status`: waiting, imported, imported but overlapping a ride already on file (so the duplicate review lists it), or skipped;
- the reason it was skipped, or why the file wasn't kept;
- a link to the ride it became, cleared if the ride is deleted;
- `data`, the file's gzip-compressed bytes while it waits. They are cleared once the file has been handled.

A rider has at most one running import. Starting another deletes the previous report, and so does dismissing it. The zip itself isn't stored. Withdrawing training data consent deletes the rider's imports, waiting files included, and so does deleting the athlete. The account export lists each import and its files' outcomes, without file contents.

## Scheduled job runs

Migration `0093_job_runs` adds `training_jobrun`, one run of a scheduled background job (`services/scheduler.py`), or a run it missed. Each row has:

- `job`, the job's key in `scheduler.JOBS` (such as `send_coach_email`);
- `slot`, the scheduled time the run is for; `started_at` and `finished_at`; a missed run's start is its slot and its end is when the scheduler noticed;
- `heartbeat_at`, set every minute while the job runs;
- `outcome`: `running`, `succeeded`, `failed` or `missed`. Partial unique constraints allow one `running` row per job, one run per `(job, slot)` and one missed row per `(job, slot)`, so two scheduler processes never run the same job at once or the same slot twice. A `running` row with no heartbeat for 5 minutes was cut off (the process was killed) and is closed as failed;
- `output`, the command's own report (its counts), and `error`, why it failed or was missed, each trimmed to the last 4,000 characters. A failed email's error can include the address it was sent to;
- `alerted`, whether the owner was emailed about it, and `alert_due`, set on the first failed or missed run of an incident (until the job next succeeds) and cleared once the email goes; an email that fails, or waits for `OWNER_EMAIL` to be set, stays due and is tried on every pass.

Indexed on `(job, -started_at)` and `started_at`. The scheduler deletes finished rows over 30 days old on every pass. Rows hold no rider data beyond what a command prints (rider, coach or goal ids, and an address in a mail error), aren't in any account export, and only admin accounts see them (`GET /api/admin/jobs/`).

## Analysis rule confirmations

Migration `0094_rule_confirmations` adds `training_ruleconfirmation`, the owner's confirmation of one analysis rule (`docs/analysis-rules.md`). Each row has:

- `rule`, a key of `analysis_rules.RULE_VALUES` (such as `ramp_band`), unique, so a rule has at most one confirmation;
- `fingerprint`, the SHA-256 of the rule's values when it was confirmed (`analysis_rules.fingerprint`);
- `confirmed_by`, the admin account that confirmed it (set to null if that account is deleted), and `confirmed_at`.

A rule counts as confirmed only while `fingerprint` matches its current values, so a value changed in code clears the confirmation without touching the row; confirming again replaces the row with a new one. Withdrawing a confirmation deletes it; the request names the row id the page showed, and is refused if the rule was confirmed again since. A confirmation of values since changed can be withdrawn too, so putting the old values back doesn't revive it. Rows hold no rider data, aren't in any account export, and only admin accounts see or change them (`/api/admin/rules/`).

## Account invites and invite requests

Migration `0095_account_invites` adds two tables for invite-only sign-up (`services/invites.py`, gated by the `ACCOUNTS_INVITE_ONLY` setting).

`training_accountinvite` is the owner's invite list, one row per email:

- `email`, unique, stored trimmed and lower-cased (`auth.normalize_email`), so a match is case-insensitive;
- `created_at` and `invited_by` (the admin's user; set to null if that account is deleted);
- `emailed_at`, when the owner last emailed the sign-up link, or null if never. The link carries a signed token (invite id and email, 30 days; not stored) that sign-up needs while the gate is on, and names the invite, so a link for a removed invite can't use a newer one;
- `asked_again_at`, set when a request arrives for this email while the invite is unused (a lost or expired link), so the owner knows to email a fresh one; cleared when the link is emailed;
- `used_at` and `user`, set together in the sign-up transaction. `user` is one-to-one and cascades, so deleting the account deletes its invite, and the rider would need a new invite to sign up again. An unused invite stays until the owner removes it; a used one can't be removed on its own.

`training_inviterequest` holds a rider's request from the public site: a unique normalised `email`, an optional `note` of up to 500 characters, and `created_at`. No account is linked or created. The row is deleted when the owner invites that email (the invite replaces it) or dismisses the request, or 90 days after `created_at` (`purge_inactive_accounts`; asking again doesn't restart the time). A request is not stored for an email that already has an account or an invite (an unused invite gets `asked_again_at` instead), and signing up with the email deletes its request.

Only admin accounts see either table (`/api/admin/invites/`). Neither is in an account export: the invite holds only the account's own email and dates, and requests aren't tied to an account.

## Aerobic decoupling on saved ride efforts

No new table or migration. `Activity.best_efforts` (JSON) gains the key `aerobic_decoupling`: the ride's decoupling as the ride page shows it (`percent`, `start_seconds`, `duration_seconds`, `first_hr`, `second_hr`), or null when it was worked out and the ride has no steady hour. A missing key means it was never worked out. It is saved with the best efforts whenever a ride with power and heart rate is analysed (FIT upload, the Strava queue, the ride page's analysis, a sensor correction), when the ride page is opened from the ride's own recording, and by `backfill_best_efforts` for analysed Strava rides from the last year. That refresh never replaces a saved value; when the recording can't give one (Strava no longer has the ride, or it has no power) it sets `decoupling_unavailable` instead, so the ride isn't fetched again and the chart says the recording isn't available rather than "no steady hour". The aerobic progress chart reads only this value, never streams. It goes with the account export and is deleted with the ride, like the rest of `best_efforts`.

## Repeatability on saved ride efforts

No new table or migration. `Activity.best_efforts` (JSON) gains the key `repeatability`: `cp_watts` and `w_prime_kj` (the critical power and W′ in force on the ride's date: the accepted test, else the fit from the 90 days before; null without one), `hard_efforts` (a count, null without critical power), `effort_watts` (average power of the first five hard efforts), `fade_pct` (the fall from the first to the fifth, null with fewer than five), `threshold_basis` (`ftp` or `cp`), `threshold_watts` (whole watts, rounded up) and `tte_seconds` (the longest stretch at or above that power, null with neither FTP nor critical power). A missing key means it was never worked out. It is saved with the best efforts whenever a ride with power is analysed (FIT upload, the Strava queue, the ride page's analysis, a sensor correction), when the ride page is opened from the ride's own recording, and by `backfill_best_efforts` for analysed Strava rides from the last year. That refresh replaces a saved value only when it was worked out without critical power and the rider now has one for that date. When the recording can't give one (Strava no longer has the ride, or it has no power) it sets `repeatability_unavailable` instead, keeping any saved value, so the ride isn't fetched again. Excluding a ride's power sensor clears the key until the corrected analysis saves it again. Lab's repeatability card reads only this value, never streams. It goes with the account export and is deleted with the ride, like the rest of `best_efforts`.

## Watts at each heart rate on saved ride efforts

No new table or migration. `Activity.best_efforts` (JSON) gains the key `power_at_heart_rate`: for each whole heart rate (bpm, as text) with a minute that counts, `[minutes, average watts]`, by the rule in [analysis-rules.md](analysis-rules.md#power-at-the-same-heart-rate-power_at_heart_rate). An empty object means it was worked out and no minute counts; a missing key means it was never worked out. Heart rates are kept whole, not in bands, so the band width can change without fetching rides again. It is saved whenever a ride with power and heart rate is analysed (FIT upload, the Strava queue, the ride page's analysis, a sensor correction), when the ride page is opened from the ride's own recording, and by `backfill_best_efforts` for analysed Strava rides from the last 12 calendar months. That refresh never replaces a saved value; when the recording can't give one it sets `power_at_heart_rate_unavailable`, so the ride isn't fetched again. Excluding a ride's power or heart-rate sensor drops the value until the corrected analysis. It is health data: read only by the rider and, with training data consent, their active coach.

## Conditions and pedalling on saved ride efforts

No new table or migration. `Activity.best_efforts` (JSON) gains two keys for rides with power, both averaged or counted over riding time only (stops, pauses and recording gaps left out):

- `ride_conditions`: `temperature_c` and `altitude_m`, the ride's average temperature (°C, from the bike computer's own sensor) and altitude (metres), each null when it wasn't recorded.
- `pedalling`: seconds at each pedal torque and cadence, as `{lowest rpm of a 5 rpm row: [first cell, seconds, seconds, ...]}`, where cell n covers n × 2 N·m and up. An empty object means the rider never pedalled, null that the recording never has power and cadence together. It is kept as a grid, not as quadrant shares, so a changed FTP or usual cadence never needs the ride fetched again.

A missing `ride_conditions` means neither was worked out. Both are saved whenever a ride with power is analysed (FIT upload, the Strava queue, the ride page's analysis, a sensor correction), when the ride page is opened from the ride's own recording, and by `backfill_best_efforts` for analysed Strava rides from the last year, in the same fetch as the other saved records. That refresh never replaces a saved value; when Strava no longer has the ride it sets `ride_conditions_unavailable`, so the ride isn't fetched again. Excluding a ride's power or cadence sensor drops `pedalling` until the corrected analysis; `ride_conditions` depends on neither. Lab's Environment card shows `ride_conditions`; Training Analysis and the ride page show `pedalling` as torque against cadence. They go with the account export and are deleted with the ride, like the rest of `best_efforts`.

## Weight on the daily check-in

Migration `0098_check_in_weight` adds `weight_kg` to `training_dailycheckin`: an optional decimal (kilograms to 0.01, 25 to 300, the same as the profile), null when the rider didn't log it. Existing check-ins start as null. The app shows and takes it in the rider's `weight_unit`.

It is health data like the rest of the check-in: saved only with training data consent, deleted when consent is withdrawn or the account is deleted, included in the account export, and visible to an active coach on the recovery chart. It never changes `training_athlete.weight_kg` or its history (`training_athletesetting`), which W/kg and fueling use everywhere else.

## Out-and-back passes on saved ride efforts

No new table or migration. `Activity.best_efforts` (JSON) gains the key `drag_runs`: a list of the out-and-back pairs found in an outdoor ride (not an e-bike ride or one with estimated power), by the rule in [analysis-rules.md](analysis-rules.md#out-and-back-drag-test-drag_test). Each has `start_seconds`, `end_seconds` and `problem`: null when the pair can be used, else `short` (a pass in the middle of a test that turned back early), `slow`, `uneven`, `gaps`, `lengths` (the lengths from the recorded speed disagree with each other or with the GPS track), `bends`, `long_stop`, `no_altitude` or `hilly`. A usable pair also has `out` and `back`, each with `seconds`, `metres`, `joules`, `square` and `cube` (the sums of speed² and speed³ over time), `speed_change` (end speed² − start speed²), `rise` (metres), and the average `altitude` and `temperature` (null when not recorded).

These are sums rather than a drag area, so the rider's weight, bike weight and tyres can be corrected without reading the recording again. No position is kept. It is saved only when the ride page is opened from the ride's own recording or a sensor correction is analysed, and is removed when the recording has no pairs. Excluding the power sensor drops it. It goes with the account export and is deleted with the ride.

## Drag tests

Migration `0097_drag_test` adds `training_dragtest`, at most one row per ride: `bike_kg` (bike, kit and bottles, default 9), `crr` (rolling resistance, default 0.005), `setups` (a list of `start_seconds`, `end_seconds` and `name`, up to 40 characters, one for each out-and-back pair the rider named) and `updated_at`. The passes stay in the ride's `drag_runs`, matched to a name by when they were ridden, so the names survive the ride being analysed again; a pair that is split or joined loses its name. Saving a name takes the pair's start and end, and both must match a pair the ride still has; a blank name clears it. A save changes only what it sends; anything left out keeps its saved value, or, on a ride's first save, the bike weight and tyres the page showed (`shown`). The drag area is worked out when it is read, never stored. The rider's weight is the one in force on the day of the ride.

Only the rider reads or changes it, with training data consent; coaches and share links don't see it. It goes with the account export and is deleted with the ride, so withdrawing consent removes it.
