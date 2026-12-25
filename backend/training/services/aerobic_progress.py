"""Efficiency Factor ride by ride and aerobic decoupling per long steady ride, from steady endurance rides only.

Efficiency Factor is normalized power divided by average heart rate. A ride counts only when it passes the steady-ride
rule in analysis_rules.py, so a hard or short ride can't hide the trend. Indoor and outdoor rides are kept apart, since
heat and airflow change heart rate. Each ride's decoupling was saved when it was analysed (best_efforts.DECOUPLING),
so nothing here reads ride streams.
"""
from datetime import timedelta
from statistics import mean

from .aerobic_decoupling import MIN_STEADY_SECONDS
from .analysis_rules import (
    DECOUPLING_GOOD_PCT, STEADY_INTENSITY_BAND, STEADY_MAX_ABOVE_ENDURANCE, STEADY_MAX_VARIABILITY, STEADY_MIN_MINUTES,
    TREND_CHANGE_PCT, TREND_MIN_DAYS, TREND_MIN_RIDES, confirmed,
)
from .best_efforts import DECOUPLING
from .effort_backfill import DECOUPLING_UNAVAILABLE
from .ride_zones import POWER_LEVELS
from .trends import cycling_rides

ROLLING_DAYS = 28
WINDOW_DAYS = 365
# Why a ride isn't a steady endurance ride, in the order the rule checks them.
REASONS = ('short', 'no_power_or_heart_rate', 'not_analysed', 'no_zones', 'uneven', 'hard', 'easy')


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def steady_reason(duration, avg_power, normalized_power, avg_hr, power_source, efforts):
    """None when the ride is a steady endurance ride, else the first reason in REASONS it isn't."""
    if duration < STEADY_MIN_MINUTES * 60:
        return 'short'
    if not (_number(avg_power) and _number(normalized_power) and _number(avg_hr)) or power_source == 'estimated':
        return 'no_power_or_heart_rate'
    if not isinstance(efforts, dict) or not efforts.get('power'):
        return 'not_analysed'
    record = efforts.get('power_zones')
    seconds = record.get('seconds') if isinstance(record, dict) else None
    if (not isinstance(seconds, list) or len(seconds) != len(POWER_LEVELS) or not all(_number(v) or v == 0 for v in seconds)
            or not sum(seconds) or not _number(record.get('ftp'))):
        return 'no_zones'
    if normalized_power / avg_power > STEADY_MAX_VARIABILITY:
        return 'uneven'
    intensity = normalized_power / record['ftp']
    # Zones 1 and 2 are recovery and endurance; everything above is tempo or harder.
    if intensity > STEADY_INTENSITY_BAND[1] or sum(seconds[2:]) / sum(seconds) > STEADY_MAX_ABOVE_ENDURANCE:
        return 'hard'
    if intensity < STEADY_INTENSITY_BAND[0]:
        return 'easy'
    return None


def lacks_only_zones(duration, avg_power, normalized_power, avg_hr, power_source, efforts, ftp):
    """Whether a ride has no saved power zones but passes every other part of the steady-ride rule at this FTP, so
    working its zones out could make it count."""
    ride = (duration, avg_power, normalized_power, avg_hr, power_source)
    if not _number(ftp) or steady_reason(*ride, efforts) != 'no_zones':
        return False
    all_endurance = {'ftp': ftp, 'seconds': [0, 1] + [0] * (len(POWER_LEVELS) - 2)}
    return steady_reason(*ride, {**efforts, 'power_zones': all_endurance}) is None


def saved_decoupling(duration, efforts):
    """(percent or None, status): 'measured'; 'short' (under the steady hour decoupling needs); 'none' (no steady
    hour found); 'unavailable' (the recording couldn't be read again); 'pending' (analysed before decoupling was saved)."""
    if duration < MIN_STEADY_SECONDS:
        return None, 'short'
    if DECOUPLING not in efforts:
        return None, 'unavailable' if efforts.get(DECOUPLING_UNAVAILABLE) else 'pending'
    value = efforts[DECOUPLING]
    if isinstance(value, dict) and isinstance(value.get('percent'), (int, float)):
        return value['percent'], 'measured'
    return None, 'none'


def _trend(rides):
    """The first and latest ROLLING_DAYS averages for one setting, or why there are too few rides to name a trend."""
    if len(rides) < TREND_MIN_RIDES or (rides[-1]['_at'] - rides[0]['_at']).days < TREND_MIN_DAYS:
        return {'status': 'too_few', 'rides': len(rides), 'needed': TREND_MIN_RIDES, 'needed_days': TREND_MIN_DAYS}
    window = timedelta(days=ROLLING_DAYS)
    # Full precision throughout, so rounding can't tip a change over TREND_CHANGE_PCT; rounded only for display.
    first = mean(ride['_ef'] for ride in rides if ride['_at'] < rides[0]['_at'] + window)
    latest = rides[-1]['_rolling']
    # Rounded well below display precision first, so float error can't make a change of exactly the threshold read as flat.
    change = round((latest - first) / first * 100, 9)
    status = 'up' if change >= TREND_CHANGE_PCT else 'down' if change <= -TREND_CHANGE_PCT else 'flat'
    return {'status': status, 'rides': len(rides), 'since': rides[0]['date'], 'first': round(first, 2),
            'latest': round(latest, 2), 'change_pct': round(change, 1)}


def _how(athlete):
    low, high = STEADY_INTENSITY_BAND
    ftp = athlete.ftp if athlete.performance_data_confirmed and _number(athlete.ftp) else None
    watts = f' ({round(ftp * low)} to {round(ftp * high)} W normalized power at your FTP of {ftp:g} W)' if ftp else ''
    return (f'A ride counts when power and heart rate were both measured and it has at least {STEADY_MIN_MINUTES} minutes '
            f'of riding, an intensity of {low:.2f} to {high:.2f} of the FTP in force that day{watts}, smooth power '
            f'(normalized power no more than {STEADY_MAX_VARIABILITY:.2f} times average power) and no more than '
            f'{round(STEADY_MAX_ABOVE_ENDURANCE * 100)}% of its time above the endurance zone. Efficiency Factor is '
            f'normalized power divided by average heart rate; the line is the average of the steady rides in the '
            f'{ROLLING_DAYS} days up to each ride. Decoupling compares power per heartbeat in the first and second half '
            f'of the ride’s longest steady hour or more, after a 10-minute warm-up. A trend needs {TREND_MIN_RIDES} '
            f'steady rides at least {TREND_MIN_DAYS} days apart, and a change of {TREND_CHANGE_PCT}% or more between '
            f'the first and latest {ROLLING_DAYS}-day averages.')


def aerobic_progress(athlete, now, zone, ride_type='all'):
    """Steady rides from the last WINDOW_DAYS with their Efficiency Factor, rolling average and decoupling; a trend for
    each setting (indoor, outdoor) the ride type covers; and the rides left out, by reason."""
    rows = cycling_rides(athlete, ride_type).filter(
        started_at__gt=now - timedelta(days=WINDOW_DAYS), started_at__lte=now,
    ).order_by('started_at', 'pk').values_list(
        'pk', 'name', 'started_at', 'sport_type', 'is_indoor', 'duration_seconds', 'avg_power', 'normalized_power',
        'avg_hr', 'avg_power_source', 'best_efforts')
    steady = {'outdoor': [], 'indoor': []}
    left_out = {reason: [] for reason in REASONS}
    for pk, name, started, sport, is_indoor, duration, power, normalized, heart, source, efforts in rows.iterator():
        ride = {'id': pk, 'name': name, 'date': started.astimezone(zone).date().isoformat()}
        reason = steady_reason(duration, power, normalized, heart, source, efforts)
        if reason:
            left_out[reason].append(ride)
            continue
        setting = 'indoor' if sport == 'VirtualRide' or is_indoor else 'outdoor'
        percent, status = saved_decoupling(duration, efforts)
        steady[setting].append({**ride, 'indoor': setting == 'indoor', 'ef': round(normalized / heart, 2),
                                'decoupling': percent, 'decoupling_status': status, '_at': started,
                                '_ef': normalized / heart})
    window = timedelta(days=ROLLING_DAYS)
    trends = {}
    for setting, rides in steady.items():
        for index, ride in enumerate(rides):
            ride['_rolling'] = mean(other['_ef'] for other in rides[:index + 1] if other['_at'] > ride['_at'] - window)
            ride['rolling_ef'] = round(ride['_rolling'], 2)
        if ride_type in ('all', setting):
            trends[setting] = _trend(rides)
    rides = sorted((ride for rides in steady.values() for ride in rides), key=lambda ride: ride['_at'])
    for ride in rides:
        for key in ('_at', '_ef', '_rolling'):
            del ride[key]
    return {
        'window_days': WINDOW_DAYS, 'rolling_days': ROLLING_DAYS, 'decoupling_good_pct': DECOUPLING_GOOD_PCT,
        'rides': rides, 'trends': trends, 'considered': len(rides) + sum(len(group) for group in left_out.values()),
        'left_out': [{'reason': reason, 'count': len(group), 'rides': group[::-1]}
                     for reason, group in left_out.items() if group],
        'rule_confirmed': confirmed('aerobic_progress'), 'how': _how(athlete),
    }
