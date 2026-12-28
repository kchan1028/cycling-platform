# Analysis rule values

The power profile, limiter sessions, suggested goals, durability retention and fueling fade run on values the app chose itself. None of them is a published standard, so each screen's "How this is worked out" note says "Working estimate" until the owner confirms that rule. This page records each value and what it does. The values live in one module, [`backend/training/services/analysis_rules.py`](../backend/training/services/analysis_rules.py) (a few, named with their module, live where they are used); change a value there and here in the same change.

## How the owner confirms a rule

The admin page **Analysis rules** (`/admin/rules`, admin accounts only) shows every section below: each value's current setting and what it does, read from this page, beside the value in code. The owner confirms a rule there, or withdraws a confirmation. A confirmation is saved in `training_ruleconfirmation` with who confirmed it, when, and a fingerprint of the rule's values (`RULE_VALUES` in the module lists which values belong to each rule). A rule counts as confirmed only while that fingerprint matches its current values, so changing any of its values in code clears the confirmation, and the page asks the owner to confirm it again. The screens drop the "Working estimate" line for a confirmed rule (`analysis_rules.confirmed`). A value in code that this page doesn't describe is shown on the admin page, but its rule can't be confirmed until a row here says what it does.

Changing a value still means a code change: change it in the module and here, and update the numbers in `test_rule_explanations.py` and the rule's own tests. Adding or removing a value also means adding it to or removing it from the rule's `RULE_VALUES` entry; `test_rule_explanations.py` checks that every value in the module belongs to one rule and that each section's table names exactly that rule's values.

## Power profile (`power_profile`)

Used by `services/power_profile.py`; shown on Performance and the coach's athlete page. `services/rider_profile.py` names the weakest axis on Lab's race demands card with the same rule (`judge_shape`), so it uses these values too.

| Value | Current | What it does |
| --- | --- | --- |
| `PROFILE_REFERENCE_SHAPE` | 5 s 3.9×, 1 min 1.95×, 5 min 1.12×, 20 min 1.0× | Power at each duration as a multiple of 20-minute power for a rider with no clear strength. Each best is divided by the rider's 20-minute best and by this ratio before durations are compared. |
| `PROFILE_MARGIN_PCT` | 10% | A duration this far above the rider's own average is a relative strength; this far below, a relative limiter. |
| `PROFILE_WINDOW_DAYS` | 90 days | The length of each block of the profile (four blocks cover the last 360 days). |
| `PROFILE_MIN_RIDES` | 3 rides | Rides with power a block needs before its shape is judged. |
| `PROFILE_MIN_DURATIONS` | 3 durations | Durations with a best (20 minutes and at least two shorter ones) a block needs before it is judged. |

## Fitness ramp band (`ramp_band`)

Used by `services/season_analysis.py` (`steep_ramp`, This Week's steep-ramp warning) and `services/training_consistency.py`; shown on This Week and in the weekly fitness ramp chart on Training analysis (the rider's and the coach's). The owner suggested about +3 to +7 a week; recorded here as a working estimate.

| Value | Current | What it does |
| --- | --- | --- |
| `RAMP_BAND_LOW` | +3 a week | The bottom of the sustainable band: a week that raises fitness (the 42-day load average) by less is shown below the band, which suits recovery weeks. |
| `RAMP_BAND_HIGH` | +7 a week | The top of the band. A week that raises fitness by more is a steep ramp, at risk of overreaching: This Week warns about it and the ramp chart names the week. |

## Limiter sessions (`limiter_sessions`)

Used by `services/coaching/planner.py` (`limiter_lean`); shown on This Week, the calendars and the power profile's weekly-plan switch.

| Value | Current | What it does |
| --- | --- | --- |
| `LIMITER_SESSION` | 5 s → Sprints, 1 min → Anaerobic, 5 min → VO2max, 20 min → Threshold | The midweek hard session a week leans toward when that duration is the rider's weakest limiter. |
| `LIMITER_OBJECTIVES` | Threshold development, VO2 development, Maintain fitness, Progressive overload | The weeks that lean toward the limiter. Base, rebuilding, first-intensity, recovery and race weeks keep their usual session. |

## Suggested goals (`suggested_goal`)

Used by `services/goal_suggestion.py`; shown in the goal panel on Performance and the coach's athlete page.

| Value | Current | What it does |
| --- | --- | --- |
| `GOAL_MIN_GAIN` | 3% | The smallest gain added to the limiter's best in the last 90 days. The rider's own trend replaces it when the trend gains more. |
| `GOAL_MAX_GAIN` | 10% | The most a suggested goal adds, however steep the trend. |
| `GOAL_WEEKS` | 12 weeks | How far from today the suggested goal is dated, and how far the trend is carried on. |

## Heart-rate zones from a threshold heart rate (`heart_rate_zones`)

Used by `services/rider_heart_rate_zones.py` for a rider who enters a threshold heart rate in Profile; shown there. The five zones feed everything that reads heart-rate zones: time in zones, heart-rate targets in the weekly plan, and the polarization index. Without a threshold the rider's zones come from Strava, or there are none.

| Value | Current | What it does |
| --- | --- | --- |
| `RIDER_HR_ZONE_STARTS` | 81%, 90%, 100%, 106% | Where zones 2, 3, 4 and 5 start, as a share of threshold heart rate. The edges are Joe Friel's cycling zones, as on the public heart rate zone calculator. The grouping into five is the app's own: his zones 3 and 4 become zone 3, so zone 4 starts at threshold as in the plan's sessions, 5a and 5b become zone 4, and 5c becomes zone 5. |

The estimated load of a ride with heart rate and no power uses the threshold the rider entered.

## Polarization index (`polarization`)

Used by `services/weekly_zone_time.py`; shown with the weekly time in each zone on Performance Trends. The formula is from Treff and others (2019); the band mapping onto the app's zones and the minimum hours are the app's own.

| Value | Current | What it does |
| --- | --- | --- |
| `POLARIZATION_POWER_BANDS` | low Z1–Z2 (below 75% FTP), middle Z3–Z4 (75–105%), high Z5–Z6 (105% and up) | Groups the six power zones, from the FTP in force on each ride's day, into the index's three bands. |
| `POLARIZATION_HEART_RATE_BANDS` | low Z1–Z2, middle Z3, high Z4–Z5 | Groups the rider's five heart-rate zones (Strava's, or worked out from their threshold heart rate) into the three bands. Riders with another number of zones get no heart-rate index. |
| Formula | log10(low share ÷ middle share × high share × 100) | The index, with shares as fractions of zoned time in the chosen period. No low or high time gives 0. |
| `POLARIZATION_MIDDLE_FLOOR` | 0.01 (1%) | A middle share of 0 counts as this, so the index stays finite. |
| `POLARIZED_INDEX` | 2.0 | An index above this, with more low than high time and more high than middle, is called polarized. |
| `POLARIZATION_MIN_HOURS` | 3 h | Zoned hours a period needs before its index is shown. |
## RPE drift (`rpe_drift`)

Used by `services/rpe_drift.py`; shown on Training Analysis (the rider's and the coach's view) as "Effort against intensity". Intensity Factor is normalized power divided by the FTP confirmed for the ride's day; only rides with an RPE, measured power and a confirmed FTP count.

| Value | Current | What it does |
| --- | --- | --- |
| `RPE_DRIFT_IF_EDGES` | 0.65, 0.80, 0.95 | Where the Intensity Factor bands start: easy under 0.65, steady 0.65–0.80, hard 0.80–0.95, very hard 0.95 or more. RPE is compared only within a band. |
| `RPE_DRIFT_WINDOW_DAYS` | 21 days | The recent window (about three weeks) whose average RPE is compared, and the span of the rolling line. |
| `RPE_DRIFT_BASELINE_DAYS` | 42 days | The window before the recent one that it is compared with. |
| `RPE_DRIFT_RISE` | 1.0 point | The rise in average RPE (1–10 scale) at the same band that counts as clearly harder; the same fall counts as easier. |
| `RPE_DRIFT_MIN_RIDES` | 3 rides | Rated rides a band needs in each window before the two are compared. |
| `RPE_DRIFT_IF_TOLERANCE` | 0.03 | The most the recent rides' average Intensity Factor may sit above the earlier rides' for a rise to count; beyond it the rides were harder, so the band isn't compared. |

## Aerobic progress (`aerobic_progress`)

Used by `services/aerobic_progress.py`; shown on Training Analysis and the coach's view of it.

| Value | Current | What it does |
| --- | --- | --- |
| `STEADY_MIN_MINUTES` | 45 minutes | A steady endurance ride has at least this much moving time. Power and heart rate must both be measured. |
| `STEADY_INTENSITY_BAND` | 0.55 to 0.80 | Normalized power divided by the FTP in force that day (from the ride's saved power-zone record) must fall in this band. Above it the ride is too hard, below it too easy. |
| `STEADY_MAX_VARIABILITY` | 1.10 | Normalized power divided by average power can be at most this, so only rides with smooth power count. |
| `STEADY_MAX_ABOVE_ENDURANCE` | 25% | At most this share of the ride's power time can be above the endurance zone (tempo or harder). |
| `TREND_MIN_RIDES` | 6 rides | Steady rides in one setting (indoor or outdoor) before the heading names a trend. |
| `TREND_MIN_DAYS` | 56 days | Days between the first and latest of those rides, so the first and latest 28-day averages share no ride. |
| `TREND_CHANGE_PCT` | 3% | A change this large between the first and latest 28-day average Efficiency Factor is named as more or less power at the same heart rate; a smaller one as about the same. |
| `DECOUPLING_GOOD_PCT` | 5% | The reference line on the decoupling chart: below it is usually read as a well-built aerobic base. |

The 28-day rolling average and the 12-month window come from the requirement, not from this rule. Decoupling itself (an hour or more of steady riding after a 10-minute warm-up, `services/aerobic_decoupling.py`) is the ride page's existing calculation.

## Variability Index over time (`variability`)

Used by `services/variability.py`; shown on Training Analysis (the rider's and the coach's view) as "How evenly you ride". Variability Index is normalized power divided by average power. Rides count by intensity alone, in the aerobic progress rule's `STEADY_INTENSITY_BAND` of the FTP confirmed for the ride's day, however uneven they were. Races are shown apart at any intensity and never compared.

| Value | Current | What it does |
| --- | --- | --- |
| `STEADY_INTENSITY_BAND` | 0.55 to 0.80 | Shared with aerobic progress: normalized power divided by the FTP confirmed for the ride's day must fall in this band for a ride to count as endurance. Changing it clears the confirmation of both rules. |
| `VARIABILITY_DAYS` | 365 days | How far back the chart and the comparison go. |
| `VARIABILITY_TYPICAL_RIDES` | 10 rides | The typical value is the median of this many rides in one setting (indoor or outdoor): the chart's line, and the latest rides compared with all the earlier ones. A comparison needs at least this many of each. |
| `VARIABILITY_CHANGE` | 0.03 | A difference this large between the latest and earlier typical values is named as riding more or less evenly; a smaller one as about the same. |

## Block response (`block_response`)

Used by `services/block_response.py`; shown as Training and fitness by week on Training Analysis and the coach's view of it. Efficiency Factor uses the aerobic progress steady-ride rule and its 28-day average, and the high-intensity share the polarization index's high band. The season comparison (`services/season_comparison.py`, This season and last on the same page) uses the same three values.

| Value | Current | What it does |
| --- | --- | --- |
| `BLOCK_RESPONSE_POWER_DAYS` | 28 days | Days back from the end of each week the rolling best 5 and 20-minute power covers. |
| `BLOCK_RESPONSE_MIN_POWER_RIDES` | 3 rides | Rides with a best at that duration in those days before a week's value is shown; with fewer the line has a gap. |
| `BLOCK_RESPONSE_MIN_STEADY_RIDES` | 2 rides | Steady rides in the 28 days up to the end of a week before its Efficiency Factor is shown; with fewer the line has a gap. |

## Durability retention (`durability_retention`)

Used by `services/performance.py` (`_durability_retention`); shown as the monthly line under Power after work on Performance.

| Value | Current | What it does |
| --- | --- | --- |
| `RETENTION_MONTHS` | 12 months | Calendar months, this one included, the monthly retention line covers. |
| `RETENTION_MIN_RIDES` | 2 rides | Rides with a 5 or 20-minute effort after 2,000 kJ a month needs before its share of fresh power is shown; with fewer the month is left blank and keeps its ride count. |

## Repeatability and time to exhaustion (`repeatability`)

Used by `services/repeatability.py` when a ride is analysed; shown on Lab's repeatability card and the coach's athlete page. Each ride's result is saved with the values in force when it was worked out, so a changed value applies to rides analysed after the change.

| Value | Current | What it does |
| --- | --- | --- |
| `MATCH_W_PRIME_DROP` | 20% of W′ | A stretch above critical power that drains W′ balance by this much is a hard effort. |
| `MATCH_CP_SHARE` | 150% of critical power | A stretch that averages this much over its time above critical power is also a hard effort... |
| `MATCH_MIN_SECONDS` | 10 seconds | ...when it lasts at least this long above critical power, so a single spike doesn't count. |
| `MATCH_MIN_GAP_SECONDS` | 30 seconds | Time at or below critical power (or a gap in the recording) that ends one effort; easing off for less keeps it one effort. |
| `FADE_EFFORT` | 5th effort | Fade compares the average power of the first hard effort with this one. |
| `TTE_SHARE` | 95% | Time to exhaustion is the longest stretch at or above this share of the FTP in force that day (critical power when there is none). |
| `TTE_MAX_DIP_SECONDS` | 10 seconds | Dips below that power this long or shorter don't end the stretch. |
| `TTE_MIN_MINUTES` | 5 minutes | Shorter stretches aren't charted. |
| `REPEATABILITY_DAYS` | 365 days | The days the card charts and the backfill fills in. |
| `REPEATABILITY_RECENT_DAYS` | 42 days | The latest days the card's titles compare with the rest of the season. |

## Power at the same heart rate (`power_at_heart_rate`)

Used by `services/power_at_heart_rate.py`; shown on Training Analysis and the coach's view of it. The first five values apply when a ride is analysed and its watts at each heart rate are saved, so changing one applies to rides analysed after the change. On ten of the owner's rides, a minute's average power sat within about 22 W of the overall trend against heart rate under these values, against 45 W with every minute after the warm-up counted. A lower surge cutoff (1.5 times) dropped up to half the minutes for no clear gain.

| Value | Current | What it does |
| --- | --- | --- |
| `HR_POWER_WARMUP_MINUTES` | 10 minutes | The start of each ride that doesn't count, while heart rate is still rising to match the effort. The first minutes after it still use the power just before them. |
| `HR_POWER_WINDOW_MINUTES` | 3 minutes | Heart rate follows power late, so each minute's heart rate is paired with the average power of this many minutes: itself and those just before it. |
| `HR_POWER_MAX_COASTING_SECONDS` | 15 seconds | A minute doesn't count when the rider coasted (0 W) for longer than this in those minutes. |
| `HR_POWER_SURGE_SHARE` | 2 times | A minute doesn't count either when power surged in those minutes: a short stretch averaged more than this multiple of their average power, which heart rate doesn't show... |
| `HR_POWER_SURGE_SECONDS` | 5 seconds | ...over any stretch this long. |
| `HR_POWER_BAND_BPM` | 10 bpm | The width of a heart-rate band: the 140 bpm band is 135 to 144. |
| `HR_POWER_MIN_MINUTES` | 20 minutes | Time a month needs in a band before its average watts are shown; with less the line has a gap. |
| `HR_POWER_MIN_RIDES` | 2 rides | Rides that time has to come from, so one unusual day can't set a month. |
| `HR_POWER_CHANGE_PCT` | 5% | A change this large between the first and latest month is named as more or less power; a smaller one as about the same. |
| `HR_POWER_MONTHS` | 12 months | Calendar months, this one included, that the chart covers and the backfill fills in. |
| `power_at_heart_rate.MIN_RECORDED_SECONDS` | 55 seconds | The part of a minute that must be recorded for it to count. |
| `power_at_heart_rate.BPM_RANGE` | 40 to 230 bpm | Heart rates outside this range are read as sensor errors. |

## Fueling and late-ride fade (`fueling_fade`)

Used by `services/fueling_fade.py`; shown in the Fueling card on Lab.

| Value | Current | What it does |
| --- | --- | --- |
| `FUELING_MIN_RIDES_PER_SIDE` | 4 rides | Logged long rides each side of the carbohydrate split (at or above it, and below it) before the two sides' average decoupling, or power after 2,000 kJ, is compared. With fewer, or when too many rides were logged at one amount to split, the card says there are too few rides to see a pattern. |
| `FUELING_FADE_SECONDS` | 20 minutes | The effort whose best power after 2,000 kJ, as a share of that month's best fresh power for the same length, measures late-ride fade. It is one of the durability retention durations and uses that rule's share. |

The 90-minute minimum ride length comes from the requirement, and the 12-month window is `RETENTION_MONTHS`. The split is the whole grams an hour that divides the rides most evenly. Decoupling is the per-ride value saved for aerobic progress.

## Torque and cadence (`pedal_quadrants`)

Used by `services/pedal_quadrants.py`; shown on Training Analysis and on each ride's page. Pedalling time is split into four by two lines that cross at threshold power ridden at the rider's usual cadence: the torque that takes, and that cadence.

| Value | Current | What it does |
| --- | --- | --- |
| `QUADRANT_CADENCE_DAYS` | 90 days | The usual cadence is the middle value, by time, of all pedalling in this many days up to the ride, or up to today for a block. |
| `QUADRANT_CADENCE_MIN_RIDES` | 5 rides | Rides with power and cadence needed in those days. With fewer, no split is shown, so a ride is never judged only against itself. |

Threshold power is the FTP confirmed for the ride's day, or for today for a block of weeks. Torque is power divided by pedalling speed. Coasting doesn't count.

## Heat and altitude (`ride_environment`)

Used by `services/ride_environment.py`; shown in the Environment card on Lab. Outdoor rides are split into warmer and cooler, and into higher and lower, and each side's average power at the same heart rate, and Efficiency Factor, is compared.

| Value | Current | What it does |
| --- | --- | --- |
| `ENVIRONMENT_DAYS` | 365 days | How far back outdoor rides are compared. |
| `ENVIRONMENT_MIN_MINUTES` | 10 minutes | Minutes a ride needs in the compared heart-rate band for its power there to count. The band is the one most rides reach this in. |
| `ENVIRONMENT_MIN_RIDES_PER_SIDE` | 5 rides | Rides needed on each side of the split. With fewer, the card says there are too few rides to compare. |
| `ENVIRONMENT_MIN_TEMPERATURE_GAP` | 5 °C | How far apart the two sides' average temperatures must be. When no split gets there, the card says the rides were at much the same temperature. |
| `ENVIRONMENT_MIN_ALTITUDE_GAP` | 300 m | The same for the two sides' average altitudes. |
| `ENVIRONMENT_CHANGE_PCT` | 3% | A difference this large between the sides is named; a smaller one is called about the same. |

The split is the one that divides the rides most evenly. Which minutes count, and the 10 bpm bands, come from power at the same heart rate; Efficiency Factor counts only rides that pass the aerobic progress steady-ride rule. Indoor rides are left out.

## Out-and-back drag test (`drag_test`)

Used by `services/drag_test.py` and `services/drag_results.py`. The same road ridden both ways gives a drag area (CdA): the slope cancels between the two passes, and a steady wind along the road is solved from the difference between them.

| Value | Current | What it does |
| --- | --- | --- |
| `DRAG_MIN_PASS_METRES` | 800 m | How much of the same road each pass must cover, both ways, by the ride's recorded distance. |
| `DRAG_MAX_PASS_METRES` | 5,000 m | The most of the road used, by the ride's recorded distance; anything further from the turn is left out, so a longer road is never refused. |
| `DRAG_TURN_METRES` | 150 m | Road left out each side of a turn, and at the far end of the road both passes share, where the rider brakes and speeds up. |
| `DRAG_MAX_TURN_SECONDS` | 300 seconds | The longest stop between the two passes. After more, the wind may have changed. |
| `DRAG_MIN_SPEED_KMH` | 25 km/h | The average speed each pass needs, so that air drag is most of the work. |
| `DRAG_MAX_COASTING_SHARE` | 5% | A pass can't be used when more of it than this was coasted. |
| `DRAG_SLOWEST_SHARE` | 60% | A pass can't be used when its speed fell below this share of its average, as when braking for traffic, or its average is below this share of its top speed. |
| `DRAG_MAX_GRADE_PCT` | 2% | The steepest average gradient a result is given for. |
| `DRAG_MAX_WIND_MS` | 4 m/s (14 km/h) | The strongest wind along the road a result is given for. |
| `DRAG_MIN_STRAIGHT_SHARE` | 80% | How straight each pass must be: the distance between its ends, as a share of its length. A steady bend of about 130° in all is the most this allows. On a bending road the wind along it changes with the heading, so the result is less exact: in a 4 m/s wind, a side wind alone can put a straight road up to 8% out, and at this limit the bends can add 3 points more. In a 1 m/s wind it is under 1% in all. Positions compared were ridden on the same road and day, so they share most of that error. |
| `DRAG_MIN_PAIRS` | 2 pairs | Usable out-and-back pairs each position needs before two positions are compared. |
| `DRAG_CHANGE_PCT` | 2% | The smallest difference between positions worth naming. It must also be larger than the spread between pairs would give by chance 1 time in 20 (Student's t), so a position with uneven pairs needs more of them. |

The lengths of both passes, each by its speeds, its GPS track and its recorded distance, must also all agree within 5%, so a wheel sensor set to the wrong size isn't believed. The rest is physics, shared with race pacing: 97.5% drivetrain efficiency, and air density from the ride's altitude and, when recorded, its temperature. A side wind and drafting can't be detected, so the result is an estimate for that day's road and air.

## Interval execution (`interval_execution`)

Used by `services/interval_execution.py`; shown in the Interval execution card on Lab. Each key session's time in target is its saved interval result (`services/interval_results.py`), worked out when its ride is analysed.

| Value | Current | What it does |
| --- | --- | --- |
| `INTERVAL_EXECUTION_DAYS` | 365 days | The days of key sessions the card charts and the backfill works interval results out for. |
| `INTERVAL_EXECUTION_RECENT_DAYS` | 42 days | The latest days the card's title compares with the rest of the season, each session weighted by its time against target. |
| `interval_results.MIN_WORK_COVERAGE` | 75% | A session counts only with this share of its planned work time recorded against a target. Block review and the FTP check use the same rule. |
| `interval_results.MIN_WORK_SECONDS` | 60 seconds | A session also needs at least this much work time recorded against a target before it counts. |

Key sessions are the plan's hard sessions and the rider's own workouts planned at `MANUAL_HARD_INTENSITY` (88% of FTP) or harder, as in block review.
