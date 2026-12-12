"""Power profile built from the best efforts already saved on each ride.

Every value here comes from the rider's own rides. Durations with no saved
effort are left out rather than estimated from FTP.
"""
from datetime import timedelta

from training.services.best_efforts import DURABILITY_DURATIONS, DURABILITY_KJ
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


def _power_best(efforts, seconds, metric='power'):
    power = efforts.get(metric)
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
    recent_rides = recent_with_power = durability_rides = 0
    after_best = {}  # (kJ, seconds) -> (watts, ride name, start)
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
        after_kj = efforts.get('after_kj')
        if recent and has_power and isinstance(after_kj, dict):
            durability_rides += 1
            for kilojoules in DURABILITY_KJ:
                for seconds in DURABILITY_DURATIONS:
                    watts = _power_best(after_kj, seconds, str(kilojoules))
                    key = (kilojoules, seconds)
                    if watts is not None and (key not in after_best or watts > after_best[key][0]):
                        after_best[key] = (watts, name, started)

    weight = athlete.weight_kg if athlete.weight_kg and athlete.weight_kg > 0 else None
    return {
        'curve': [_point(s, label, kind, recent_best[s], weight)
                  for s, label, kind in CURVE_DURATIONS if s in recent_best],
        'peaks': [_point(s, label, kind, all_time_best[s], weight)
                  for s, label, kind in CURVE_DURATIONS if s in all_time_best],
        'durability': _durability(after_best, recent_best, durability_rides),
        'window_days': CURVE_WINDOW_DAYS,
        'rides_in_window': recent_rides,
        'rides_with_power': recent_with_power,
    }


def _durability(after_best, fresh_best, rides_analysed):
    """Best power after each level of work, beside the 90-day best for the same duration."""
    labels = {seconds: label for seconds, label, _ in CURVE_DURATIONS}
    levels = []
    for kilojoules in DURABILITY_KJ:
        efforts = []
        for seconds in DURABILITY_DURATIONS:
            if (kilojoules, seconds) not in after_best:
                continue
            watts, name, started = after_best[(kilojoules, seconds)]
            fresh = fresh_best.get(seconds, (None,))[0]
            efforts.append({
                'duration': labels[seconds],
                'seconds': seconds,
                'watts': round(watts),
                'fresh_watts': round(fresh) if fresh else None,
                'retention_pct': round(100 * watts / fresh) if fresh else None,
                'ride': name,
                'date': started.date().isoformat(),
            })
        if efforts:
            levels.append({'kj': kilojoules, 'efforts': efforts})
    return {'rides_analysed': rides_analysed, 'levels': levels}
