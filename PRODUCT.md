# SurgeIQ Lab — Product context

## What it is
A structured-training web app for endurance cyclists and their coaches. Athletes and coaches build workouts from structured steps (warmup, work, recovery, repeat blocks, cooldown) with %FTP, watts, heart-rate or cadence targets; organise them into multi-week training plans; schedule them on a calendar; and download them as FIT Workout files for bike computers (plus .ZWO/.ERG for trainer apps). Coaches assign plans to athletes as drafts, then publish. Rides can be imported from Strava, Wahoo, or an uploaded FIT file.

## Who it's for
- Self-coached cyclists who want their plan as executable, structured workouts.
- Coaches who author plans once and assign them to a roster.

## What it is not (today)
- Not an AI coach (that feature is disabled; don't market it).
- Workouts can be sent to Garmin Connect (Training API) and to Wahoo (Cloud API: ELEMNT / Wahoo app).
- Wahoo import reads summaries of recent completed cycling rides. Garmin ride import still needs Activity API access.
- No running pace targets; strength sessions are scheduled with notes and RPE only.
- Events and Challenges are disabled.

## Competitive product gaps

Help cyclists plan a week from recent rides, adjust it when their schedule changes, and get the next workout onto their bike computer. Coaches should be able to review the same information across their roster. The [feature inventory](FEATURE.md) records what exists today, and the [roadmap](ROADMAP.md) proposes an order for the work.

### Riders can reconcile the week they planned with the week they rode

This Week should show manually scheduled workouts alongside generated sessions and completed rides. If a ride runs long or an interval session gets missed, show the proposed changes and the reason for each one. Let the rider review changes before applying them and preserve completed sessions. For season planning, use a goal event to lay out training blocks and carry their targets into the weekly plan.

TrainingPeaks and Intervals.icu both offer season periodization. [TrainingPeaks Annual Training Plan](https://help.trainingpeaks.com/hc/en-us/articles/224662768-Annual-Training-Plan-ATP-Methodologies) · [Intervals.icu planning](https://www.intervals.icu/features/plan/)

### Riders can see how they executed a workout and where it was sent

Link the completed ride to the scheduled session where the match is clear, and let the rider correct it. When the source provides samples, show planned versus actual interval duration and intensity alongside the relevant power, heart rate, or cadence. Give riders a visible send status for each connected device provider, including when an edit leaves the device copy out of date and when a retry is needed. Support direct Wahoo ride import with duplicate detection. Evaluate Garmin ride import after Activity API access is confirmed.

Intervals.icu offers interval detection, configurable charts, and device integrations. TrainingPeaks documents workout sync capabilities by device. [Intervals.icu features](https://www.intervals.icu/pricing/) · [TrainingPeaks device compatibility](https://help.trainingpeaks.com/hc/en-us/articles/360001652912-Structured-Workout-Builder-Device-and-App-Compatibility)

### Coaches can review a roster and reuse plans without losing athlete edits

Show coaches which athletes completed, missed, or changed a planned session. Let coaches leave feedback on a ride, assign a reusable plan to several athletes, and preview who will receive an update before publishing. Preserve completed workouts and surface athlete-specific edits before a bulk update replaces them.

TrainingPeaks supports shared dynamic plans and a plan marketplace. Intervals.icu supports bulk plan application and team coaching. [TrainingPeaks dynamic plans](https://help.trainingpeaks.com/hc/en-us/articles/204072414-Dynamic-Training-Plans) · [TrainingPeaks Coach Edition](https://www.trainingpeaks.com/get-started-coach/) · [Intervals.icu planning](https://www.intervals.icu/features/plan/)

## Pro coaching gaps

A coach of professional riders judges a platform on whether its numbers are real and whether it measures what decides races. These requirements come from reviewing SurgeIQ Lab as that coach. The [roadmap](ROADMAP.md) orders them.

### Every number on an analysis page comes from the rider's own data

The Performance and Lab pages must not show fixed example values as if they were the rider's. Today the Performance power curve multiplies FTP by fixed factors, and workout completion (92%), aerobic decoupling (3.2%) and RPE (6.5) never change. Each metric is calculated from the rider's imported rides and scheduled workouts, or the page says what data is missing. A coach or rider who finds one invented number stops trusting the rest.

### Coaches can see how a rider's power holds up late in a ride (durability)

For rides with power, show the best 5, 20 and 60-minute power after 1,000, 2,000 and 3,000 kJ of work, and compare each with the rider's fresh best over the same window. Show aerobic decoupling (heart rate drift against power) for long steady rides. Races are decided after hours of work, so fresh power alone misjudges a rider.

### Each rider has a critical power and W′ fitted to their own efforts

Fit critical power (CP) and W′ to each rider's best efforts over the last 90 days, record how they change, and say when there are too few maximal efforts to trust the fit. Show W′ balance on races and interval sessions.

### Riders and coaches can see fitness, fatigue and form

Calculate training load from imported power (and heart rate when power is missing), then chronic load (fitness), acute load (fatigue) and their difference (form), with a projected form value on the goal race day. Draw all three across the season as one chart that riders and coaches share, with the goal race marked and the planned weeks projected up to it.

### Riders can plan a season with several ranked races

Let riders add many races ranked A, B or C, including stage races that span several days. Season blocks build toward A races, B races get a short taper and C races none. Riders can also add heat and altitude camps: the sessions the plan generates keep the first two camp days free of hard work and are guided by feel (RPE) on camp days (workouts the rider or coach scheduled stay as they are), since heart rate and power read differently in heat and at altitude.

### Coaches can see how the rider feels, not only what they rode

Let riders log a short daily check-in (resting heart rate, HRV, sleep, soreness, illness). Flag sustained changes to the coach. When a rider marks themselves sick or injured, pause the plan and propose a graded return.

### Riders record race results and see the power they raced at

Once a race on the calendar has started, the rider records their place, the number of riders and a short note. Beside it, each ride on the race days shows the efforts that decide races (5 seconds, 1, 5 and 20 minutes) against the rider's best in the 90 days before. The rider's coach reads the result and, with the rider's health-data consent, the power. A placing alone doesn't say whether the rider raced at their level.

### Coaches can compare the whole team at once

The coaching page shows every active athlete in one table over the last 1, 4, 8 or 12 weeks: sessions done against sessions planned, hours ridden, current fitness, fatigue and form, best 20-minute power and W/kg from the last 90 days, and the next A race. Training numbers appear only for athletes who gave health-data consent. A coach with a dozen riders needs to see who is falling behind without opening each one.

### Every planned ride has a carbohydrate target

Each planned ride of an hour or more shows how many grams of carbohydrate to take an hour, and in total, rising with its length and intensity: 30 to 60 g an hour for one to two hours, up to 90 g for long or hard rides. Riders who under-fuel long sessions lose the power that decides the end of a race, and a number per ride is what they can act on.

### Strength sessions count in fitness and fatigue

Recorded and planned strength sessions add to training load, so fitness, fatigue and form reflect the whole week, not only the bike. A session without power counts as time at a moderate effort, or at its planned RPE. Yoga is recorded and shown but adds no load (owner's decision, 2026-12-25). A rider who lifts twice a week carries fatigue the chart must show, or race-day form reads too high.

### A coach approves every FTP change for their athlete

While an athlete has a coach, every change to their FTP goes to the coach: the FTP a ridden test points to (95% of its best 20 minutes) and an FTP they type in. The coach sees it on the roster beside the FTP the plan uses now, and approves it (the plan and zones use it from then on) or declines it. A rider without a coach changes their FTP as before. Zones set every target in the plan, so the coach who writes the plan should decide when they change.

## Coaching loop gaps

The app now measures what decides races, but a coach still can't run the daily loop with an athlete inside it. The coach doesn't hear how a session felt, can't hold a conversation, isn't told when something needs attention, and can't see the season ahead as a plan. These requirements come from a second review as a coach of professional riders. The [roadmap](ROADMAP.md) orders them.

### Riders rate every session, and the coach sees how it felt

After a ride or strength session, the rider records how hard it felt (RPE 1 to 10) and a short comment. The coach sees both on the roster and the ride page. Sessions without power or heart rate count in training load from RPE and duration (session RPE). Power says what the rider did; RPE says what it cost them, and a rising RPE at the same power is the earliest sign of fatigue or illness.

### Riders and coaches can talk about a ride

The rider can reply to a coach's note on a ride, and either side can add to the thread, newest last, with the author and time on each message. Feedback that can't be answered becomes a monologue, and the useful detail (a puncture, a missed gel, a bad night) never reaches the coach.

### Coaches are told when an athlete needs attention

A coach gets one email a day, only on days with something to act on: new check-in flags, an illness pause starting or ending, a key session missed, a race result recorded, or a rider's reply. Each item links to the page that shows it, and a coach can turn the email off. A coach with a dozen riders won't open the app to look for problems.

### The week shows its training load and how fast fitness is rising

This Week shows the planned and completed training load (TSS) beside hours, and the weekly change in fitness, with a warning when the plan would raise fitness faster than about 7 a week. Hours alone hide intensity: two 10-hour weeks can carry very different load.

### The season is visible as a plan, week by week

A season view lists every week from now to the next A race with its block (base, build, peak, taper), target hours and load, ranked races, camps and planned tests, and lets a coach adjust a week's target hours. A rider building toward a race in four months needs to see how the weeks between get there, not only this week.

### Coaches keep a profile of each athlete

For each athlete a coach records goals, limiters (for example, sprint or sustained climbing), injury history and private notes, which the athlete can't see. The planner shows the goals and limiters on the coach's view of the week. A coach managing many riders can't keep this in their head, and it shapes every plan.

## Ride data gaps

Riders open their data to see whether they are getting fitter and how a ride fits into their training. The [feature inventory](FEATURE.md) describes the current analysis, and the [roadmap](ROADMAP.md) tracks the remaining work.

### Riders can see whether they are getting fitter

Show a power curve from the rider's stored best efforts, comparing the last 90 days with the 90 before, with new bests marked and each point linked to the ride that set it. Show weekly hours split into easy, moderate and hard riding for the last 12 weeks, with the planned week drawn alongside. Fitness, fatigue and form over time is covered under [pro coaching](#riders-and-coaches-can-see-fitness-fatigue-and-form).

Intervals.icu compares power curves season against season, and Garmin reports four weeks of load by intensity with a plain label such as "Anaerobic shortage". [Intervals.icu power curve](https://www.intervals.icu/features/power-curve/) · [Garmin training load focus](https://www8.garmin.com/manuals/webhelp/edge830/EN-US/GUID-C3205D96-DAB6-4C93-A225-5B8D7B5A5621.html)

### Riders see when a ride set a new best

At the top of the ride page, rank the ride's best efforts against the rider's history: a new all-time or 90-day best, or how close it came. Mark near misses too. Progression badges should reward measured improvement, not only days trained.

Strava reported that 66% of its runners and cyclists had set a segment personal record by mid-year, and records lead its activity pages. [Strava mid-year trends](https://www.endurancesportswire.com/strava-gives-a-peek-into-mid-year-year-in-sport-trends/)

### The ride page says what the ride did

Show time in each power and heart-rate zone, maximum heart rate, Strava's relative effort when the ride came from Strava, and how the ride compares with the rider's usual rides (for example, harder than 85% of this year's rides). Let a coach open an athlete's ride page, read-only, from the roster and the feedback list, so feedback is written with the timeline and best efforts in view. The timeline comes from Strava or from the FIT file the athlete kept with the ride; a coach never gets the file itself. The GPS route map stays with the athlete unless they opt in to share route maps with their coaches (off by default), because it shows where they live and ride, and athletes can be minors.

### Every data view follows the same design rules

Title each chart with its finding ("Your 5-minute power is up 12 W"), not its type. Compare the rider with their own past by default. Celebrate only real bests and near misses, never streaks that punish a rest day. When a number can't be measured, name the import or sensor that would unlock it. Make every chart readable on a 360 px phone without hover, and never use colour as the only signal.

### Riders can see which rides support a comparison

Performance Trends shows how many rides in each period have a power, heart-rate or cadence summary, saved power efforts, or both normalized power and heart rate. Keep ride totals separate from sensor coverage, use the same indoor and outdoor classification in Trends and ride review, and name a missing power baseline before showing a change. Compare average watts and ride counts separately for measured, estimated and unknown power. Use provenance supplied by the import. Older activities and imports without the label stay unknown.

### Riders can compare repeat sessions and check how intervals went

In ride review, compare earlier rides that share the linked workout prescription or a route name you assign. See the total ride count, then open the latest earlier rides from the comparison. Each row shows moving time, average power and its source, heart rate, and session RPE.

Set the workout start by elapsed time on a Strava or FIT recording, or choose a lap from the original FIT file. Ride review overlays targets on the matching traces and shows usable sensor time as a share of each planned interval. Intervals that extend past the recording are labeled.

### Riders can compare power after more work

Plot each ride’s best eligible 5- or 20-minute effort against the work done before it. Show how many rides qualify, link points back to the original rides and support kJ/kg when the rider’s weight on that date is available. Keep the existing fixed-work durability table for a quick read.

### Historical metrics use the settings that applied on ride day

Record effective dates for FTP, weight and heart-rate zones so riders can see which values historical zones and W/kg used. Keep source-reported power provenance and lap markers where providers supply them. FIT uploads retain the reported recorder and lap starts. Wahoo summaries retain the app ID and manual or edited flags when provided. Keep power source or historical settings unknown when they can’t be established.

### Riders can compare planned and actual fueling

Let riders optionally log carbohydrates consumed on long rides. Show the total and grams per hour beside that ride’s planned target. An unlogged ride should appear as missing data, with zero reserved for a rider who records none.

### Later ride-data work

A monthly recap the rider can share: hours, new bests, biggest ride and the change in fitness.

## More control over workouts and ride analysis

Make it easier to repeat a workout, review what happened on the bike, and decide what to change in the next training block. These improvements use existing workouts and Strava or FIT recordings.

### Riders can save and reuse their own workouts

Save an individual workout from the calendar or builder to a private library. Search by name and filter by type or duration. Scheduling from the library creates a copy of the steps and notes. Changes to the copy leave the saved workout available to reuse.

TrainingPeaks lets riders save a calendar workout to a searchable library. [Workout Libraries](https://help.trainingpeaks.com/hc/en-us/articles/204072434-Workout-Libraries)

### Riders can see how long they held an interval target

Show time below, within, and above the planned target for each step with a usable power, heart-rate, or cadence target. Give the recorded duration alongside the result so riders can distinguish missed targets from sensor gaps or an early stop. Allow 5% either side of a power ramp or single power target. For a single heart-rate or cadence target, allow 3 bpm or 3 rpm either side. Flag a step when less than half its planned duration has usable readings. Keep results unavailable when the recording or the settings needed to interpret the target are missing.

### Riders can save and edit intervals from a ride

Let riders select a time range on the trace or start with a recorded lap, then save it as a named effort on a planned or unplanned ride. Let them adjust the start and end, rename, and remove the interval. Show its duration, averages and usable recording time for each sensor.

Intervals.icu surfaces recorded efforts on the ride timeline. [Activity analysis](https://www.intervals.icu/)

### Riders and coaches can review how a training block went

Review a completed block week by week. Compare cycling time, load, and key sessions with the saved plan, and link sessions back to the calendar or ride. Give moved, missed, and unplanned sessions distinct labels. Use the first plan saved for each week. Show when a past week has no saved baseline.

TrainingPeaks shows planned-versus-completed duration, distance, or load on workout cards. [Workout Card Overview](https://help.trainingpeaks.com/hc/en-us/articles/204861204-Workout-Card-Overview)

### Riders can compare route repeats by distance

Compare rides on a saved route by elapsed time or recorded distance from the start of each ride. Use Strava recordings or the original FIT files. Speed, power, and heart-rate traces leave gaps where samples are missing. A coverage strip marks stretches recorded on only one ride.

Intervals.icu offers time and distance axes for activity overlays. [Activity Compare Page](https://forum.intervals.icu/t/activity-compare-page/68311)

### Riders can correct sensor errors in their analysis

Exclude suspect power, heart-rate, or cadence readings from a time range or the entire recording. The original ride and imported summary stay intact. Riders can restore individual exclusions. Loading the original Strava or FIT recording refreshes the timeline, intervals, efforts, and zones. The ride page flags results waiting for that recording.

Intervals.icu documents spike detection and correction for power and heart-rate data. [Activity analysis](https://www.intervals.icu/)

## Competitive review gaps

A December 2026 review of TrainingPeaks, Intervals.icu, TrainerRoad, Xert, Zwift, Garmin Connect and Strava found that most competitors sell AI estimates riders can't check. Riders distrust readiness scores and FTP estimates that hide their inputs and misread outdoor rides. SurgeIQ Lab wins by keeping every estimate tied to the rider's own rides and showing which rides produced it. The [roadmap](ROADMAP.md) orders these.

### Riders can pace a race course from their own CP and W′

For an A race with a course file (GPX), split the course into sections by gradient and give each section a target power, an expected time and the expected W′ balance at its end, from the rider's fitted CP and W′ and the weight in force on race day. Show the assumptions (drag area, rolling resistance, bike and kit weight) and let the rider change them. Send the plan to Garmin or Wahoo as a workout with steps measured in distance. Best Bike Split and Garmin PowerGuide pace courses, but from models riders can't see.

### FTP changes are suggested with the rides behind them

When the rider's CP fit or recent bests move enough, propose a new FTP and list the rides that support it, indoor and outdoor alike. The proposal goes through the existing coach approval, and a rider who keeps their own FTP loses nothing. TrainerRoad's AI FTP Detection is criticised for low or erratic estimates on outdoor rides and for hiding why.

### Riders see how hard a planned session was for them before

On a planned workout, show how the rider rated the same workout before (session RPE) and their form on those days, from their repeat sessions, or say there's no history yet. TrainerRoad predicts difficulty with a model the rider can't inspect.

### Riders set the hours and the kind of day for each weekday

Beyond ride, rest and long-ride days, let riders set the hours available on each weekday and mark days as hard, easy or either. Weekly generation and session swaps respect them. Xert and TrainerRoad let riders choose their hard days.

### Riders can swap a session and keep its purpose

From This Week, offer a shorter, easier or moved version of a planned session that keeps its zone and purpose, and show the change in the week's load before applying it. TrainerRoad and Xert offer this; today the rider can only accept the plan's own suggestions.

### The ride page compares carbohydrate burned with carbohydrate taken

Estimate the carbohydrate a ride burned from its power and the rider's weight on that day, labelled as an estimate, beside the planned target and the logged intake. TrainingPeaks offers a burn estimate on its paid tier.

### Coaches can bring their library and calendar from another platform

Import a coach's workout files (ZWO, ERG, MRC and FIT workouts) into templates ready for bulk assignment, and import a calendar export. Coaches describe switching platforms as too much work to attempt, and Today's Plan's closure left its coaches stranded.

### Coaches and athletes can message outside a ride

Messages gives each accepted coach-athlete pair a private conversation. A coach can announce updates to the active roster. Browser alerts and daily emails link to Messages and keep the conversation text inside the app.

### Riders can export their data and use it with their own tools

Let a rider export all their data and create a read-only personal access token, so they can use their own AI assistant or tools without SurgeIQ Lab shipping one. The token is off for minors. Intervals.icu charges for a similar connector.

## Riders can compare cycling efficiency and inspect load sources

Riders can compare aerobic efficiency across similar sessions, see indoor and outdoor performance separately, and inspect what contributed to each day's training load.

- Cycling Sensor Trends shows Efficiency Factor (normalized power divided by average heart rate) as a period and bucket average. Each ride with positive values for both inputs counts once. Missing pairs leave gaps and reduce the ride count. Explain that adding easier rides can lower raw averages, and suggest comparing efficiency across rides of similar intensity and duration.
- Performance and Training Analysis default to All cycling and offer Indoor and Outdoor. Use the same classification as Trends, including virtual rides and explicitly indoor rides. Selection recalculates the power profile, durability, efficiency, and CP and W′ history from matching rides, even when a selection has too few efforts to fit a model. Performance's overall form still summarizes all activities. Filtered season load uses recorded rides of the selected type. Strength and calendar projections appear in All cycling.
- A tap, click, drag, or keyboard adjustment of the date slider selects the same chart day. Below the chart, name the load sources for that day in text, including measured power, estimates from heart rate or perceived effort, and other recorded or planned load. Identify projected days and days with no new load. The chart, slider, and source labels fit a 360 px viewport and can be read without hover or colour.

## Next improvements for planning, ride review, and coaching

### Riders can set availability for specific dates

Block a date or date range for travel, work, or time off, or give a date a shorter training window. Show the exception in Calendar and This Week and use it in generation and session swaps ahead of the standing weekday settings. If the date already has a workout, show it and let the rider review any proposed move or shortening. Allow active coaches to see the exception when planning.

TrainingPeaks supports date-specific availability on its calendar. [Athlete availability](https://help.trainingpeaks.com/hc/en-us/articles/360057043252-Athlete-Availability-Limited-Availability)

### Riders can resolve duplicate ride imports

Surface probable duplicates from FIT and connected imports in Activities. Show source, start time, duration, and distance side by side. Let the rider confirm which record represents the ride or mark the entries as separate rides. When the rider confirms a duplicate, count the ride once in load, totals, and best efforts. Preserve both source records and retain the workout match, notes, and saved intervals with their original recording. Let the rider undo the decision.

### Riders can reopen a saved FIT recording

Offer to keep the original FIT file privately when a rider imports it or attaches it to an existing ride. Reopen the timeline, saved intervals, and sensor corrections from that file on later visits. Show which recording is in use when a ride also has Strava data. Let the rider download or remove the file and apply account deletion and training data consent rules to the stored copy.

### Riders can review suggested intervals

Suggest work and recovery ranges from measured power in available Strava and FIT recordings, including unplanned rides and rides without lap markers. Split suggestions at pauses, gaps, and sensor exclusions. Show the duration and average power of each suggestion. Let the rider open its range on the timeline, save it directly, or dismiss it. Rescale the traces to the visible range and let riders edit intervals after saving. Keep device laps available as a separate starting point.

Intervals.icu documents power-based interval detection and the option to use recorded laps. [Laps and interval detection](https://forum.intervals.icu/t/laps-and-interval-detection-updates/10779)

### Riders can compare race pacing with the ride

Keep the targets from the pacing workout saved to the calendar by race day. On the linked race ride, compare planned and recorded time and power for each course section, and link each section to its place on the ride timeline. Use recorded positions to establish course coverage and flag detours or missing GPS or power samples. Coaches need permission to see the rider’s routes. Keep the existing race results and comparison with past efforts available alongside this review.

### Riders and coaches can find unread coaching updates

Show unread counts for private coaching threads and team announcements. Keep each person’s read state across devices and mark updates as read only when that person opens the relevant conversation or announcement. Bring unread threads to the top and show direct links to items in the daily messaging summary. Apply the same relationship access rules to messages, unread counts, and links.

### Coaches and riders can see how closely each workout was followed

Colour each completed workout on Calendar, This Week and the coach's athlete calendar by how closely the ride matched the plan: duration and training load against the planned values, and time in target for each interval when the ride has been analysed. Give missed workouts their own state. Show the reason behind each colour, so a short ride and a ride at the wrong intensity read differently. Leave rest days and the rider's own unplanned rides uncoloured, and use the same thresholds for every viewer.

### Riders can track their bikes and component wear

Let riders add bikes and the parts on them (for example chain, tyres or cassette), each with an optional service limit in distance or hours. Assign each ride to a bike: use the Strava gear when the ride has one, and the rider's default bike otherwise. Count distance and riding time toward the bike and the parts fitted on the ride date, warn when a part nears or passes its limit, and let the rider record a replacement that starts a new count without losing the old one's history. A ride confirmed as a duplicate counts once.

### Riders get the workout start on Strava rides found for them

For a Strava ride linked to a planned workout, find where the workout began by matching the planned structure against the recorded power, and propose that start. Show how confident the match is, keep the rider's own choice when they adjust it, and fall back to the ride start when no match is clear. Use the found start in interval results and time in target, as a manually set start is used today.

### Riders and coaches can see planned workouts in their own calendar app

Offer a private calendar feed link that Google Calendar, Apple Calendar and Outlook can subscribe to. The feed lists the rider's upcoming planned workouts with the name, date, duration, targets in words and carbohydrate target, and follows later changes and removals. Leave out coach drafts, completed ride data and anything health-related beyond the plan. Let the rider turn the feed off or replace its link, which stops the old one. A coach can subscribe to an active athlete's feed, and the feed stops when the coaching relationship ends.

### Riders can track their efforts on climbs

Find climbs on outdoor rides from distance and elevation. For each climb effort keep the time, average power, W/kg and vertical ascent rate (VAM). Match efforts on the same climb across rides by where the climb starts and ends, show the rider's best and most recent efforts and how they've changed, and link each effort to its place on the ride timeline. Skip indoor rides and stretches with missing distance or elevation, and count a ride confirmed as a duplicate once.

### Riders can take a critical power test

Offer a planned critical power test (for example 3 and 12 minutes all-out with recovery between) that a rider or coach can schedule. When the test ride is analysed, fit critical power and W′ from its efforts alone, show the fit and the efforts behind it, and offer it as the rider's current values. With an active coach, send it for approval in the same way as FTP changes. Say why when a test can't be fitted, such as efforts that were too short or missing power.

### Riders can share a ride or monthly recap

Let riders create a public link for one ride summary or a monthly recap. Only data from FIT uploads and Wahoo can be shared: Strava's API terms don't allow showing a user's Strava data to other people, so a Strava ride says why it can't be shared and a shared recap counts only FIT and Wahoo rides (owner decision, December 2026). A shared ride shows the name, date, duration, distance, elevation, power and new bests, but no route map or GPS unless the rider includes it. Never show health check-ins, notes, coach messages or other rides. Let the rider see their links and revoke any of them, after which the page is gone. Withdrawing training data consent or deleting the account removes every link.

### Weekly plans adapt to how planned workouts went

Use each completed workout's compliance and time in target when building and adjusting the week. When a key session is missed, or its intervals are held well below target, suggest easing the next session of the same kind and say which ride prompted it. When intervals are held comfortably on target across several sessions, add those rides to the evidence behind an FTP suggestion. Suggestions go through the existing review step, so nothing changes until the rider (or, for a coached athlete, the coach) accepts them, and completed sessions are never changed.

This Week can suggest replacing the next similar key session with endurance when a session in the past seven days was missed or at least 60% of its recorded work time fell below the planned power or heart-rate range. Analyzed rides need at least 75% coverage of planned work time for that metric. Coaches review these changes in the athlete’s calendar. Three sweet spot or threshold rides on different days in the past 90 days support an FTP suggestion when each has at least 10 minutes of measured work time and 80% of it in the planned power range. Open the ride timeline to refresh older interval analyses so they can count.

### Coaches see workout quality across the team

Show each athlete's recent workout compliance in the coach's team table and the daily coach email, not only how many sessions were completed: how many workouts were followed closely, partly or not at all over the last week, and which key sessions had intervals held well below target, each linking to the ride. Use the same compliance result as the calendars, and show training numbers only where the athlete has given consent.

Both reports cover the athlete's previous seven finished calendar days. Only workouts with a recording that can be compared with the plan receive a grade. In the daily email, a key session gets a ride link when it has enough recorded work time to judge and at least 60% of that time was below the planned power or heart-rate range.

### Riders are reminded when a bike part is due for service

Today shows service reminders for active bike parts at 90% of a distance or hours limit, with a link to the exact part in Profile. Riders can record a replacement or edit its limits there. A reminder stays visible while the part is near or past its current limit. Riders who opted into message email or browser alerts can receive one reminder per configured limit on each channel. The browser queue drops alerts whose limit changed or whose part was replaced.

### Riders can import their ride history from FIT files

Let riders upload a zip of FIT files, such as a Garmin Connect or Wahoo account export, to bring in rides they don't have on Strava. Import the files in the background with the same checks as a single FIT upload. Show progress and a report of what was imported and what was skipped and why, such as an unreadable file, a file that isn't a ride, the same file twice, or a ride already on file. Send records that overlap an existing ride to the duplicate review instead of skipping them silently. Let the rider choose to keep the original files with their rides. Respect training data consent and the per-rider limits.

### Climbs are found as soon as a ride arrives, and coaches can see them

Look for climbs when a ride is imported or first opened, as well as in the scheduled analysis, so new rides show their climbs without waiting. Let an athlete's active coach see the athlete's climbs and efforts, with the same rules as other coach views of rides.

### Riders are reminded of today's workout

Offer an opt-in reminder of the day's planned session in the morning, by browser notification or email. The reminder gives the session's name, duration, targets in words and carbohydrate target, with a link to the workout. Offer an optional reminder the evening before long or key sessions. Send nothing on rest days or when the session is already done, use the rider's time zone, and let the rider turn each reminder off.

### Riders can see their power profile

Compare the rider's best 5-second, 1-minute, 5-minute and 20-minute power with each other to show where they are relatively strong and where they're limited. Examples are a sprinter, a time-trial or climbing profile, or an all-rounder. Show how the profile has changed over the season and which efforts it rests on, and say when there are too few measured efforts to judge. Let an active coach see it and use it to fill in the athlete's limiters in their private profile.

### Riders and coaches can track progress toward a goal

Let a rider or their coach set a measurable goal with a target date, such as an FTP, W/kg or critical power to reach. Chart the rider's own values over time from their saved FTP, weight and best-effort history, show the trend toward the target and whether they're on track at the current rate, and say when there's too little data to judge. Show the goal and its progress beside the athlete's profile for their coach, and keep it to the rider and their active coach.

### Strava rides are analysed soon after they arrive

Find a Strava ride's best efforts and climbs within minutes of the ride arriving, without the rider opening it and without waiting for the daily backfill. The Strava webhook only queues the ride, so it still answers Strava at once; a scheduled command works through the queue within Strava's request limits, retries a ride that failed, and leaves it for the backfill after repeated failures. Scheduling that command on the production host is an operations step, like the daily coach email.

### Riders get a weekly summary

Let a rider opt in to a short summary of their week, by email or on Today, at the end of their week in their own time zone. It shows the hours and training load they planned against what they rode, the change in fitness, the key sessions done or missed with links to the rides, any new bests, their goal's progress when they have one, and next week's key sessions. Send it at most once a week, never during an illness or injury pause, and let the rider turn it off from the email.

### Riders can set a goal for any power profile duration

Extend goal tracking to the power profile durations: a best 5-second, 1-minute, 5-minute or 20-minute power or W/kg to reach by a date. Use the same values-over-time chart, trend, on-track rule and too-little-data message as the FTP, W/kg and critical power goals, built from the rider's measured best efforts, and keep the goal to the rider and their active coach.

### Weekly plans can train the rider's limiter

When the power profile names a relative limiter, let weekly generation lean the week's key sessions toward it, such as a VO2 max session when 5-minute power is the limiter or short anaerobic efforts when 1-minute power is. It never overrides the training block, the rider's day settings or a race taper. Each session chosen this way says why, and the rider (or their coach while coached) can turn this off. With too little data for a profile, generation works as before.

### Riders can set a goal suggested by their power profile

Offer a suggested goal for the duration the power profile names as the limiter: a target power or W/kg about 12 weeks out, worked out from the rider's own recent best and trend and labelled as a suggestion. The rider, or their coach, can change the target and date before saving it as their goal. Make no suggestion when the profile has too little data, and never replace an existing goal without asking.

### Riders manage every notification in one place

List every email and browser notification the app can send in one section of Profile, each with its own switch: workout reminders, the weekly summary, coaching messages and announcements, the coach's daily email for coaches, and bike service reminders once they exist. Include one switch that turns off all emails at once. Every email links to this section. Existing settings move here rather than being duplicated, and nothing a rider turned off is turned back on.

### Coaches see goals and power profiles across the team

Add each athlete's goal (the measure, target and date), whether it's on track, reached or missed, and their power profile type and limiter to the coach's team table, each linking to the detail on the athlete's pages. Show them only where the coach already sees training numbers (an active link and the athlete's training data consent), and say so when an athlete has no goal or too little data for a profile.

### Riders and coaches are told how a goal is going

Let the rider, and their active coach, opt in to a notice when the goal is reached, when it falls from on track to behind, and when a month is left before the target date. Send each notice once per change, by the channels chosen in Profile, Notifications, and include the current value, the target and a link to the goal. Send nothing without training data consent, and nothing about a goal that was changed or removed since.

### Riders can see how their profile, limiter sessions and suggested goals are worked out

Give the power profile, a session chosen for the limiter and a suggested goal a short "How this is worked out" note in plain words, with the numbers the rule used for this rider. Keep each rule's values (the profile's reference shape and margins, which session trains which limiter, and the suggested goal's gain, cap and date) in one place in the code. Record the values the owner has confirmed, and say on the screen when a rule is a working estimate rather than a published standard.

### New riders are shown the goal, notification and power profile features

Add three steps to the Guides setup checklist: set a goal, choose notifications, and see your power profile. Each ticks off from the rider's own data, as the existing steps do: a saved goal, a notification setting changed or confirmed in Profile, and a power profile with enough data (or, when there's too little, a note saying what rides would fill it in). Each step links to the place it's done, and finished steps stay ticked.

### Coaches can explain a goal or limiter

Let an active coach add a short note to the athlete's goal and to their power profile limiter, such as why the target was chosen or what the limiter sessions are for. The rider sees the note on the goal panel and the power profile, with who wrote it and when; other coaches of the athlete see it too. The note goes with the account export, is removed with the goal, and is kept to the rider and their active coaches.

### Riders can see their aerobic fitness improve without maximal tests

Chart Efficiency Factor (normalized power divided by average heart rate) ride by ride, with a 28-day rolling line, and aerobic decoupling (how far heart rate drifts against power from the first half of a ride to the second) for each long steady ride over the season. Count only steady endurance rides by a stated rule, such as at least 45 minutes, mostly in the endurance zone, with smooth power and both power and heart rate measured, so a hard or short ride can't hide the trend. Keep indoor and outdoor rides separate, using the existing filter, because heat and airflow change heart rate. Work out each ride's decoupling once, when it's analysed with its best efforts, so the chart never fetches ride streams. Say how many rides qualify, which rides were left out and why, and when there are too few to show a trend. Title the chart with the finding (for example, "More power at the same heart rate since March"), and make it readable at 360 px without hover or colour.

### Riders can see their threshold and anaerobic capacity change over the season

Chart the rider's critical power, FTP and W/kg together over the last 12 months, with W′ in kilojoules on its own scale, using the values the app already keeps: the monthly critical power and W′ fits (and an accepted critical power test where there is one), and the FTP and weight in force on each date. FTP is the FTP the rider (or coach) set; mark the dates it changed rather than estimating one. For W/kg, say whether a change came from more watts or less weight. Show the next A race and the rider's goal target on the chart when there are any. Months with no reliable fit leave a gap, labelled with the reason. Title the chart with the finding (for example, "Critical power up 12 W since June; W′ flat"), give each line a different stroke and a label, keep the month-by-month table as the text alternative, and make it readable at 360 px without hover. The coach sees it on the athlete's Training analysis with the existing consent checks.

### Riders can see whether they are becoming more fatigue resistant

Show whether late-ride power is improving, not only the pooled last 90 days. Mark each effort after 1,000, 2,000 and 3,000 kJ by when it happened (the most recent 45 days apart from the 45 before, by both shape and colour), and chart a monthly power retention line: the best 5 and 20-minute power after 2,000 kJ as a share of the rider's best fresh power for that duration in the same month. Say how many rides each month rests on and leave a month blank when there are too few. Title the chart with the finding (for example, "20-minute power after 2,000 kJ up from 88% to 93% of fresh"), and keep the existing indoor and outdoor filter.

### Riders can follow their progress on a benchmark climb or loop

Let a rider pick a benchmark (a detected climb, a route name they gave repeat rides, or a saved interval name) and chart every attempt over the season: elapsed time, average W/kg (using the weight on the day), average heart rate and Efficiency Factor. Mark the best attempt and the most recent one, link each point to its ride, and say when an attempt lacks power or heart rate rather than plotting zero. Show conditions that change the comparison where the app knows them, such as indoor or outdoor and a partial attempt. The table of attempts stays as the text alternative, and the chart reads at 360 px without hover.

### Riders can see whether fueling affects late-ride fade

On Lab, replace "Fuelling isn't logged" with a comparison for rides of 90 minutes or more that have logged carbohydrate: carbohydrate per hour against aerobic decoupling and against power after 2,000 kJ as a share of fresh power. Each point is a ride that links to it, and rides without a log, power or heart rate are counted and left out with the reason. Say plainly that this shows a pattern in the rider's own rides, not cause and effect, and say when there are too few rides to see one. Decoupling comes from the per-ride value stored for aerobic progress.

### Riders can see how consistently they built their fitness

Add a daily training calendar heatmap (training load or hours, the rider's choice) for the last 12 months, and a weekly bar chart of the fitness ramp (the change in fitness each week) with a band marking the ramp range the app treats as sustainable. Weeks above the band are named as at risk of overreaching, using the same rule as This Week's steep-ramp warning. Days with no data, planned days and paused (sick or injured) days look different from rest days. Every cell and bar has a text value, colour is never the only signal, and the ramp band's values live with the other analysis rules for the owner to confirm.

### Riders can see weekly time in each zone

Chart 12 to 24 weeks as stacked bars of time in each power zone (the app's six zones from the FTP in force on each ride's day) and, separately, each heart-rate zone, instead of rating whole rides easy, moderate or hard. Beside it, show the zone distribution for a chosen period and a polarization index, and name the share of time in Zone 3 so tempo drift in a base or polarized block is easy to spot. Power zone time is already saved per ride; heart-rate zone time is worked out only when a ride is opened and needs saving the same way. Rides without power or heart rate are counted and left out with the reason. The polarization formula and its cut-offs live with the other analysis rules for the owner to confirm. Every bar has a text value, and zones differ by texture as well as colour.

### Riders can set their own heart-rate zones

A rider enters their threshold heart rate in Profile and gets five heart-rate zones, so rides uploaded as FIT files have time in heart-rate zones and the weekly plan can set heart-rate targets without Strava. The rider's zones come ahead of Strava's, are dated like FTP, and survive a Strava disconnect. Removing the threshold removes them and brings back any zones from Strava. Withdrawing consent deletes them all.

### Riders can see whether a training block worked

On one timeline, show weekly hours, training load and high-intensity share as bars, and above them the rolling best 5 and 20-minute power (or critical power) and Efficiency Factor on steady rides as lines, so a rider can see when fitness responded to a block, for example 5-minute power peaking two or three weeks after a VO2 block and a recovery week. Mark training blocks and recovery weeks from the plan. Say plainly that the chart shows timing, not proof that one block caused a change, and leave a gap where too few rides support a value. High-intensity share comes from the weekly zone time, and Efficiency Factor from the stored per-ride value for aerobic progress.

### Riders can see when the same effort starts to feel harder

Plot each ride's session RPE against its Intensity Factor (normalized power over the FTP in force that day) over time, and a rolling line of RPE at a similar Intensity Factor. When the same intensity is rated clearly harder over about three weeks, say so as a sign of accumulated fatigue or outside stress before power drops. Use only rides with an RPE, power and a confirmed FTP, and count the rest. The size of rise that counts, the Intensity Factor bands and the window live with the other analysis rules for the owner to confirm. Today RPE is used only to estimate load for rides without power or heart rate.

### Riders can compare their rider profile with earlier periods and a target race

Fill Lab's race demands card with a five-axis chart of best 5-second, 1-minute, 5-minute and 20-minute W/kg and 20-minute power after 2,000 kJ as a share of fresh. Compare the last 90 days with the 90 days before, the rider's all-time best, and what the rider's own races demanded (the efforts reached on rides marked as races, for a chosen kind of race). Name the weakest axis using the same limiter rule as the power profile, and show a table with every value as the text alternative, since a radar chart is hard to read exactly. Leave an axis empty with the reason when there is no effort for it.

### Riders can see how often they can repeat hard efforts and how long they can hold threshold

Fill Lab's repeatability card. For each ride with power, count the hard efforts (matches burned: each time W′ balance falls by more than a set share of W′, or power goes above a set share of critical power) and the fall in power from the first to the fifth hard effort, then chart both over time. Add time to exhaustion: the longest continuous time at or above a set share of FTP or critical power on each ride, charted over the season, so a rider can see stamina at threshold grow while threshold watts are flat. W′ balance is worked out today only when a ride page is opened and needs saving per ride. The thresholds live with the other analysis rules for the owner to confirm.

### Riders and coaches can see how well a block was executed

In the training block review, show for each week the share of interval time in target on key sessions (below, within and above, as the ride page already shows per ride), and whether easy sessions were ridden harder than planned. This tells a rider or coach whether missed gains came from the plan or from how it was ridden: intervals too hard on easy days, or fading on interval days. Rides not linked to a planned workout are counted and left out. The coach sees it with the existing consent checks.

## Calendar changes, ride data and coach follow-up

Start with moving a block of workouts and showing why ride metrics are missing. Then give coaches a place to track follow-up, let riders test schedule changes before saving, and keep past goals available for review.

### Riders and coaches can move or copy a workout block

On Calendar, select a date range and preview moving or copying its planned workouts to a new start date. Keep the sessions in order with the same spacing and targets. Show the new dates, existing sessions on those dates, and conflicts with the rider's availability. Apply the whole selection together after confirmation. Leave completed or ride-linked workouts in place and show which sessions were skipped. Coaches can edit only calendars they already have permission to change, and draft workouts stay private. [TrainingPeaks documents bulk calendar copy and shift](https://help.trainingpeaks.com/hc/en-us/articles/204072164-How-do-I-move-a-workout).

### Riders can see why ride data is missing

Add an analysis status filter to Activities for recent or historical rides. Show whether a ride is waiting for analysis, can be retried, needs its original FIT file, or has been checked and is missing a specific recording stream. Link each status to the ride and its available next action. Show an unknown state when there is too little information to tell whether a sensor recorded. Follow the existing consent and source rules for reading or reprocessing a ride.

### Coaches can track athlete follow-up

Give coaches a queue for flagged check-ins and missed or below-target key workouts across their active athletes. Group items by athlete and link to the source session or check-in. Each coach can mark an item reviewed or reopen it. New items for the same athlete still appear, and the underlying check-in or workout grade stays intact. Use the same consent and access rules as the team view.

### Riders can preview the training load of plan changes

On This Week or Calendar, let the rider try moving, skipping or shortening upcoming sessions in a preview. Compare the planned load, projected fitness, fatigue and form for the saved plan and the proposed changes over the next four weeks. Both projections start from the same recorded history and flag sessions with no load estimate. The rider can discard the preview or confirm the edits explicitly. [Intervals.icu documents how planned load feeds its fitness projections](https://forum.intervals.icu/t/calendar-and-fitness-updates/5551).

### Riders can review past performance goals

Keep a goal in a private history when the rider or their active coach replaces or archives it. Show its original target and date, the last recorded progress and the outcome at the time it closed. Distinguish goals that were closed early and goals with too little data to judge. Only the current goal feeds Today, the weekly summary and progress notices. The rider can see and delete past goals. An active coach can see them with the rider's training data consent.

## Background jobs, recovery and race context

Start by running the background jobs on a schedule, since six shipped features depend on them. Then work out interval results without opening each ride, chart recovery from daily check-ins, and add race types so race comparisons are like for like. Heat and altitude come later.

### The app's background jobs run on a schedule

Production runs each background job on its own schedule instead of by hand: the daily coach email (`send_coach_email`), workout reminders (`send_workout_reminders`), weekly summaries (`send_weekly_summaries`), the Strava analysis queue (`analyse_new_rides`, every few minutes), bike service reminders (`send_bike_service_reminders`) and goal progress notices (`send_goal_notices`), plus the account purge already documented. Each run is recorded with its start, end, counts and outcome. A job that fails, or has not run when it should have, is shown to the owner on an admin status page and reported by email. A run never sends the same notice twice when it overlaps or repeats a missed run, which the commands already guard against. The schedule for each job lives in one documented place. The owner chose a scheduler process beside the app (a `scheduler` service next to the backend) over the host's scheduler.

### Riders can see how they are recovering

Fill Lab's Recovery/readiness card with 12 weeks of the rider's daily check-ins: resting heart rate, HRV, sleep hours and soreness, each against the rider's own usual range, beside daily training load and form. Mark the days that raised a check-in flag, using the existing flag rules (one rule, not a copy). Days without a check-in leave gaps rather than zeros. Title the chart with the finding (for example, "Resting heart rate 6 bpm above usual for 4 days after your hardest week"). Every value has a text alternative, colour is never the only signal, and it reads at 360 px. An active coach sees it with the athlete's training data consent.

### Interval results are ready without opening each ride

Work out a ride's interval results (time below, within and above each target) when the ride is analysed and matched to a structured workout, not only when its ride page is opened. Rides analysed before this are filled in by the existing backfill without a full reanalysis. Training block review then counts every analysed key ride, and Lab's Interval execution card shows the season trend of time in target on key sessions, with a link to each ride. A manual change to a ride's workout match or start refreshes its result.

### Races have a type

Riders can mark a ride as a race on its page when it came from a FIT file or Wahoo. Strava says which of its own rides were races.

Riders can give a ride marked as a race, and an event, a race type: road race, criterium, time trial, gravel, mountain bike, track or other. The race type is suggested from the Strava ride type and the event where the app can tell, and the rider can change it. Lab's race demands comparison filters by race type, and pacing and event pages show it. Rides marked as races before this have no type until the rider sets one, and comparisons say how many races are untyped.

### Riders can see how heat and altitude affect them

Save each ride's average temperature and altitude when it is analysed, from the recording, and fill Lab's Environment card with Efficiency Factor and power at the same heart rate against temperature and against altitude. Efficiency Factor uses steady rides only; power at the same heart rate already picks steady minutes, so it uses every outdoor ride that has enough of them, and a rider with few steady rides still gets an answer. Leave indoor rides out: virtual altitude isn't real, and a room with a fan isn't comparable with the road. Say plainly that it shows a pattern in the rider's own rides, not cause and effect, and say when too few rides cover a range.

## Season progress and riding style

Start with the season comparison, then the Variability Index trend, because both use values the app already saves. Power at the same heart rate came next, on its own backfill of about a year of rides, because it answers what Efficiency Factor can't for a rider with few steady rides. Heat and altitude, and torque against cadence, each need something new saved from a ride's recording, so build those two on one backfill: fetching older rides from Strava is rate-limited. Weight and energy come last, because they need the rider to log weight more often than a profile change.

### Riders can see whether they are ahead of last season

Draw this season over last season by week: fitness, riding hours, best 5 and 20-minute power and Efficiency Factor on steady rides. Pair each week with the one exactly 52 weeks earlier, and compare today with the same weekday, so a part-finished week is never judged against a full one. Title the chart with the finding ("Fitness is 62, 7 above this point last season"). Say when the rider's history starts too late for a fair comparison, leave gaps where too few rides support a value, and give every value in a table. It reads at 360 px, and an active coach sees it with the athlete's training data consent. Lining the seasons up by weeks to the A race can follow; it needs an A race recorded in both.

### Riders can see how evenly they ride

Chart each ride's Variability Index (normalized power ÷ average power) over time for rides of endurance intensity, with races shown apart. Choose rides by intensity alone: the steady-ride rule already leaves out uneven rides, which are the ones this is meant to show. Say that hills, traffic and group riding raise it too.

### Riders can see their power at the same heart rate

Show the rider's average watts inside fixed heart-rate bands, month by month over 6 to 12 months, so progress reads in plain numbers ("At 140 bpm you went from 195 W to 218 W"). Heart rate lags power, so leave out warm-ups, coasting and short surges. Whole rides don't have to be steady: every ride with power and heart rate can add its usable minutes. Keep indoor and outdoor rides apart, and leave a gap where a month has too little time in a band.

### Riders can see how they produce their power

Plot pedal torque (N·m) against cadence for a ride or a block, split into four quadrants around the rider's threshold power at their usual cadence. Show the share of pedalling time in each. Describe what the rider did, such as high-torque climbing or high-cadence riding; it does not prove a limiter.

### Riders can test their drag area

Let a rider work out their drag area (CdA) from an out-and-back test: the same stretch of road ridden both ways at a steady effort. One direction can't tell drag from wind or a slight slope; two can, because the slope cancels and a steady wind helps one pass as it holds back the other. Find the passes in the recording, let the rider name the position or equipment used on each pair, and compare them with the spread between pairs, so a difference smaller than that spread is never called faster. Say why a pair can't be used (too slow, too windy, traffic, a hill). Don't estimate drag from ordinary rides: without wind data, a trend can't tell a better position from a calm day. Drafting and side winds can't be seen in the data, so the result says it is an estimate.

### Riders can see weight and energy beside recovery

Let the rider add an optional weight to the daily check-in, treated as health data under the same consent. Chart it with W/kg and weekly work in kilojoules, beside HRV, sleep and soreness. Weekly work is energy spent on the bike only, so the chart must not claim to show under-fueling, and it never suggests losing weight.

## Monitoring, invite-only launch and rule review

Start with error and uptime monitoring, because nobody is told today when the app or the scheduler stops. Then open accounts on the deployed site to invited riders. The owner's rule review can ship at any point.

### The owner is told when the app or its jobs stop working

Errors in the backend and the signed-in app are reported to the owner with enough detail to find the cause, and without ride data, messages, health check-ins or tokens. A check from outside the app requests the API's health endpoint and reads the scheduler's heartbeat, and emails the owner when either fails, once per incident until it recovers. The scheduler's own failure emails (roadmap item 104) stay as they are. The error service, the outside check and their settings are documented in one place.

### Invited riders can create an account on the deployed site

Sign-in and sign-up are offered on the deployed site, not only on localhost, to riders whose email is on an invite list the owner manages. The owner can add riders, invite riders who joined the "coming soon" list, and remove an unused invite. Sign-up still verifies the email address. The public pages say accounts are invite-only and let a rider request an invite, in place of "coming soon". Riders who are not invited see the request form, never an error. Events, challenges and the AI coach stay switched off. This needs the monitoring above first.

### The owner can confirm analysis rules without a code change

An admin page lists every analysis rule (the rules in `docs/analysis-rules.md`) with its values in plain words and whether the owner has confirmed it. The owner confirms a rule there, and the confirmation is saved with who confirmed it and when; screens then drop "working estimate" for that rule. Changing a value still means a code change, and a changed value clears its confirmation until the owner confirms it again.

## Signed-in riders can learn the app and their own numbers

Guides in the app walk a new rider through six setup steps: import rides, set FTP and weight, read Today, plan your week, send workouts to a bike computer, and read a ride. Each step ticks off from the rider's own account (Strava connected, FTP confirmed, workouts planned, a device connected), or once the guide is opened. The same page shows the rider's power zones and sweet spot in watts from their FTP, picks up to three public guides from their situation (unconfirmed FTP, deep fatigue, a goal race, their main goal), and groups the public guides into reading tracks with a read count. Read marks are kept on the rider's account, so they follow the rider to every device.

## Public site purpose
A genuinely useful training knowledge base and product site: accurate guides, interactive tools built on the product's own workout model, and honest product explanation. No SEO filler, no fabricated reviews/ratings/user counts, no claims of performance improvement or AdSense approval.

## Voice
Plain, precise, coach-like. Explains the "why" briefly, then shows it. No hype, no "AI-powered".

## Visual authority
Extends the app's existing dark look: background #0c1017, panels #121823/#171e2c, borders #202837/#252e3e, text #f5f7fb / muted #828d9d / #c7cedb, accents green #9cff78 and blue #8ecbff, warm #ffb84d / #ff9f5a for work intervals. Brand mark: ascending interval bars (structured progression), not a lightning bolt or brain.

## Configuration (public site)
- `SITE_URL` / `VITE_SITE_URL`: production origin for canonicals, OG and sitemap.
- `VITE_CONTACT_EMAIL`: public support address.
- `VITE_ADSENSE_CLIENT`: only set once ads are intended; ad slots and the privacy section about advertising render only when set.
