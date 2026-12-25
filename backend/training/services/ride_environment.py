"""Heat and altitude: power at the same heart rate, and Efficiency Factor, on warmer against cooler rides and on higher
against lower ones.

Outdoor rides only: a virtual ride's altitude isn't real, and a room with a fan isn't comparable with the road. Power at
the same heart rate comes from each ride's steady minutes (power_at_heart_rate.py), so an uneven ride counts too;
Efficiency Factor uses the steady-ride rule. Every value was saved with the ride, so nothing here reads recordings. It
is a pattern in the rider's own rides, not cause and effect.
"""
from collections import defaultdict
from datetime import timedelta

from . import analysis_rules as rules
from .aerobic_progress import steady_reason
from .best_efforts import RIDE_CONDITIONS
from .power_at_heart_rate import KEY, band_of, copies_of_each, copy_rank, ride_outcome, ride_setting, why_missing
from .trends import cycling_rides

MEASURES = ('watts', 'efficiency')
# Each condition: its saved key, the step it is rounded to for the split and the card, and the rule naming the least
# difference between the two sides' averages.
CONDITIONS = {
    'temperature': ('temperature_c', 1, 'ENVIRONMENT_MIN_TEMPERATURE_GAP'),
    'altitude': ('altitude_m', 10, 'ENVIRONMENT_MIN_ALTITUDE_GAP'),
}
# Why an outdoor ride isn't compared, in the order they are checked.
REASONS = ('no_power_or_heart_rate', 'waiting', 'denied', 'unavailable', 'no_conditions', 'no_steady_time')


def _bands(record):
    """{band: [minutes, watts x minutes]} from a ride's saved {bpm: [minutes, average watts]}."""
    bands = defaultdict(lambda: [0, 0.0])
    for bpm, (minutes, watts) in (record or {}).items():
        band = bands[band_of(int(bpm))]
        band[0] += minutes
        band[1] += minutes * watts
    return bands


def _common_band(rides):
    """The heart-rate band that the most rides, each given as its comparable copies, spent enough minutes in, then the
    most minutes; None without one."""
    totals = defaultdict(lambda: [0, 0])
    for copies in rides:
        longest = defaultdict(int)   # so a ride counts once in a band, however many of its copies reach it
        for copy in copies:
            for bpm, (minutes, _) in _bands(copy.best_efforts.get(KEY)).items():
                longest[bpm] = max(longest[bpm], minutes)
        for bpm, minutes in longest.items():
            if minutes >= rules.ENVIRONMENT_MIN_MINUTES:
                totals[bpm][0] += 1
                totals[bpm][1] += minutes
    return max(totals, key=lambda bpm: (*totals[bpm], -bpm), default=None)


def _mean(values):
    return sum(values) / len(values)


def _pattern(points, min_gap, digits):
    """The average on each side of the split that divides (condition as shown, condition, value) points most evenly, or why
    there is none: too few rides; too few on one side of every split that is far enough apart ('one_sided'); or none far enough apart."""
    needed = rules.ENVIRONMENT_MIN_RIDES_PER_SIDE
    base = {'rides': len(points)}
    if len(points) < 2 * needed:
        return {'status': 'too_few', **base}
    best, apart = None, False
    for split in sorted({shown for shown, _, _ in points})[1:]:
        more = [point for point in points if point[0] >= split]
        less = [point for point in points if point[0] < split]
        # The recorded values, not the rounded ones, rounded only past float noise.
        gap = round(_mean([condition for _, condition, _ in more]) - _mean([condition for _, condition, _ in less]), 9)
        uneven = abs(len(more) - len(less))
        apart = apart or gap >= min_gap
        if min(len(more), len(less)) >= needed and gap >= min_gap and (best is None or uneven < best[0]):
            best = uneven, split, more, less
    if best is None:
        return {'status': 'one_sided' if apart else 'too_alike', **base}
    _, split, more, less = best
    high, low = (_mean([value for _, _, value in side]) for side in (more, less))
    # Rounded only past float noise, so 2.98% isn't named as a 3% difference.
    change = round((high - low) / low * 100, 9)
    status = ('higher' if change >= rules.ENVIRONMENT_CHANGE_PCT else
              'lower' if change <= -rules.ENVIRONMENT_CHANGE_PCT else 'same')

    def side(rides, average):
        return {'rides': len(rides), 'average': round(average, digits) if digits else round(average)}
    return {'status': status, **base, 'split': split, 'change_pct': round(change, 1),
            'more': side(more, high), 'less': side(less, low)}


def _conditions(ride):
    return ride.best_efforts.get(RIDE_CONDITIONS) if isinstance(ride.best_efforts, dict) else None


def _reason(ride):
    """Why the ride can't be compared whatever its heart rates, or None."""
    from .effort_backfill import CONDITIONS_UNAVAILABLE
    conditions = _conditions(ride)
    if ride_outcome(ride) == 'no_power_or_heart_rate':
        return 'no_power_or_heart_rate'
    if conditions is None:
        return why_missing(ride, CONDITIONS_UNAVAILABLE)
    return None if any(conditions.get(key) is not None for key, _, _ in CONDITIONS.values()) else 'no_conditions'


def _efficiency(ride):
    """The ride's Efficiency Factor when it passes the steady-ride rule, else None."""
    steady = steady_reason(ride.duration_seconds, ride.avg_power, ride.normalized_power, ride.avg_hr,
                           ride.avg_power_source, ride.best_efforts) is None
    return ride.normalized_power / ride.avg_hr if steady else None


def _copy_rank(ride, band):
    """A copy with temperature or altitude comes first, then one with more of the measures, then the usual order.
    Its power counts with enough minutes in the compared band."""
    if _reason(ride):
        return 1, 0, *copy_rank(ride)
    enough = _bands(ride.best_efforts.get(KEY))[band][0] >= rules.ENVIRONMENT_MIN_MINUTES
    return 0, -(enough + (_efficiency(ride) is not None)), *copy_rank(ride)


def ride_environment(athlete, now, zone):
    """{'rides': [{id, name, date, temperature, altitude, watts, efficiency}] oldest first, 'patterns': {condition:
    {measure: the comparison}}, 'band': the heart rates power is compared at, 'left_out': [{reason, count}], ...}."""
    today = now.astimezone(zone).date()
    start = now - timedelta(days=rules.ENVIRONMENT_DAYS)
    rows = cycling_rides(athlete, 'all').filter(
        started_at__gte=start, started_at__lte=now,
    ).order_by('started_at', 'pk').values_list(
        'pk', 'name', 'started_at', 'sport_type', 'is_indoor', 'duration_seconds', 'avg_power', 'normalized_power',
        'avg_hr', 'source', 'strava_id', 'saved_recording', 'avg_power_source', 'best_efforts', named=True)
    # cycling_rides leaves out confirmed duplicates, but another copy may be linked to the ride through one.
    records = athlete.activities.filter(
        started_at__gte=start - timedelta(days=1), started_at__lte=now + timedelta(days=1),
    ).order_by('started_at', 'pk').values_list('pk', 'duplicate_of', 'started_at', 'sport_type', named=True)
    groups = copies_of_each(rows.iterator(), records.iterator())
    # A ride is indoor when any copy says so: a FIT file of a virtual ride may not.
    outdoor = [copies for copies in groups if all(ride_setting(copy) == 'outdoor' for copy in copies)]
    indoor = len(groups) - len(outdoor)
    band = _common_band([copy for copy in copies if not _reason(copy)] for copies in outdoor)
    counts, found = defaultdict(int), []
    for copies in outdoor:
        ride = min(copies, key=lambda copy: _copy_rank(copy, band))
        reason = _reason(ride)
        if reason:
            counts[reason] += 1
            continue
        found.append((ride, _conditions(ride), _bands(ride.best_efforts.get(KEY)), _efficiency(ride)))
    rides, points = [], {(condition, measure): [] for condition in CONDITIONS for measure in MEASURES}
    for ride, conditions, bands, efficiency in found:
        minutes, work = bands[band] if band in bands else (0, 0.0)
        values = {'watts': work / minutes if minutes >= rules.ENVIRONMENT_MIN_MINUTES else None, 'efficiency': efficiency}
        if values['watts'] is None and efficiency is None:
            outcome = ride_outcome(ride)
            counts['no_steady_time' if outcome in ('counted', 'no_minutes') else outcome] += 1
            continue
        shown = {}
        for condition, (key, step, _) in CONDITIONS.items():
            value = conditions.get(key)
            shown[condition] = None if value is None else round(value / step) * step
            if value is not None:
                for measure in MEASURES:
                    if values[measure] is not None:
                        points[condition, measure].append((shown[condition], value, values[measure]))
        rides.append({'id': ride.pk, 'name': ride.name, 'date': ride.started_at.astimezone(zone).date().isoformat(),
                      **shown, 'watts': None if values['watts'] is None else round(values['watts']),
                      'efficiency': None if efficiency is None else round(efficiency, 2)})
    return {
        'today': today.isoformat(), 'considered': len(outdoor), 'indoor': indoor, 'rides': rides,
        'band': None if band is None else {'low': band - rules.HR_POWER_BAND_BPM // 2,
                                           'high': band + (rules.HR_POWER_BAND_BPM - 1) // 2},
        'patterns': {condition: {
            'watts': _pattern(points[condition, 'watts'], getattr(rules, gap), 0),
            'efficiency': _pattern(points[condition, 'efficiency'], getattr(rules, gap), 2),
        } for condition, (_, _, gap) in CONDITIONS.items()},
        'left_out': [{'reason': reason, 'count': counts[reason]} for reason in REASONS if counts[reason]],
        'rules': {'days': rules.ENVIRONMENT_DAYS, 'min_minutes': rules.ENVIRONMENT_MIN_MINUTES,
                  'per_side': rules.ENVIRONMENT_MIN_RIDES_PER_SIDE,
                  'temperature_gap': rules.ENVIRONMENT_MIN_TEMPERATURE_GAP,
                  'altitude_gap': rules.ENVIRONMENT_MIN_ALTITUDE_GAP, 'change_pct': rules.ENVIRONMENT_CHANGE_PCT,
                  'confirmed': rules.confirmed('ride_environment')},
    }
