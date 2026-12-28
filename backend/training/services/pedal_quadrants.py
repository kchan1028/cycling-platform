"""How power was produced: pedalling time by torque and cadence for one ride or a block of weeks, split into four
quadrants by two lines that cross at threshold power ridden at the rider's usual cadence.

The grids were saved when each ride was analysed (pedalling.py), so nothing here reads recordings. It describes what the
rider did; it doesn't show what limits them.
"""
from collections import defaultdict
from datetime import timedelta

from . import analysis_rules as rules
from .best_efforts import PEDALLING
from .pedalling import CADENCE_STEP, TORQUE_STEP, torque
from .power_at_heart_rate import copies_of_each, ride_setting, why_missing
from .trends import cycling_rides

BLOCK_WEEKS = (4, 8, 12)
# N·m in one drawn cell: two saved ones, so the chart stays readable.
CHART_TORQUE_STEP = 2 * TORQUE_STEP
QUADRANTS = ('high_torque_high_cadence', 'high_torque_low_cadence', 'low_torque_low_cadence', 'low_torque_high_cadence')
REASONS = ('no_power_or_cadence', 'never_pedalled', 'waiting', 'denied', 'sensor_excluded', 'unavailable')
FIELDS = ('pk', 'started_at', 'sport_type', 'is_indoor', 'avg_power', 'avg_cadence', 'avg_power_source', 'source',
          'strava_id', 'saved_recording', 'best_efforts')


def _efforts(ride):
    return ride.best_efforts if isinstance(ride.best_efforts, dict) else {}


def _reason(ride):
    """None when the ride has pedalling time to show, else the REASONS entry saying why not."""
    from .effort_backfill import CONDITIONS_UNAVAILABLE   # set for both records, which are fetched together
    efforts = _efforts(ride)
    if ride.avg_power_source == 'estimated':
        return 'no_power_or_cadence'
    # The rider excluded the power or cadence sensor's data, so what is left may not have both.
    excluded = {'power', 'cadence'} & set(efforts.get('corrected_sensors') or ())
    if PEDALLING in efforts:
        # {}: both were recorded and the rider never pedalled. None: never recorded together.
        if efforts[PEDALLING] == {}:
            return 'never_pedalled'
        return None if efforts[PEDALLING] else 'sensor_excluded' if excluded else 'no_power_or_cadence'
    if not ride.avg_power or not ride.avg_cadence:
        # A correction clears the excluded sensor's average too, so its absence doesn't mean there was no sensor.
        if not excluded:
            return 'no_power_or_cadence'
        if not efforts.get('sensor_refresh_pending'):
            return 'sensor_excluded'
    missing = why_missing(ride, CONDITIONS_UNAVAILABLE)
    if missing == 'waiting' and not efforts.get('sensor_refresh_pending'):
        if excluded:
            return 'sensor_excluded'
        # Analysed, and its recording had no power (the ride's average came from the import).
        if efforts and 'power' not in efforts:
            return 'no_power_or_cadence'
    return missing


def _copy_rank(ride):
    """The copy with pedalling time first, then the most of it, then the one closest to having some."""
    reason = _reason(ride)
    if reason:
        return 1, 0, ('waiting', 'denied', 'sensor_excluded', 'unavailable', 'never_pedalled', 'no_power_or_cadence').index(reason)
    return 0, -sum(sum(seconds) for _, *seconds in _efforts(ride)[PEDALLING].values()), 0


def _rides(athlete, start, end):
    """[(ride, 'indoor' or 'outdoor')], each ride once when it has copies (from Strava and a FIT file, say). A ride is
    indoor when any record of it says so."""
    rows = cycling_rides(athlete, 'all').filter(started_at__gte=start, started_at__lte=end).values_list(*FIELDS, named=True)
    records = athlete.activities.filter(
        started_at__gte=start - timedelta(days=1), started_at__lte=end + timedelta(days=1),
    ).order_by('started_at', 'pk').values_list('pk', 'duplicate_of', 'started_at', 'sport_type', 'is_indoor', named=True)
    return [(min(copies, key=_copy_rank),
             'indoor' if any(ride_setting(record) == 'indoor' for record in (*copies, *linked)) else 'outdoor')
            for copies, linked in copies_of_each(rows.iterator(), records.iterator())]


def _total(rides):
    """{(lowest rpm, lowest N·m): seconds} over the rides' saved grids."""
    cells = defaultdict(float)
    for ride in rides:
        for cadence, (first, *seconds) in _efforts(ride)[PEDALLING].items():
            for cell, spent in enumerate(seconds, first):
                if spent:
                    cells[int(cadence), cell * TORQUE_STEP] += spent
    return cells


def _usual_cadence(cells):
    """The median cadence by time, taking the time in a row as spread evenly over it."""
    rows = defaultdict(float)
    for (cadence, _), seconds in cells.items():
        rows[cadence] += seconds
    left = sum(rows.values()) / 2
    for cadence, seconds in sorted(rows.items()):
        if left <= seconds:
            return round(cadence + CADENCE_STEP * left / seconds)
        left -= seconds
    return None


def _above(low, step, line):
    """The share of the cell from `low` to `low + step` that lies above the line."""
    return min(max((low + step - line) / step, 0), 1)


def _quadrants(cells, cadence_line, torque_line):
    """Seconds in each quadrant. A cell a line runs through is shared between its sides."""
    seconds = dict.fromkeys(QUADRANTS, 0.0)
    for (cadence, newton_metres), spent in cells.items():
        fast, hard = _above(cadence, CADENCE_STEP, cadence_line), _above(newton_metres, TORQUE_STEP, torque_line)
        for quadrant, share in zip(QUADRANTS, (hard * fast, hard * (1 - fast), (1 - hard) * (1 - fast), (1 - hard) * fast)):
            seconds[quadrant] += spent * share
    return seconds


def _chart(cells):
    """[[lowest rpm, lowest N·m, seconds]] in the chart's coarser torque steps."""
    drawn = defaultdict(float)
    for (cadence, newton_metres), seconds in cells.items():
        drawn[cadence, newton_metres // CHART_TORQUE_STEP * CHART_TORQUE_STEP] += seconds
    return [[*cell, round(seconds)] for cell, seconds in sorted(drawn.items())]


def pedal_quadrants(athlete, now, zone, weeks=None, activity=None, ride_type='all'):
    """The pedalling time of one `activity`, or of the last `weeks`. `status` is 'shown', or why there is no split:
    'no_pedalling' (nothing with power and cadence), 'no_ftp' or 'no_usual_cadence'."""
    end = activity.started_at if activity else now
    usual_from = end - timedelta(days=rules.QUADRANT_CADENCE_DAYS)
    start = usual_from if activity else min(usual_from, now - timedelta(days=7 * weeks + 1))
    recent = _rides(athlete, start, end)
    if activity:
        rides = [activity]
    else:
        first_day = now.astimezone(zone).date() - timedelta(days=7 * weeks - 1)
        rides = [ride for ride, setting in recent
                 if ride_type in ('all', setting) and ride.started_at.astimezone(zone).date() >= first_day]
    left_out, counted = defaultdict(int), []
    for ride in rides:
        reason = _reason(ride)
        if reason:
            left_out[reason] += 1
        else:
            counted.append(ride)
    cells = _total(counted)
    total = sum(cells.values())
    usual_rides = [ride for ride, _ in recent if ride.started_at >= usual_from and _reason(ride) is None]
    cadence = _usual_cadence(_total(usual_rides)) if len(usual_rides) >= rules.QUADRANT_CADENCE_MIN_RIDES else None
    ftp = athlete.setting_lookup('ftp')(end)[0] if athlete.performance_data_confirmed else None
    status = ('no_pedalling' if not total else 'no_ftp' if not ftp or ftp <= 0
              else 'no_usual_cadence' if not cadence else 'shown')
    result = {
        'status': status, 'weeks': weeks, 'rides': len(counted), 'considered': len(rides),
        'left_out': [{'reason': reason, 'count': left_out[reason]} for reason in REASONS if left_out[reason]],
        'rules': {'cadence_days': rules.QUADRANT_CADENCE_DAYS, 'cadence_min_rides': rules.QUADRANT_CADENCE_MIN_RIDES,
                  'confirmed': rules.confirmed('pedal_quadrants')},
    }
    if status != 'shown':
        return result
    line = torque(ftp, cadence)
    seconds = _quadrants(cells, cadence, line)
    return {**result, 'ftp': round(ftp), 'usual_cadence': cadence, 'threshold_torque': round(line, 1),
            'seconds': round(total), 'cadence_step': CADENCE_STEP, 'torque_step': CHART_TORQUE_STEP, 'cells': _chart(cells),
            'quadrants': [{'key': key, 'seconds': round(seconds[key]), 'pct': round(seconds[key] / total * 100)}
                          for key in QUADRANTS]}
