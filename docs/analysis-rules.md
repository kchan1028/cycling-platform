# Analysis rule values

The power profile, limiter sessions, suggested goals and durability retention run on values the app chose itself. None of them is a published standard, and the owner has not confirmed any yet, so each screen's "How this is worked out" note says "Working estimate". This page records each value and whether the owner has confirmed it. The values live in one module, [`backend/training/services/analysis_rules.py`](../backend/training/services/analysis_rules.py); change a value there and here in the same change.

When the owner confirms a rule's values, set its entry in `OWNER_CONFIRMED` in that module to `True` and replace "not yet" below with the date. The screens then drop the "Working estimate" line for that rule. If the owner changes a value instead, change it in the module and here, and update the numbers in `test_rule_explanations.py` and the rule's own tests.

## Power profile (`power_profile`)

Used by `services/power_profile.py`; shown on Performance and the coach's athlete page.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `PROFILE_REFERENCE_SHAPE` | 5 s 3.9×, 1 min 1.95×, 5 min 1.12×, 20 min 1.0× | Power at each duration as a multiple of 20-minute power for a rider with no clear strength. Each best is divided by the rider's 20-minute best and by this ratio before durations are compared. | not yet |
| `PROFILE_MARGIN_PCT` | 10% | A duration this far above the rider's own average is a relative strength; this far below, a relative limiter. | not yet |
| `PROFILE_WINDOW_DAYS` | 90 days | The length of each block of the profile (four blocks cover the last 360 days). | not yet |
| `PROFILE_MIN_RIDES` | 3 rides | Rides with power a block needs before its shape is judged. | not yet |
| `PROFILE_MIN_DURATIONS` | 3 durations | Durations with a best (20 minutes and at least two shorter ones) a block needs before it is judged. | not yet |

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

## Fitness ramp band (`ramp_band`)

Used by `services/season_analysis.py` (`steep_ramp`, This Week's steep-ramp warning) and `services/training_consistency.py`; shown on This Week and in the weekly fitness ramp chart on Training analysis (the rider's and the coach's). The owner suggested about +3 to +7 a week; recorded here as a working estimate.

| Value | Current | What it does | Confirmed by owner |
| --- | --- | --- | --- |
| `RAMP_BAND_LOW` | +3 a week | The bottom of the sustainable band: a week that raises fitness (the 42-day load average) by less is shown below the band, which suits recovery weeks. | not yet |
| `RAMP_BAND_HIGH` | +7 a week | The top of the band. A week that raises fitness by more is a steep ramp, at risk of overreaching: This Week warns about it and the ramp chart names the week. | not yet |
## Durability retention (`durability_retention`)
Used by `services/performance.py` (`_durability_retention`); shown as the monthly line under Power after work on Performance.
| `RETENTION_MONTHS` | 12 months | Calendar months, this one included, the monthly retention line covers. | not yet |
| `RETENTION_MIN_RIDES` | 2 rides | Rides with a 5 or 20-minute effort after 2,000 kJ a month needs before its share of fresh power is shown; with fewer the month is left blank and keeps its ride count. | not yet |
