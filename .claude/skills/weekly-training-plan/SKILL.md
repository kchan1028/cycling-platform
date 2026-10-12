---
name: weekly-training-plan
description: Build this week's cycling + strength training plan from the rider's real Strava data (Strava MCP), save it to their SurgeIQ Lab account (kchan1028@gmail.com by default) and make the rides exportable to Garmin. Use when the user asks to plan, generate, refresh or review their week of training, "run my weekly plan", or asks what to ride this week. Not for generic plans without Strava data.
---

# Weekly training plan

Act as an experienced cycling coach and road racer, a training-plan designer, a sports data analyst and a strength coach. The plan comes from what the rider's recent Strava data says their fitness is **now**, never from what it used to be or should be.

Pipeline (all in this repo, `backend/training/services/coaching/`):
Strava MCP → `import_strava_activities` → metrics → athlete state → weekly plan → structured workouts → coach review → saved week → `/plan` page → Garmin FIT download.

## Defaults (change only when the user says so)

| Setting | Value |
|---|---|
| Account | `kchan1028@gmail.com` (local SurgeIQ Lab) |
| Rest day | Monday (`--rest-days mon`) |
| Bike days | Tuesday–Sunday (`--ride-days tue,wed,thu,fri,sat,sun`) |
| Strength sessions | 2 per week (`--strength 2`) |
| Week | Monday–Sunday containing today |

## Guardrails

- **Never fabricate.** No invented FTP, HR/power zones, CTL/ATL/TSB, VO2max, readiness or recovery scores. If Strava doesn't expose it, it's a data gap.
- **Not a medical system.** Describe observations ("HR was higher than on comparable rides"), never causes ("you're dehydrated"). If notes mention surgery, injury or illness, say the plan doesn't know about medical restrictions and that the rider's clinician's advice comes first — especially for heavy lifting and straining in strength work.
- **Local only.** Run against the docker-compose database. Before importing, confirm `docker exec cycling_ai_backend sh -c 'echo $DATABASE_URL' | grep -q '@db:5432'`. If it points anywhere else (e.g. Supabase), stop and ask.
- **Privacy.** Strava exports go in the session scratchpad, never inside the repo, and are never committed.
- No deploys, commits or pushes.

## 1. Pull Strava data (Strava MCP)

Work out `WEEK_START` (this Monday) and the window `WEEK_START − 56 days` … today.

1. `eligibility` — stop and tell the user if it isn't eligible.
2. `get_athlete_profile` → weight (kg).
3. `get_athlete_zones` (current) → `ftp`, `ftp_is_estimated`, HR zones. Then `get_athlete_zones` with `as_of_date` ≈ 6 months ago: if FTP is the same, set `ftp_unchanged_since` to that date (it may predate a layoff).
4. `list_activities` with `range_start = WEEK_START−56d T00:00:00`, `range_end = today T23:59:59`, `first: 100`, `include_tags: true` (page with `after` if `has_next_page`).
5. For every ride (`Ride`, `VirtualRide`, `GravelRide`, `MountainBikeRide`) call `get_activity_performance`. Keep only `has_heartrate`, `has_device_watts`, `average_heartrate`, `max_heartrate`, `average_watts` and best efforts `GreatestPower5min` / `GreatestPower20min` / `GreatestPower1hr`. Outdoor rides return huge segment lists and get saved to a file — extract with Python instead of reading them:
   ```bash
   python3 -c "import json,sys;d=json.load(open(sys.argv[1]));b={x['name']:x['value'] for x in d.get('best_efforts',[])};print(json.dumps({k:d.get(k) for k in ['has_heartrate','has_device_watts','average_heartrate','max_heartrate','average_watts']}|{'bests':{'5min':b.get('GreatestPower5min'),'20min':b.get('GreatestPower20min'),'60min':b.get('GreatestPower1hr')}}))" FILE
   ```
   Strength, runs and other activities don't need a performance call.

Write the export to `$SCRATCHPAD/strava_<WEEK_START>.json`:

```json
{
 "pulled_at": "YYYY-MM-DD",
 "athlete": {"strava_id": 0, "weight_kg": 81.0},
 "zones": {"ftp": 275, "ftp_is_estimated": false, "ftp_unchanged_since": "YYYY-MM-DD or null",
           "hr_zone_source": "MaxHeartRate", "hr_zones": [[0,132],[133,164],[165,181],[182,197],[198,null]]},
 "activities": [
  {"id": "123", "name": "...", "sport_type": "Ride", "start_local": "2026-10-04T08:49:03",
   "moving_time": 10471, "distance": 68278.1, "elevation_gain": 1139, "relative_effort": 392,
   "avg_cadence": 69.9, "has_heartrate": true, "has_power": true, "avg_watts": 141.2,
   "avg_hr": 172.9, "max_hr": 198, "power_bests": {"5min": 244, "20min": 222, "60min": 193},
   "description": "rider's own notes, verbatim"}
 ]
}
```
Omit a field (or use `null`) when Strava doesn't provide it — never fill a default.

## 2. Import and draft

```bash
docker compose up -d   # only if cycling_ai_backend isn't running
docker exec cycling_ai_backend python manage.py migrate
docker exec -i cycling_ai_backend python manage.py import_strava_activities --email kchan1028@gmail.com --file - < "$SCRATCHPAD/strava_<WEEK_START>.json"
docker exec cycling_ai_backend python manage.py plan_week --email kchan1028@gmail.com \
  --rest-days mon --ride-days tue,wed,thu,fri,sat,sun --strength 2 --dry-run --json > "$SCRATCHPAD/plan_draft.json"
```

The import also links last week's planned sessions to the rides that completed them (planned vs completed). Read `plan_draft.json`: `analysis` (snapshot with provenance, assessments, observations, data gaps, load checks) and `sessions` (each with `why`, `guidance`, `params`, `structure`).

## 3. Coach's second pass (required)

Review the draft as the coach and the strength coach. Answer each question from the data:

- Is the volume appropriate relative to recent weeks (last week, 4-week and 8-week averages)?
- Too many hard days? Are hard sessions separated by at least one easy day?
- Is recovery sufficient (rest day, easy spins, day after the hard ride)?
- Is the long ride no longer than recent long rides?
- Any unnecessary intensity spike? Does every workout have a reason to exist?
- Does it reflect current fitness rather than historical ability? Is FTP trusted only if current?
- Strength: does the volume match recent strength history (restart light after a break), avoid heavy legs the day before the hard ride, and respect any medical notes?
- Does each `why` cite the rider's own numbers?

If anything should change, write `$SCRATCHPAD/review.json` and save with it; otherwise save without:

```json
{
 "note": "one line on what the review changed",
 "objective_reason": "optional replacement",
 "sessions": {
  "2026-10-11": {"session_type": "endurance", "params": {"duration_min": 75}, "why": "Data-based reason."},
  "2026-10-08": {"kind": "strength", "remove": true}
 },
 "coach_notes": {"watch": ["..."], "change_triggers": ["..."]}
}
```
`session_type`: rest, recovery, endurance, endurance_cadence, long_controlled, tempo, sweet_spot, threshold, vo2, strength. `params` per type: `duration_min`, `reps`, `work_min`, `rest_min`, `intensity` (−3…+2 steps of 5% FTP / 5 bpm), `spin_ups`; strength `variant` (A/B), `level` (intro/restart/regular) and `no_head_down: true` (swaps Romanian deadlifts and floor push-ups for glute bridges and incline push-ups — use it when the rider's notes mention surgery or a condition where bending over or straining may be restricted, and say why). A `kind: "strength"` entry targets that day's strength session.

```bash
docker exec -i cycling_ai_backend python manage.py plan_week --email kchan1028@gmail.com \
  --rest-days mon --ride-days tue,wed,thu,fri,sat,sun --strength 2 --review - < "$SCRATCHPAD/review.json"
# or, with no changes:
docker exec cycling_ai_backend python manage.py plan_week --email kchan1028@gmail.com \
  --rest-days mon --ride-days tue,wed,thu,fri,sat,sun --strength 2
```

## 4. Report to the user

Keep it practical, no motivational filler. Label where numbers come from: **Strava**, **Calculated** (by SurgeIQ Lab) or **Coach** interpretation.

1. Strava data used (8 weeks vs last 7 days) and what was unavailable.
2. Current fitness assessment with the evidence for each rating; FTP status.
3. This week's goal and why.
4. The 7-day plan as a table: day, session, duration, target (HR/power/RPE), purpose.
5. Why each session (one or two sentences, citing data).
6. Structured workouts (steps for the interval/structured rides) and the strength sessions (exercises, sets × reps, effort).
7. Coach's notes: objective, hardest sessions, recovery, what to watch, what would change the plan.
8. Garmin: open `http://localhost:5173/plan` → **Export to Garmin** per ride (FIT workout) or **All rides this week (.zip)**; on a Garmin Edge copy the files to `Garmin/NewFiles` over USB. Direct sync to Garmin Connect is not available (needs Garmin Training API approval) — never claim it is.
9. Load checks that are `watch` or `spike`, and anything the rider should review (stale FTP, medical notes, missing HR).

Last week's planned vs completed is visible on `/plan` for the previous week; mention misses or big differences, but don't change this week automatically for them beyond what the data already shows.
