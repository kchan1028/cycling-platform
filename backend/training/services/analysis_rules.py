"""Every value the power profile, limiter sessions, suggested goals, durability retention and fueling fade use,
kept in one place.

These are the app's own working values, not published standards. docs/analysis-rules.md lists each one and what it
does; change a value here and in that document together. The owner confirms a rule on the admin rule page, and the
screens say "working estimate" for a rule until then (RULE_VALUES, confirmed).
"""
import hashlib
import importlib
import json

# ------------------------------------------------------------ power profile
# Power at each duration (seconds) as a multiple of 20-minute power for a rider with no clear strength:
# the reference shape each best is compared with.
PROFILE_REFERENCE_SHAPE = {5: 3.9, 60: 1.95, 300: 1.12, 1200: 1.0}
# A duration this far above or below the rider's own average (percent) is a strength or limiter.
PROFILE_MARGIN_PCT = 10
# Days in each block of the profile.
PROFILE_WINDOW_DAYS = 90
# Rides with power in a block before its shape is judged.
PROFILE_MIN_RIDES = 3
# Durations with a best (20 minutes and at least two shorter ones) before a block is judged.
PROFILE_MIN_DURATIONS = 3

# ------------------------------------------------------------ fitness ramp band
# The weekly change in fitness (42-day load) the app treats as sustainable, low and high. A week that raises fitness
# by more than the high value is a steep ramp, at risk of overreaching: This Week's warning and the training
# consistency chart both use it.
RAMP_BAND_LOW = 3
RAMP_BAND_HIGH = 7

# ------------------------------------------------------------ limiter sessions
# The midweek hard session that trains each profile duration when it is the rider's limiter.
LIMITER_SESSION = {5: 'sprint', 60: 'anaerobic', 300: 'vo2', 1200: 'threshold'}
# Weekly objectives whose hard session can lean toward the limiter. Base, rebuilding, first-intensity,
# recovery and race (taper) weeks keep their own session: those blocks hold intensity back or shape it
# for the race on purpose.
LIMITER_OBJECTIVES = ('threshold_development', 'vo2_development', 'maintain', 'progressive_overload')

# ------------------------------------------------------------ suggested goals
# The smallest gain a suggested goal adds to the 90-day best, and the most it adds (fractions).
GOAL_MIN_GAIN = 0.03
GOAL_MAX_GAIN = 0.10
# Weeks from today to a suggested goal's date.
GOAL_WEEKS = 12

# ------------------------------------------------------------ heart-rate zones from a threshold heart rate
# Where zones 2, 3, 4 and 5 start, as whole percentages of the threshold heart rate the rider enters. The edges are
# Joe Friel's cycling zones (as on the public calculator), grouped into five as Strava's are: his zones 3 and 4 are zone
# 3, so zone 4 starts at threshold; 5a and 5b are zone 4, and 5c is zone 5.
RIDER_HR_ZONE_STARTS = (81, 90, 100, 106)

# ------------------------------------------------------------ polarization index
# The app's zones grouped into the three intensity bands of the polarization index (Treff and others, 2019):
# low (below the first threshold), middle and high, as zone positions from 0. Power uses the six zones from the
# FTP in force on each ride's day; heart rate uses the rider's five zones (other zone counts get no index).
POLARIZATION_POWER_BANDS = {'low': (0, 1), 'middle': (2, 3), 'high': (4, 5)}
POLARIZATION_HEART_RATE_BANDS = {'low': (0, 1), 'middle': (2,), 'high': (3, 4)}
# index = log10(low share / middle share x high share x 100), shares as fractions of zoned time. A middle share of 0
# counts as this, so the index stays finite; no high time gives an index of 0.
POLARIZATION_MIDDLE_FLOOR = 0.01
# An index above this, with more low than high time and more high than middle time, is polarized.
POLARIZED_INDEX = 2.0
# Zoned hours a period needs before its index is given.
POLARIZATION_MIN_HOURS = 3
# ------------------------------------------------------------ RPE drift (the same effort feeling harder)
# Intensity Factor (normalized power / the FTP in force that day) where each band starts above the first: rides
# below 0.65 are easy, 0.65-0.80 steady, 0.80-0.95 hard and 0.95 or more very hard. RPE is compared within a band.
RPE_DRIFT_IF_EDGES = (0.65, 0.80, 0.95)
# Days in the recent window (about three weeks) and in the window before it that the recent rides are compared with.
# The rolling line on the chart is the average RPE at the ride's band over the same recent window.
RPE_DRIFT_WINDOW_DAYS = 21
RPE_DRIFT_BASELINE_DAYS = 42
# The rise in average RPE (points on the 1-10 scale) at the same band that counts as clearly harder.
RPE_DRIFT_RISE = 1.0
# Rated rides a band needs in each window before the two are compared.
RPE_DRIFT_MIN_RIDES = 3
# The most the recent rides' average Intensity Factor may sit above the earlier rides' for the effort to count as
# the same: a harder rating of a harder ride isn't drift.
RPE_DRIFT_IF_TOLERANCE = 0.03


# ------------------------------------------------------------ aerobic progress
# A steady endurance ride, the only kind whose Efficiency Factor and decoupling count, has power and heart rate
# both measured, at least this much moving time (minutes)...
STEADY_MIN_MINUTES = 45
# ...an intensity factor (normalized power / the FTP in force that day) within this band...
STEADY_INTENSITY_BAND = (0.55, 0.80)
# ...a variability index (normalized power / average power) no higher than this, for smooth power...
STEADY_MAX_VARIABILITY = 1.10
# ...and at most this share of its time with power above the endurance zone (tempo or harder).
STEADY_MAX_ABOVE_ENDURANCE = 0.25
# Steady rides in one setting (indoor or outdoor) before a trend is named, and days between the first and the
# latest of them, so the first and latest 28-day averages don't share a ride.
TREND_MIN_RIDES = 6
TREND_MIN_DAYS = 56
# A change in the 28-day average Efficiency Factor this large (percent) is named as a rise or a fall.
TREND_CHANGE_PCT = 3
# Decoupling below this (percent) is usually read as a well-built aerobic base; drawn as a reference line.
DECOUPLING_GOOD_PCT = 5
# ------------------------------------------------------------ variability index over time
# Days of rides charted. A ride counts by intensity alone (STEADY_INTENSITY_BAND), however uneven it was.
VARIABILITY_DAYS = 365
# Rides whose median is the typical value: the chart's line, and the latest rides compared with all the earlier ones
# (which must be at least as many).
VARIABILITY_TYPICAL_RIDES = 10
# The difference in typical Variability Index that counts as riding more or less evenly.
VARIABILITY_CHANGE = 0.03
# ------------------------------------------------------------ durability retention
# Calendar months (this one included) the monthly retention line covers.
RETENTION_MONTHS = 12
# Rides with an effort after 2,000 kJ a month needs before its retention is shown; fewer leaves it blank.
RETENTION_MIN_RIDES = 2
# ------------------------------------------------------------ block response
# Days back from the end of each week the rolling best 5 and 20-minute power covers.
BLOCK_RESPONSE_POWER_DAYS = 28
# Rides with a best at that duration in those days before a week's rolling best is shown; fewer leaves a gap.
BLOCK_RESPONSE_MIN_POWER_RIDES = 3
# Steady rides in the 28 days up to the end of a week before its Efficiency Factor is shown; fewer leaves a gap.
BLOCK_RESPONSE_MIN_STEADY_RIDES = 2

# ------------------------------------------------------------ repeatability and time to exhaustion
# A hard effort ("match") is a stretch above critical power (CP) that either drains W′ balance by at least this
# share of W′...
MATCH_W_PRIME_DROP = 0.20
# ...or averages at least this multiple of CP over its time above CP, for at least MATCH_MIN_SECONDS.
MATCH_CP_SHARE = 1.5
MATCH_MIN_SECONDS = 10
# Seconds at or below CP that end one effort; a shorter easing off belongs to the same effort.
MATCH_MIN_GAP_SECONDS = 30
# Fade compares the average power of the first hard effort with this one (the fifth).
FADE_EFFORT = 5
# Time to exhaustion: the longest continuous stretch at or above this share of the FTP in force that day
# (critical power when there is no FTP)...
TTE_SHARE = 0.95
# ...where dips below it this long or shorter (seconds) don't end the stretch...
TTE_MAX_DIP_SECONDS = 10
# ...and a stretch shorter than this (minutes) isn't charted.
TTE_MIN_MINUTES = 5
# Days of rides the repeatability card charts and the backfill fills in, and the most recent days the headline
# compares with the rest of them.
REPEATABILITY_DAYS = 365
REPEATABILITY_RECENT_DAYS = 42
# ------------------------------------------------------------ power at the same heart rate
# Minutes at the start of a ride that don't count: heart rate is still rising to match the effort.
HR_POWER_WARMUP_MINUTES = 10
# Each minute's heart rate is paired with the average power of this many minutes, itself and those just before it...
HR_POWER_WINDOW_MINUTES = 3
# ...and doesn't count when the rider coasted for longer than this (seconds) in them.
HR_POWER_MAX_COASTING_SECONDS = 15
# ...or surged: averaged more than this multiple of those minutes' power over any stretch this long (seconds).
HR_POWER_SURGE_SHARE = 2.0
HR_POWER_SURGE_SECONDS = 5
# Width of a heart-rate band (bpm): the 140 band is 135 to 144.
HR_POWER_BAND_BPM = 10
# Minutes, and rides, a month needs in a band before its average watts are shown; fewer leaves a gap.
HR_POWER_MIN_MINUTES = 20
HR_POWER_MIN_RIDES = 2
# A change this large (percent) between the first and latest month is named as more or less power.
HR_POWER_CHANGE_PCT = 5
# Calendar months, this one included, the chart covers and the backfill fills in.
HR_POWER_MONTHS = 12
# ------------------------------------------------------------ fueling and late-ride fade
# Logged long rides each side of the carbohydrate split (more, and less, an hour) before the average fade of each
# side is compared; fewer says there are too few rides to see a pattern.
FUELING_MIN_RIDES_PER_SIDE = 4
# The effort (seconds) whose power after 2,000 kJ, as a share of that month's fresh best, measures late-ride fade.
# One of the durability retention durations, so it is the same share the monthly retention line uses.
FUELING_FADE_SECONDS = 1200

# ------------------------------------------------------------ heat and altitude
# Days of outdoor rides compared.
ENVIRONMENT_DAYS = 365
# Minutes a ride needs in the compared heart-rate band for its power there to count.
ENVIRONMENT_MIN_MINUTES = 10
# Rides on each side of the split (warmer and cooler, or higher and lower) before the sides are compared...
ENVIRONMENT_MIN_RIDES_PER_SIDE = 5
# ...and how far apart the two sides' average temperature (°C) and altitude (metres) must be.
ENVIRONMENT_MIN_TEMPERATURE_GAP = 5
ENVIRONMENT_MIN_ALTITUDE_GAP = 300
# The difference between the sides (percent) that is named; a smaller one is about the same.
ENVIRONMENT_CHANGE_PCT = 3

# ------------------------------------------------------------ torque and cadence
# The usual cadence is the median, by time, of pedalling in this many days up to the ride or the block's end...
QUADRANT_CADENCE_DAYS = 90
# ...and needs at least this many rides, so a ride is never judged only against itself.
QUADRANT_CADENCE_MIN_RIDES = 5

# ------------------------------------------------------------ out-and-back drag test
# Metres of the same road a pass must cover each way; more than the most is left off the far end.
DRAG_MIN_PASS_METRES = 800
DRAG_MAX_PASS_METRES = 5000
# Metres left out each side of a turn, and where the shared road ends, as the rider brakes and speeds up there.
DRAG_TURN_METRES = 150
# The longest stop (seconds) between the two passes: the wind may have changed after more.
DRAG_MAX_TURN_SECONDS = 300
# The average speed (km/h) each pass needs, so that air drag is most of the work.
DRAG_MIN_SPEED_KMH = 25
# A pass can't be used when more than this share of it was coasted, or its speed fell below this share of its average.
DRAG_MAX_COASTING_SHARE = 0.05
DRAG_SLOWEST_SHARE = 0.6
# The steepest average gradient (percent) and the strongest wind along the road (m/s) a result is given for.
DRAG_MAX_GRADE_PCT = 2
DRAG_MAX_WIND_MS = 4
# How straight each pass must be: the distance between its ends, as a share of its length. Where a road bends, the wind along
# it changes with the heading. A side wind, which no test can see, already puts a straight road up to 8% out in the
# strongest wind allowed; at this share the bends add up to 3 points more, and hardly anything on a calm day (worked out in
# test_drag_test.py). Positions compared were ridden on the same road and day, so they share most of that error.
DRAG_MIN_STRAIGHT_SHARE = 0.8
# Usable pairs each position needs before two positions are compared...
DRAG_MIN_PAIRS = 2
# ...and the smallest difference (percent) worth naming, once the spread between pairs shows it isn't chance.
DRAG_CHANGE_PCT = 2

# ------------------------------------------------------------ interval execution
# Days of key sessions Lab's interval execution card charts (and the backfill works interval results out for), and the
# most recent days its headline compares with the rest of them.
INTERVAL_EXECUTION_DAYS = 365
INTERVAL_EXECUTION_RECENT_DAYS = 42

# ------------------------------------------------------------ the rules and their confirmation
# Each rule (a section of docs/analysis-rules.md, by its key) and the values it runs on ('module.NAME' for one kept
# in the services module that uses it). The owner confirms a rule on the admin rule page (views/analysis_rules.py);
# the confirmation is saved with a fingerprint of these values, so changing one clears it until the owner confirms
# the rule again.
RULE_VALUES = {
    'power_profile': ('PROFILE_REFERENCE_SHAPE', 'PROFILE_MARGIN_PCT', 'PROFILE_WINDOW_DAYS', 'PROFILE_MIN_RIDES',
                      'PROFILE_MIN_DURATIONS'),
    'ramp_band': ('RAMP_BAND_LOW', 'RAMP_BAND_HIGH'),
    'limiter_sessions': ('LIMITER_SESSION', 'LIMITER_OBJECTIVES'),
    'suggested_goal': ('GOAL_MIN_GAIN', 'GOAL_MAX_GAIN', 'GOAL_WEEKS'),
    'heart_rate_zones': ('RIDER_HR_ZONE_STARTS',),
    'polarization': ('POLARIZATION_POWER_BANDS', 'POLARIZATION_HEART_RATE_BANDS', 'POLARIZATION_MIDDLE_FLOOR',
                     'POLARIZED_INDEX', 'POLARIZATION_MIN_HOURS'),
    'rpe_drift': ('RPE_DRIFT_IF_EDGES', 'RPE_DRIFT_WINDOW_DAYS', 'RPE_DRIFT_BASELINE_DAYS', 'RPE_DRIFT_RISE',
                  'RPE_DRIFT_MIN_RIDES', 'RPE_DRIFT_IF_TOLERANCE'),
    'aerobic_progress': ('STEADY_MIN_MINUTES', 'STEADY_INTENSITY_BAND', 'STEADY_MAX_VARIABILITY',
                         'STEADY_MAX_ABOVE_ENDURANCE', 'TREND_MIN_RIDES', 'TREND_MIN_DAYS', 'TREND_CHANGE_PCT',
                         'DECOUPLING_GOOD_PCT'),
    # The band is shared with aerobic_progress: changing it changes which rides count here too, so it clears both.
    'variability': ('STEADY_INTENSITY_BAND', 'VARIABILITY_DAYS', 'VARIABILITY_TYPICAL_RIDES', 'VARIABILITY_CHANGE'),
    'block_response': ('BLOCK_RESPONSE_POWER_DAYS', 'BLOCK_RESPONSE_MIN_POWER_RIDES', 'BLOCK_RESPONSE_MIN_STEADY_RIDES'),
    'durability_retention': ('RETENTION_MONTHS', 'RETENTION_MIN_RIDES'),
    'repeatability': ('MATCH_W_PRIME_DROP', 'MATCH_CP_SHARE', 'MATCH_MIN_SECONDS', 'MATCH_MIN_GAP_SECONDS',
                      'FADE_EFFORT', 'TTE_SHARE', 'TTE_MAX_DIP_SECONDS', 'TTE_MIN_MINUTES', 'REPEATABILITY_DAYS',
                      'REPEATABILITY_RECENT_DAYS'),
    'power_at_heart_rate': ('HR_POWER_WARMUP_MINUTES', 'HR_POWER_WINDOW_MINUTES', 'HR_POWER_MAX_COASTING_SECONDS',
                            'HR_POWER_SURGE_SHARE', 'HR_POWER_SURGE_SECONDS', 'HR_POWER_BAND_BPM', 'HR_POWER_MIN_MINUTES',
                            'HR_POWER_MIN_RIDES', 'HR_POWER_CHANGE_PCT', 'HR_POWER_MONTHS',
                            'power_at_heart_rate.MIN_RECORDED_SECONDS', 'power_at_heart_rate.BPM_RANGE'),
    'fueling_fade': ('FUELING_MIN_RIDES_PER_SIDE', 'FUELING_FADE_SECONDS'),
    'pedal_quadrants': ('QUADRANT_CADENCE_DAYS', 'QUADRANT_CADENCE_MIN_RIDES'),
    'ride_environment': ('ENVIRONMENT_DAYS', 'ENVIRONMENT_MIN_MINUTES', 'ENVIRONMENT_MIN_RIDES_PER_SIDE',
                         'ENVIRONMENT_MIN_TEMPERATURE_GAP', 'ENVIRONMENT_MIN_ALTITUDE_GAP', 'ENVIRONMENT_CHANGE_PCT'),
    'drag_test': ('DRAG_MIN_PASS_METRES', 'DRAG_MAX_PASS_METRES', 'DRAG_TURN_METRES', 'DRAG_MAX_TURN_SECONDS',
                  'DRAG_MIN_SPEED_KMH', 'DRAG_MAX_COASTING_SHARE', 'DRAG_SLOWEST_SHARE', 'DRAG_MAX_GRADE_PCT',
                  'DRAG_MAX_WIND_MS', 'DRAG_MIN_STRAIGHT_SHARE', 'DRAG_MIN_PAIRS',
                  'DRAG_CHANGE_PCT'),
    'interval_execution': ('INTERVAL_EXECUTION_DAYS', 'INTERVAL_EXECUTION_RECENT_DAYS',
                           'interval_results.MIN_WORK_COVERAGE', 'interval_results.MIN_WORK_SECONDS'),
}


def _value(name):
    """A value of this module, or 'module.NAME' for one kept in the services module that uses it."""
    if '.' not in name:
        return globals()[name]
    module, constant = name.split('.')
    return getattr(importlib.import_module(f'training.services.{module}'), constant)


def values(rule):
    """{name: value} of the values a rule runs on, in RULE_VALUES order."""
    return {name: _value(name) for name in RULE_VALUES[rule]}


def fingerprint(rule):
    """A hash of the rule's current values: a confirmation counts only while it matches."""
    text = json.dumps([[name, value] for name, value in values(rule).items()], sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()


def confirmed(rule):
    """Whether the owner has confirmed this rule (a key of RULE_VALUES) at its current values. Screens say "working
    estimate" until then."""
    from training.models import RuleConfirmation
    return RuleConfirmation.objects.filter(rule=rule, fingerprint=fingerprint(rule)).exists()
