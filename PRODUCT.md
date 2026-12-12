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

The Lab page must not show fixed example values as if they were the rider's. Each metric is calculated from the rider's imported rides, or the page says what data is missing. A coach who finds one invented number stops trusting the rest.

### Coaches can see how a rider's power holds up late in a ride (durability)

For rides with power, show the best 5, 20 and 60-minute power after 1,000, 2,000 and 3,000 kJ of work, and compare each with the rider's fresh best over the same window. Show aerobic decoupling (heart rate drift against power) for long steady rides. Races are decided after hours of work, so fresh power alone misjudges a rider.

### Each rider has a critical power and W′ fitted to their own efforts

Fit critical power (CP) and W′ to each rider's best efforts over the last 90 days, record how they change, and say when there are too few maximal efforts to trust the fit. Show W′ balance on races and interval sessions.

### Riders and coaches can see fitness, fatigue and form

Calculate training load from imported power (and heart rate when power is missing), then chronic load (fitness), acute load (fatigue) and their difference (form), with a projected form value on the goal race day.

### Riders can plan a season with several ranked races

Let riders add many races ranked A, B or C, including stage races that span several days. Season blocks build toward A races, B races get a short taper and C races none.

### Coaches can see how the rider feels, not only what they rode

Let riders log a short daily check-in (resting heart rate, HRV, sleep, soreness, illness). Flag sustained changes to the coach. When a rider marks themselves sick or injured, pause the plan and propose a graded return.

### Later pro-coaching work

Scheduled fitness tests with coach-approved zone updates, race results and race-power review, heat and altitude camp blocks, carbohydrate-per-hour targets for each session, strength work counted in weekly load, and team-wide comparison and reports.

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
