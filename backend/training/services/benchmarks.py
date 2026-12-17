"""A rider's benchmarks: a climb, a route name given to repeat rides, or a saved interval name, and every attempt at
one over time with its time, W/kg on the day, average heart rate and Efficiency Factor.

Efficiency Factor is power over average heart rate: normalized power for a whole ride (as Performance Trends
works it out), average power on a climb or a saved interval, where normalized power isn't kept. An attempt
is partial when it is under PARTIAL_SHARE of the benchmark's usual (median) distance or length. The best
attempt is the fastest on a climb or a route and the highest average power on a saved interval, which
usually has a set length. Rides confirmed as duplicates don't count; climbs count only on outdoor rides,
as on the Climbs page."""
import re
from statistics import median

from training.models import ClimbEffort, RecordedInterval

from .challenges import athlete_zone
from .trends import cycling_rides

KINDS = ('climb', 'route', 'interval')
PARTIAL_SHARE = 0.9
CLIMB_ID = re.compile(r'[0-9]{1,18}')


def name_key(name):
    """Names match whatever their case and spacing."""
    return ' '.join(name.casefold().split())


def _climb_efforts(athlete):
    return (ClimbEffort.objects.filter(climb__athlete=athlete, activity__in=cycling_rides(athlete, 'outdoor'))
            .select_related('activity', 'climb').order_by('activity__started_at', 'start_seconds', 'id'))


def _route_rides(athlete):
    return cycling_rides(athlete, None).exclude(route_label='').order_by('started_at', 'id')


def _intervals(athlete):
    return (RecordedInterval.objects.filter(activity__in=cycling_rides(athlete, None))
            .select_related('activity').order_by('activity__started_at', 'start_seconds', 'id'))


def benchmark_options(athlete):
    """Every benchmark the rider can pick, each kind newest attempt first."""
    zone = athlete_zone(athlete)
    climbs, routes, intervals = {}, {}, {}
    for effort in _climb_efforts(athlete):
        option = climbs.setdefault(effort.climb_id, {
            'kind': 'climb', 'key': str(effort.climb_id), 'name': '', 'distance_m': effort.climb.distance_m,
            'gain_m': effort.climb.gain_m, 'avg_grade': effort.climb.avg_grade, 'attempts': 0})
        option['attempts'] += 1
        option['latest'] = effort.activity.started_at
    for ride in _route_rides(athlete).only('route_label', 'started_at'):
        option = routes.setdefault(name_key(ride.route_label),
                                   {'kind': 'route', 'key': ride.route_label, 'name': ride.route_label, 'attempts': 0})
        option['attempts'] += 1
        option['latest'] = ride.started_at
    for interval in _intervals(athlete).only('name', 'activity__started_at'):
        option = intervals.setdefault(name_key(interval.name),
                                      {'kind': 'interval', 'key': interval.name, 'name': interval.name, 'attempts': 0})
        option['attempts'] += 1
        option['latest'] = interval.activity.started_at
    options = []
    for group in (climbs, routes, intervals):
        for option in sorted(group.values(), key=lambda option: option['latest'], reverse=True):
            options.append({**option, 'latest': option['latest'].astimezone(zone).date().isoformat()})
    return options


def _ratio(power, divisor, digits):
    return round(power / divisor, digits) if power is not None and divisor and divisor > 0 else None


def _attempt(ride, zone, weight_at, *, id, seconds, power, ef_power, hr, size, estimated=False, hr_unread=None):
    """One attempt. power is average power, for W/kg on the confirmed weight in force that day; ef_power is the
    power Efficiency Factor divides."""
    watts_per_kg = _ratio(power, weight_at(ride.started_at)[0], 2) if weight_at else None
    return {
        'id': id, 'ride_id': ride.id, 'ride_name': ride.name,
        'date': ride.started_at.astimezone(zone).date().isoformat(),
        'seconds': round(seconds), 'avg_power': round(power) if power is not None else None,
        'watts_per_kg': watts_per_kg, 'avg_hr': round(hr) if hr is not None else None,
        'efficiency_factor': _ratio(ef_power, hr, 2),
        'indoor': ride.sport_type == 'VirtualRide' or ride.is_indoor is True,
        'estimated_power': estimated and power is not None,
        'no_weight': power is not None and watts_per_kg is None,
        'hr_unread': hr_unread if hr is None else None,
        'size': size,
    }


def _climb_attempts(athlete, key, zone, weight_at):
    efforts = list(_climb_efforts(athlete).filter(climb_id=int(key))) if CLIMB_ID.fullmatch(key) else []
    if not efforts:
        return None, None
    climb = efforts[0].climb
    # Efforts saved before heart rate was read: 'pending' while their ride waits to be scanned again, else
    # 'unavailable' (the ride can't be read again, such as a FIT file that wasn't kept).
    attempts = [_attempt(effort.activity, zone, weight_at, id=f'climb-{effort.id}', seconds=effort.seconds,
                         power=effort.avg_power, ef_power=effort.avg_power, hr=effort.avg_hr, size=effort.distance_m,
                         hr_unread=None if effort.heart_rate_read
                         else 'pending' if not effort.activity.climbs_checked else 'unavailable')
                for effort in efforts]
    return {'kind': 'climb', 'key': key, 'name': '', 'distance_m': climb.distance_m, 'gain_m': climb.gain_m,
            'avg_grade': climb.avg_grade}, attempts


def _route_attempts(athlete, key, zone, weight_at):
    rides = [ride for ride in _route_rides(athlete) if name_key(ride.route_label) == name_key(key)]
    if not rides:
        return None, None
    attempts = [_attempt(ride, zone, weight_at, id=f'ride-{ride.id}', seconds=ride.duration_seconds,
                         power=ride.avg_power, ef_power=ride.normalized_power, hr=ride.avg_hr, size=ride.distance_km,
                         estimated=ride.avg_power_source == 'estimated')
                for ride in rides]
    return {'kind': 'route', 'key': rides[-1].route_label, 'name': rides[-1].route_label}, attempts


def _interval_attempts(athlete, key, zone, weight_at):
    intervals = [interval for interval in _intervals(athlete) if name_key(interval.name) == name_key(key)]
    if not intervals:
        return None, None

    def average(interval, metric):
        value = (interval.metrics or {}).get(metric) or {}
        return value.get('average') if isinstance(value, dict) else None

    attempts = []
    for interval in intervals:
        power, length = average(interval, 'power'), interval.end_seconds - interval.start_seconds
        attempts.append(_attempt(interval.activity, zone, weight_at, id=f'interval-{interval.id}', seconds=length,
                                 power=power, ef_power=power, hr=average(interval, 'heart_rate'), size=length))
    return {'kind': 'interval', 'key': intervals[-1].name, 'name': intervals[-1].name}, attempts


def benchmark_progress(athlete, kind, key):
    """The benchmark and every attempt at it, oldest first, with the best and latest named, or None when the
    rider has no counted attempt at it."""
    weight_at = athlete.setting_lookup('weight_kg') if athlete.performance_data_confirmed else None
    reader = {'climb': _climb_attempts, 'route': _route_attempts, 'interval': _interval_attempts}[kind]
    benchmark, attempts = reader(athlete, key, athlete_zone(athlete), weight_at)
    if benchmark is None:
        return None
    usual = median(attempt['size'] for attempt in attempts)
    for attempt in attempts:
        attempt['partial'] = bool(usual) and attempt.pop('size') < PARTIAL_SHARE * usual
    whole = [attempt for attempt in attempts if not attempt['partial']] or attempts
    if kind == 'interval':
        powered = [attempt for attempt in whole if attempt['avg_power'] is not None]
        best = max(powered, key=lambda attempt: attempt['avg_power']) if powered else None
    else:
        best = min(whole, key=lambda attempt: attempt['seconds'])
    return {
        'benchmark': {**benchmark, 'ef_power': 'normalized' if kind == 'route' else 'average',
                      'weight_confirmed': weight_at is not None},
        'attempts': attempts,
        'best_id': best and best['id'],
        'latest_id': attempts[-1]['id'],
    }
