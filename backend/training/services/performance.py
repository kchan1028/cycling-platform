"""Power profile built from the best efforts already saved on each ride.

Every value here comes from the rider's own rides. Durations with no saved
effort are left out rather than estimated from FTP.
"""
from datetime import timedelta

from training.services.trends import cycling_rides

# (seconds, label shown to the rider, what the duration mostly tests)
CURVE_DURATIONS = (
    (5, '5s', 'Sprint'),
    (60, '1m', 'Anaerobic'),
    (300, '5m', 'VO2max'),
    (1200, '20m', 'Threshold'),
    (3600, '1h', 'Hour'),
)
CURVE_WINDOW_DAYS = 90


def _power_best(efforts, seconds):
    power = efforts.get('power')
    entry = power.get(str(seconds)) if isinstance(power, dict) else None
    value = entry.get('value') if isinstance(entry, dict) else None
    return value if type(value) in (int, float) and value > 0 else None


def _point(seconds, label, kind, best, weight_kg):
    watts, name, started = best
    return {
        'duration': label,
        'seconds': seconds,
        'label': kind,
        'watts': round(watts),
        'w_kg': round(watts / weight_kg, 1) if weight_kg else None,
        'ride': name,
        'date': started.date().isoformat(),
    }


def power_profile(athlete, now):
    """Best power over the last 90 days (the curve) and over all saved rides (the peaks)."""
    since = now - timedelta(days=CURVE_WINDOW_DAYS)
    recent_best, all_time_best = {}, {}
    recent_rides = recent_with_power = 0
    # A ride dated after now (a wrong device clock) is left out of every figure.
    rides = cycling_rides(athlete, 'all').filter(started_at__lte=now).values_list('name', 'started_at', 'best_efforts')
    for name, started, efforts in rides.iterator():
        recent = started >= since
        recent_rides += recent
        if not isinstance(efforts, dict) or not efforts.get('power'):
            continue
        has_power = False
        for seconds, _, _ in CURVE_DURATIONS:
            watts = _power_best(efforts, seconds)
            if watts is None:
                continue
            has_power = True
            if seconds not in all_time_best or watts > all_time_best[seconds][0]:
                all_time_best[seconds] = (watts, name, started)
            if recent and (seconds not in recent_best or watts > recent_best[seconds][0]):
                recent_best[seconds] = (watts, name, started)
        recent_with_power += recent and has_power

    weight = athlete.weight_kg if athlete.weight_kg and athlete.weight_kg > 0 else None
    return {
        'curve': [_point(s, label, kind, recent_best[s], weight)
                  for s, label, kind in CURVE_DURATIONS if s in recent_best],
        'peaks': [_point(s, label, kind, all_time_best[s], weight)
                  for s, label, kind in CURVE_DURATIONS if s in all_time_best],
        'window_days': CURVE_WINDOW_DAYS,
        'rides_in_window': recent_rides,
        'rides_with_power': recent_with_power,
    }
