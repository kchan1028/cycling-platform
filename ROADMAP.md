# SurgeIQ Lab roadmap

The proposed order starts with the rider’s week and device handoff, then brings the same review workflow to coaches. See the [product requirements](PRODUCT.md#competitive-product-gaps) for acceptance criteria and the [feature inventory](FEATURE.md) for the current baseline.

| Order | Status | Increment | Requirement |
| --- | --- | --- | --- |
| 1 | Done | Show scheduled workouts in This Week. Let riders review and apply suggested changes when a ride changes or gets missed. | [Weekly planning](PRODUCT.md#riders-can-reconcile-the-week-they-planned-with-the-week-they-rode) |
| 2 | In progress | Expose provider send and retry status (done: calendar badges and edit-aware Wahoo status). Verify configured Wahoo send, edit, and removal on an actual device. | [Device delivery](PRODUCT.md#riders-can-see-how-they-executed-a-workout-and-where-it-was-sent) |
| 3 | In progress | Riders can correct matches and compare FIT or Strava samples with timed workout steps. Wahoo imports recent completed rides with duplicate detection. Confirm live Wahoo access and assess Garmin Activity API access. | [Ride analysis](PRODUCT.md#riders-can-see-how-they-executed-a-workout-and-where-it-was-sent) |
| 4 | Done | Roster adherence review, ride feedback, and bulk plan assignment with a publish preview. | [Coaching](PRODUCT.md#coaches-can-review-a-roster-and-reuse-plans-without-losing-athlete-edits) |
| 5 | Done | Tie goal events and season blocks to weekly targets. | [Season planning](PRODUCT.md#riders-can-reconcile-the-week-they-planned-with-the-week-they-rode) |
| 6 | Done | Replace the fixed example values on the Performance and Lab pages with the rider's own numbers, or say what data is missing. | [Real numbers](PRODUCT.md#every-number-on-an-analysis-page-comes-from-the-riders-own-data) |
| 7 | Done | Durability: best 5, 20 and 60-minute power after 1,000, 2,000 and 3,000 kJ, and aerobic decoupling on long rides. | [Durability](PRODUCT.md#coaches-can-see-how-a-riders-power-holds-up-late-in-a-ride-durability) |
| 8 | Done | Fit CP and W′ for each rider and chart fitness, fatigue and form over the season for riders and coaches. | [CP and W′](PRODUCT.md#each-rider-has-a-critical-power-and-w-fitted-to-their-own-efforts) · [Load](PRODUCT.md#riders-and-coaches-can-see-fitness-fatigue-and-form) |
| 9 | Done | Several races ranked A, B or C, including stage races, driving season blocks and tapers. Calendar races carry a rank and a last day; the weekly plan builds toward the next A race (the Profile date when there is none), a B race tapers its own week, and C races change nothing. | [Race calendar](PRODUCT.md#riders-can-plan-a-season-with-several-ranked-races) |
| 10 | Done | Daily check-in, coach flags, and illness or injury pauses with a graded return. Riders log resting heart rate, HRV, sleep, soreness and well, sick or injured on Today; the coach roster flags sustained changes; a sick or injured check-in pauses the plan (a recovery week, and This Week offers to turn its generated hard sessions into recovery rides), and a well check-in starts a two-week return with easy sessions based on the previous week's volume. | [Wellness](PRODUCT.md#coaches-can-see-how-the-rider-feels-not-only-what-they-rode) |
| 11 | Done | Power curve comparing the last 90 days with the 90 before, with new bests linked to their rides. | [Progress](PRODUCT.md#riders-can-see-whether-they-are-getting-fitter) |
| 12 | Done | Ride pages show new bests, near misses, time in power and heart-rate zones, and how the ride compares with the rider’s usual rides. | [New bests](PRODUCT.md#riders-see-when-a-ride-set-a-new-best) · [Ride page](PRODUCT.md#the-ride-page-says-what-the-ride-did) |
| 13 | Done | Weekly hours by intensity against the plan, on This Week and Trends. | [Progress](PRODUCT.md#riders-can-see-whether-they-are-getting-fitter) |
| 14 | Done | Coaches open an athlete's ride page, read-only, from the roster and feedback list. | [Ride page](PRODUCT.md#the-ride-page-says-what-the-ride-did) |
| 15 | Done | Monthly recap the rider can share. | [Later ride-data work](PRODUCT.md#later-ride-data-work) |
| 16 | Done | A carbohydrate target in grams an hour, and in total, on every planned ride of an hour or more, on This Week and Calendar. | [Fueling](PRODUCT.md#every-planned-ride-has-a-carbohydrate-target) |
| 17 | Done | Strength sessions, recorded and planned, count in the season's fitness, fatigue and form and in the monthly recap's fitness. | [Strength load](PRODUCT.md#strength-sessions-count-in-fitness-and-fatigue) |
| 18 | Done | Race results (place, field size, note) on calendar races, with race efforts against the rider's 90-day bests; coaches read them. | [Race results](PRODUCT.md#riders-record-race-results-and-see-the-power-they-raced-at) |
