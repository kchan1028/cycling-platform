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
    """The heart-rate band that the most rides, each given as its copies, spent enough minutes in, then the
    most minutes; None without one."""
    totals = defaultdict(lambda: [0, 0])
    for copies in rides:
        longest = defaultdict(int)   # so a ride counts once in a band, however many of its copies reach it
        for copy in copies:
            for bpm, (minutes, _) in _usable_bands(copy).items():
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


def _efficiency(ride):
    """The ride's Efficiency Factor when it passes the steady-ride rule, else None."""
    steady = steady_reason(ride.duration_seconds, ride.avg_power, ride.normalized_power, ride.avg_hr,
                           ride.avg_power_source, ride.best_efforts) is None
    return ride.normalized_power / ride.avg_hr if steady else None


def _combined(copies, band):
    """(the copy to link to, {condition: value}, watts, Efficiency Factor) of one ride, each value from a copy that has
    it: the power from the one with the most minutes in the band. None for a value no copy has."""
    copies = sorted(copies, key=copy_rank)
    conditions = {condition: next((found[key] for found in map(_conditions, copies) if found and found.get(key) is not None), None)
                  for condition, (key, _, _) in CONDITIONS.items()}
    powered = max(copies, key=lambda copy: _usable_bands(copy).get(band, (0, 0))[0])
    minutes, work = _usable_bands(powered).get(band, (0, 0.0))
    watts = work / minutes if minutes >= rules.ENVIRONMENT_MIN_MINUTES else None
    steady = next((copy for copy in copies if _efficiency(copy) is not None), None)
    return (powered if watts is not None else steady or copies[0], conditions, watts,
            None if steady is None else _efficiency(steady))


def _usable_bands(ride):
    return _bands(ride.best_efforts[KEY]) if ride_outcome(ride) == 'counted' else {}


def _reason(copies, conditions, compared):
    """Why a ride can't be compared, from the copy that comes closest, or None. `compared` is whether it has a measure."""
    from .effort_backfill import CONDITIONS_UNAVAILABLE
    outcome = ride_outcome(min(copies, key=copy_rank))
    if outcome == 'no_power_or_heart_rate':
        return outcome
    if all(value is None for value in conditions.values()):
        missing = {'no_conditions' if _conditions(copy) is not None else why_missing(copy, CONDITIONS_UNAVAILABLE)
                   for copy in copies}
        return next(reason for reason in REASONS if reason in missing)
    if compared:
        return None
    return 'no_steady_time' if outcome in ('counted', 'no_minutes') else outcome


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
    ).order_by('started_at', 'pk').values_list('pk', 'duplicate_of', 'started_at', 'sport_type', 'is_indoor', named=True)
    groups = copies_of_each(rows.iterator(), records.iterator())
    # A ride is indoor when any record of it says so, even a duplicate the rider set aside: a FIT file of a virtual ride
    # may not.
    outdoor = [copies for copies, linked in groups if all(ride_setting(record) == 'outdoor' for record in (*copies, *linked))]
    indoor = len(groups) - len(outdoor)
    # Rides that lack a temperature and altitude can't be compared, so they don't choose the heart rates.
    band = _common_band(copies for copies in outdoor if any(
        value is not None for copy in copies for value in (_conditions(copy) or {}).values()))
    counts, rides = defaultdict(int), []
    points = {(condition, measure): [] for condition in CONDITIONS for measure in MEASURES}
    for copies in outdoor:
        ride, conditions, watts, efficiency = _combined(copies, band)
        values = {'watts': watts, 'efficiency': efficiency}
        reason = _reason(copies, conditions, watts is not None or efficiency is not None)
        if reason:
            counts[reason] += 1
            continue
        shown = {}
        for condition, (_, step, _) in CONDITIONS.items():
            value = conditions[condition]
            shown[condition] = None if value is None else round(value / step) * step
            if value is not None:
                for measure in MEASURES:
                    if values[measure] is not None:
                        points[condition, measure].append((shown[condition], value, values[measure]))
        rides.append({'id': ride.pk, 'name': ride.name, 'date': ride.started_at.astimezone(zone).date().isoformat(),
                      **shown, 'watts': None if watts is None else round(watts),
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
