# Analysis rule values

The power profile, limiter sessions, suggested goals, durability retention and fueling fade run on values the app chose itself. None of them is a published standard, and the owner has not confirmed any yet, so each screen's "How this is worked out" note says "Working estimate". This page records each value and whether the owner has confirmed it. The values live in one module, [`backend/training/services/analysis_rules.py`](../backend/training/services/analysis_rules.py); change a value there and here in the same change.

When the owner confirms a rule's values, set its entry in `OWNER_CONFIRMED` in that module to `True` and replace "not yet" below with the date. The screens then drop the "Working estimate" line for that rule. If the owner changes a value instead, change it in the module and here, and update the numbers in `test_rule_explanations.py` and the rule's own tests.

## Power profile (`power_profile`)

Used by `services/power_profile.py`; shown on Performance and the coach's athlete page. `services/rider_profile.py` names the weakest axis on Lab's race demands card with the same rule (`judge_shape`), so it uses these values too.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `PROFILE_REFERENCE_SHAPE` | 5 s 3.9×, 1 min 1.95×, 5 min 1.12×, 20 min 1.0× | Power at each duration as a multiple of 20-minute power for a rider with no clear strength. Each best is divided by the rider's 20-minute best and by this ratio before durations are compared. | not yet |
| `PROFILE_MARGIN_PCT` | 10% | A duration this far above the rider's own average is a relative strength; this far below, a relative limiter. | not yet |
| `PROFILE_WINDOW_DAYS` | 90 days | The length of each block of the profile (four blocks cover the last 360 days). | not yet |
| `PROFILE_MIN_RIDES` | 3 rides | Rides with power a block needs before its shape is judged. | not yet |
| `PROFILE_MIN_DURATIONS` | 3 durations | Durations with a best (20 minutes and at least two shorter ones) a block needs before it is judged. | not yet |

## Fitness ramp band (`ramp_band`)

Used by `services/season_analysis.py` (`steep_ramp`, This Week's steep-ramp warning) and `services/training_consistency.py`; shown on This Week and in the weekly fitness ramp chart on Training analysis (the rider's and the coach's). The owner suggested about +3 to +7 a week; recorded here as a working estimate.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `RAMP_BAND_LOW` | +3 a week | The bottom of the sustainable band: a week that raises fitness (the 42-day load average) by less is shown below the band, which suits recovery weeks. | not yet |
| `RAMP_BAND_HIGH` | +7 a week | The top of the band. A week that raises fitness by more is a steep ramp, at risk of overreaching: This Week warns about it and the ramp chart names the week. | not yet |

## Limiter sessions (`limiter_sessions`)

Used by `services/coaching/planner.py` (`limiter_lean`); shown on This Week, the calendars and the power profile's weekly-plan switch.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `LIMITER_SESSION` | 5 s → Sprints, 1 min → Anaerobic, 5 min → VO2max, 20 min → Threshold | The midweek hard session a week leans toward when that duration is the rider's weakest limiter. | not yet |
| `LIMITER_OBJECTIVES` | Threshold development, VO2 development, Maintain fitness, Progressive overload | The weeks that lean toward the limiter. Base, rebuilding, first-intensity, recovery and race weeks keep their usual session. | not yet |

## Suggested goals (`suggested_goal`)

Used by `services/goal_suggestion.py`; shown in the goal panel on Performance and the coach's athlete page.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `GOAL_MIN_GAIN` | 3% | The smallest gain added to the limiter's best in the last 90 days. The rider's own trend replaces it when the trend gains more. | not yet |
| `GOAL_MAX_GAIN` | 10% | The most a suggested goal adds, however steep the trend. | not yet |
| `GOAL_WEEKS` | 12 weeks | How far from today the suggested goal is dated, and how far the trend is carried on. | not yet |

## Polarization index (`polarization`)

Used by `services/weekly_zone_time.py`; shown with the weekly time in each zone on Performance Trends. The formula is from Treff and others (2019); the band mapping onto the app's zones and the minimum hours are the app's own.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `POLARIZATION_POWER_BANDS` | low Z1–Z2 (below 75% FTP), middle Z3–Z4 (75–105%), high Z5–Z6 (105% and up) | Groups the six power zones, from the FTP in force on each ride's day, into the index's three bands. | not yet |
| `POLARIZATION_HEART_RATE_BANDS` | low Z1–Z2, middle Z3, high Z4–Z5 | Groups Strava's five heart-rate zones into the three bands. Riders with another number of zones get no heart-rate index. | not yet |
| Formula | log10(low share ÷ middle share × high share × 100) | The index, with shares as fractions of zoned time in the chosen period. No low or high time gives 0. | not yet |
| `POLARIZATION_MIDDLE_FLOOR` | 0.01 (1%) | A middle share of 0 counts as this, so the index stays finite. | not yet |
| `POLARIZED_INDEX` | 2.0 | An index above this, with more low than high time and more high than middle, is called polarized. | not yet |
| `POLARIZATION_MIN_HOURS` | 3 h | Zoned hours a period needs before its index is shown. | not yet |
## RPE drift (`rpe_drift`)

Used by `services/rpe_drift.py`; shown on Training Analysis (the rider's and the coach's view) as "Effort against intensity". Intensity Factor is normalized power divided by the FTP confirmed for the ride's day; only rides with an RPE, measured power and a confirmed FTP count.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `RPE_DRIFT_IF_EDGES` | 0.65, 0.80, 0.95 | Where the Intensity Factor bands start: easy under 0.65, steady 0.65–0.80, hard 0.80–0.95, very hard 0.95 or more. RPE is compared only within a band. | not yet |
| `RPE_DRIFT_WINDOW_DAYS` | 21 days | The recent window (about three weeks) whose average RPE is compared, and the span of the rolling line. | not yet |
| `RPE_DRIFT_BASELINE_DAYS` | 42 days | The window before the recent one that it is compared with. | not yet |
| `RPE_DRIFT_RISE` | 1.0 point | The rise in average RPE (1–10 scale) at the same band that counts as clearly harder; the same fall counts as easier. | not yet |
| `RPE_DRIFT_MIN_RIDES` | 2 rides | Rated rides a band needs in each window before the two are compared. | not yet |
| `RPE_DRIFT_IF_TOLERANCE` | 0.03 | The most the recent rides' average Intensity Factor may sit above the earlier rides' for a rise to count; beyond it the rides were harder, so the band isn't compared. | not yet |

## Aerobic progress (`aerobic_progress`)
Used by `services/aerobic_progress.py`; shown on Training Analysis and the coach's view of it.
| `STEADY_MIN_MINUTES` | 45 minutes | A steady endurance ride has at least this much moving time. Power and heart rate must both be measured. | not yet |
| `STEADY_INTENSITY_BAND` | 0.55 to 0.80 | Normalized power divided by the FTP in force that day (from the ride's saved power-zone record) must fall in this band. Above it the ride is too hard, below it too easy. | not yet |
| `STEADY_MAX_VARIABILITY` | 1.10 | Normalized power divided by average power can be at most this, so only rides with smooth power count. | not yet |
| `STEADY_MAX_ABOVE_ENDURANCE` | 25% | At most this share of the ride's power time can be above the endurance zone (tempo or harder). | not yet |
| `TREND_MIN_RIDES` | 6 rides | Steady rides in one setting (indoor or outdoor) before the heading names a trend. | not yet |
| `TREND_MIN_DAYS` | 56 days | Days between the first and latest of those rides, so the first and latest 28-day averages share no ride. | not yet |
| `TREND_CHANGE_PCT` | 2% | A change this large between the first and latest 28-day average Efficiency Factor is named as more or less power at the same heart rate; a smaller one as about the same. | not yet |
| `DECOUPLING_GOOD_PCT` | 5% | The reference line on the decoupling chart: below it is usually read as a well-built aerobic base. | not yet |
The 28-day rolling average and the 12-month window come from the requirement, not from this rule. Decoupling itself (an hour or more of steady riding after a 10-minute warm-up, `services/aerobic_decoupling.py`) is the ride page's existing calculation.
## Block response (`block_response`)

Used by `services/block_response.py`; shown as Training and fitness by week on Training Analysis and the coach's view of it. Efficiency Factor uses the aerobic progress steady-ride rule and its 28-day average, and the high-intensity share the polarization index's high band.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `BLOCK_RESPONSE_POWER_DAYS` | 28 days | Days back from the end of each week the rolling best 5 and 20-minute power covers. | not yet |
| `BLOCK_RESPONSE_MIN_POWER_RIDES` | 3 rides | Rides with a best at that duration in those days before a week's value is shown; with fewer the line has a gap. | not yet |
| `BLOCK_RESPONSE_MIN_STEADY_RIDES` | 2 rides | Steady rides in the 28 days up to the end of a week before its Efficiency Factor is shown; with fewer the line has a gap. | not yet |

## Durability retention (`durability_retention`)

Used by `services/performance.py` (`_durability_retention`); shown as the monthly line under Power after work on Performance.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `RETENTION_MONTHS` | 12 months | Calendar months, this one included, the monthly retention line covers. | not yet |
| `RETENTION_MIN_RIDES` | 2 rides | Rides with a 5 or 20-minute effort after 2,000 kJ a month needs before its share of fresh power is shown; with fewer the month is left blank and keeps its ride count. | not yet |

## Repeatability and time to exhaustion (`repeatability`)

Used by `services/repeatability.py` when a ride is analysed; shown on Lab's repeatability card and the coach's athlete page. Each ride's result is saved with the values in force when it was worked out, so a changed value applies to rides analysed after the change.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `MATCH_W_PRIME_DROP` | 20% of W′ | A stretch above critical power that drains W′ balance by this much is a hard effort. | not yet |
| `MATCH_CP_SHARE` | 150% of critical power | A stretch that averages this much over its time above critical power is also a hard effort... | not yet |
| `MATCH_MIN_SECONDS` | 5 seconds | ...when it lasts at least this long above critical power, so a single spike doesn't count. | not yet |
| `MATCH_MIN_GAP_SECONDS` | 30 seconds | Time at or below critical power (or a gap in the recording) that ends one effort; easing off for less keeps it one effort. | not yet |
| `FADE_EFFORT` | 5th effort | Fade compares the average power of the first hard effort with this one. | not yet |
| `TTE_SHARE` | 95% | Time to exhaustion is the longest stretch at or above this share of the FTP in force that day (critical power when there is none). | not yet |
| `TTE_MAX_DIP_SECONDS` | 10 seconds | Dips below that power this long or shorter don't end the stretch. | not yet |
| `TTE_MIN_MINUTES` | 5 minutes | Shorter stretches aren't charted. | not yet |
| `REPEATABILITY_DAYS` | 365 days | The days the card charts and the backfill fills in. | not yet |
| `REPEATABILITY_RECENT_DAYS` | 42 days | The latest days the card's titles compare with the rest of the season. | not yet |
## Fueling and late-ride fade (`fueling_fade`)

Used by `services/fueling_fade.py`; shown in the Fueling card on Lab.

| `FUELING_MIN_RIDES_PER_SIDE` | 4 rides | Logged long rides each side of the carbohydrate split (at or above it, and below it) before the two sides' average decoupling, or power after 2,000 kJ, is compared. With fewer, or when too many rides were logged at one amount to split, the card says there are too few rides to see a pattern. | not yet |
| `FUELING_FADE_SECONDS` | 20 minutes | The effort whose best power after 2,000 kJ, as a share of that month's best fresh power for the same length, measures late-ride fade. It is one of the durability retention durations and uses that rule's share. | not yet |

The 90-minute minimum ride length comes from the requirement, and the 12-month window is `RETENTION_MONTHS`. The split is the whole grams an hour that divides the rides most evenly. Decoupling is the per-ride value saved for aerobic progress.

## Interval execution (`interval_execution`)

Used by `services/interval_execution.py`; shown in the Interval execution card on Lab. Each key session's time in target is its saved interval result (`services/interval_results.py`), worked out when its ride is analysed.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `INTERVAL_EXECUTION_DAYS` | 365 days | The days of key sessions the card charts and the backfill works interval results out for. | not yet |
| `INTERVAL_EXECUTION_RECENT_DAYS` | 42 days | The latest days the card's title compares with the rest of the season, each session weighted by its time against target. | not yet |
| `interval_results.MIN_WORK_COVERAGE` | 75% | A session counts only with this share of its planned work time recorded against a target (and at least `MIN_WORK_SECONDS`, 60 seconds). Block review and the FTP check use the same rule. | not yet |

Key sessions are the plan's hard sessions and the rider's own workouts planned at `MANUAL_HARD_INTENSITY` (88% of FTP) or harder, as in block review.
