"""How evenly a rider rides: each ride's Variability Index (normalized power / average power) over the last year.

Rides are chosen by intensity alone, the same endurance band the steady-ride rule uses. That rule itself can't choose
them, because it already leaves out uneven rides, which are the ones this is meant to show. Races are listed apart at
any intensity and never enter a comparison. Indoor and outdoor rides are compared apart, since a trainer has no hills,
traffic or corners. Every value was saved with the ride, so nothing here reads recordings.
"""
from datetime import timedelta
from statistics import median

from training.models import Activity

from .analysis_rules import (
    STEADY_INTENSITY_BAND, VARIABILITY_CHANGE, VARIABILITY_DAYS, VARIABILITY_TYPICAL_RIDES, confirmed,
)
from .trends import cycling_rides

# Why a ride isn't charted, in the order they are checked. Races need only the first two.
REASONS = ('no_power', 'estimated_power', 'no_ftp', 'hard', 'easy')


def _left_out_reason(average, normalized, power_source, ftp, is_race):
    if not average or not normalized or average <= 0 or normalized <= 0:
        return 'no_power'
    if power_source == Activity.PowerSource.ESTIMATED:
        return 'estimated_power'
    if is_race:
        return None
    if not ftp or ftp <= 0:
        return 'no_ftp'
    if normalized / ftp > STEADY_INTENSITY_BAND[1]:
        return 'hard'
    if normalized / ftp < STEADY_INTENSITY_BAND[0]:
        return 'easy'
    return None


def _typical(rides):
    """The median of [(variability index, date)], so one very uneven ride doesn't move it. Rides go in unrounded; only
    the median is rounded."""
    return round(median(value for value, _ in rides), 2)


def _compare(rides):
    """The typical value of the latest VARIABILITY_TYPICAL_RIDES rides against all the earlier ones, once there are as
    many earlier ones. The two medians are compared as shown (two places), so the words always match the numbers."""
    size = VARIABILITY_TYPICAL_RIDES
    result = {'rides': len(rides), 'typical': _typical(rides) if rides else None, 'status': 'too_few',
              'recent': None, 'before': None, 'since': None}
    if len(rides) < 2 * size:
        return result
    recent, before = _typical(rides[-size:]), _typical(rides[:-size])
    change = round(recent - before, 2)
    status = 'less_even' if change >= VARIABILITY_CHANGE else 'more_even' if change <= -VARIABILITY_CHANGE else 'same'
    return {**result, 'status': status, 'recent': recent, 'before': before, 'since': rides[-size][1]}


def _how():
    low, high = STEADY_INTENSITY_BAND
    size = VARIABILITY_TYPICAL_RIDES
    return (f'Variability Index is a ride’s normalized power divided by its average power: 1.00 is perfectly even. A '
            f'ride counts as endurance when its normalized power is {low * 100:.0f}% to {high * 100:.0f}% of the FTP you '
            f'had confirmed on that day, however uneven it was. Races are shown at any intensity and left out of the line '
            f'and the comparison. The line is the median of the last {size} rides, indoor and outdoor apart. The '
            f'latest {size} rides are compared with all the earlier ones in the last 12 months once there are at least '
            f'{size} of each, and a difference of {VARIABILITY_CHANGE:.2f} or more counts as a change. Only measured '
            f'power counts.')


def variability(athlete, today, now, zone, ride_type='all'):
    """{'rides': [{id, name, date, kind, vi, avg_power, normalized_power, typical}], 'settings': {outdoor, indoor: the
    comparison}, 'races': {rides, typical}, 'left_out': [{reason, count}], 'considered', ...}, oldest ride first."""
    start = today - timedelta(days=VARIABILITY_DAYS - 1)
    ftp_at = athlete.setting_lookup('ftp') if athlete.performance_data_confirmed else (lambda moment: (None, None))
    rows = cycling_rides(athlete, ride_type).filter(
        started_at__gte=now - timedelta(days=VARIABILITY_DAYS + 1), started_at__lte=now,
    ).order_by('started_at', 'id').values_list(
        'id', 'name', 'started_at', 'sport_type', 'is_indoor', 'is_race', 'avg_power', 'normalized_power',
        'avg_power_source')
    groups = {'outdoor': [], 'indoor': [], 'race': []}
    rides, left_out, considered = [], {}, 0
    for ride_id, name, started, sport, is_indoor, is_race, average, normalized, source in rows.iterator():
        day = started.astimezone(zone).date()
        if not start <= day <= today:
            continue
        considered += 1
        reason = _left_out_reason(average, normalized, source, ftp_at(started)[0], is_race)
        if reason:
            left_out[reason] = left_out.get(reason, 0) + 1
            continue
        kind = 'race' if is_race else 'indoor' if sport == 'VirtualRide' or is_indoor else 'outdoor'
        ride = {'id': ride_id, 'name': name, 'date': day.isoformat(), 'kind': kind, 'vi': round(normalized / average, 2),
                'avg_power': round(average), 'normalized_power': round(normalized), 'typical': None}
        group = groups[kind]
        group.append((normalized / average, ride['date']))
        if kind != 'race' and len(group) >= VARIABILITY_TYPICAL_RIDES:
            ride['typical'] = _typical(group[-VARIABILITY_TYPICAL_RIDES:])
        rides.append(ride)
    races = groups['race']
    return {
        'today': today.isoformat(), 'rides': rides,
        'settings': {key: _compare(groups[key]) for key in ('outdoor', 'indoor') if ride_type in ('all', key)},
        'races': {'rides': len(races), 'typical': _typical(races) if races else None},
        'left_out': [{'reason': reason, 'count': left_out[reason]} for reason in REASONS if reason in left_out],
        'considered': considered, 'typical_rides': VARIABILITY_TYPICAL_RIDES, 'how': _how(),
        'rule_confirmed': confirmed('variability'),
    }
