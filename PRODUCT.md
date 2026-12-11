# SurgeIQ Lab — Product context

## What it is
A structured-training web app for endurance cyclists and their coaches. Athletes and coaches build workouts from structured steps (warmup, work, recovery, repeat blocks, cooldown) with %FTP, watts, heart-rate or cadence targets; organise them into multi-week training plans; schedule them on a calendar; and download them as FIT Workout files for bike computers (plus .ZWO/.ERG for trainer apps). Coaches assign plans to athletes as drafts, then publish. Rides can be imported from Strava.

## Who it's for
- Self-coached cyclists who want their plan as executable, structured workouts.
- Coaches who author plans once and assign them to a roster.

## What it is not (today)
- Not an AI coach (that feature is disabled; don't market it).
- Workouts can be sent to Garmin Connect (Training API); no direct Wahoo sync yet (needs developer-program approval).
- Rides are imported from Strava or uploaded as .FIT files; there is no ride import from Garmin or Wahoo.
- No running pace targets; strength sessions are scheduled with notes and RPE only.
- Events and Challenges are disabled.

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
