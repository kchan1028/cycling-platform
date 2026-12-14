"""Power profile built from the best efforts already saved on each ride.

Every value here comes from the rider's own rides. Durations with no saved
effort are left out rather than estimated from FTP.
"""
from datetime import timedelta
from math import isfinite

from training.services.best_efforts import DURABILITY_DURATIONS, DURABILITY_KJ
from training.services.challenges import athlete_zone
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
# Effort lengths the durability trend plots against the work done before them.
TREND_DURATIONS = (300, 1200)


def _power_best(efforts, seconds, metric='power', *, allow_zero=False):
    power = efforts.get(metric)
    entry = power.get(str(seconds)) if isinstance(power, dict) else None
    value = entry.get('value') if isinstance(entry, dict) else None
    if type(value) not in (int, float) or not isfinite(value) or value < 0:
        return None
    return value if allow_zero or value > 0 else None


def _legacy_best(power_bests, seconds):
    """Strava's own power best for the duration, saved at import (the key format Trends uses)."""
    key = f'{seconds // 60}min' if seconds % 60 == 0 else f'{seconds}s'
    value = power_bests.get(key) if isinstance(power_bests, dict) else None
    return value if type(value) in (int, float) and isfinite(value) and value > 0 else None


def _point(seconds, label, kind, best, weight_kg, zone):
    watts, name, started = best
    return {
        'duration': label,
        'seconds': seconds,
        'label': kind,
        'watts': round(watts),
        'w_kg': round(watts / weight_kg, 1) if weight_kg else None,
        # The weight that W/kg used: the one in force on the effort's day.
        'weight_kg': weight_kg,
        'ride': name,
        'date': started.astimezone(zone).date().isoformat(),
    }


def power_profile(athlete, now):
    """Best power over the last 90 days (the curve) and over all saved rides (the peaks)."""
    since = now - timedelta(days=CURVE_WINDOW_DAYS)
    recent_best, all_time_best = {}, {}
    recent_rides = recent_with_power = durability_rides = 0
    after_best = {}  # (kJ, seconds) -> (watts, ride name, start)
    after_points = []  # (ride id, name, start, kJ, seconds, watts): one per ride, work level and trend duration
    # A ride dated after now (a wrong device clock) is left out of every figure.
    rides = cycling_rides(athlete, 'all').filter(started_at__lte=now).values_list(
        'id', 'name', 'started_at', 'best_efforts', 'power_bests')
    for ride_id, name, started, efforts, power_bests in rides.iterator():
        recent = started >= since
        recent_rides += recent
        efforts = efforts if isinstance(efforts, dict) else {}
        has_power = False
        for seconds, _, _ in CURVE_DURATIONS:
            # Strava's own best stays when samples with gaps give a lower value, as in Trends.
            found = [w for w in (_power_best(efforts, seconds), _legacy_best(power_bests, seconds)) if w is not None]
            if not found:
                continue
            watts = max(found)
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
                    watts = _power_best(after_kj, seconds, str(kilojoules), allow_zero=True)
                    key = (kilojoules, seconds)
                    if watts is not None and (key not in after_best or watts > after_best[key][0]):
                        after_best[key] = (watts, name, started)
                    if watts is not None and seconds in TREND_DURATIONS:
                        after_points.append((ride_id, name, started, kilojoules, seconds, watts))

    zone = athlete_zone(athlete)
    weight_at = athlete.setting_lookup('weight_kg')

    def weight_on(started):
        # The weight in force when the effort's ride started, so an old best keeps the W/kg it had.
        if not athlete.performance_data_confirmed:
            return None
        weight, _ = weight_at(started)
        return weight if weight and weight > 0 else None

    return {
        'curve': [_point(s, label, kind, recent_best[s], weight_on(recent_best[s][2]), zone)
                  for s, label, kind in CURVE_DURATIONS if s in recent_best],
        'peaks': [_point(s, label, kind, all_time_best[s], weight_on(all_time_best[s][2]), zone)
                  for s, label, kind in CURVE_DURATIONS if s in all_time_best],
        'durability': _durability(after_best, recent_best, durability_rides, zone),
        'durability_trend': _durability_trend(after_points, weight_on, zone),
        'window_days': CURVE_WINDOW_DAYS,
        'rides_in_window': recent_rides,
        'rides_with_power': recent_with_power,
    }


def _durability_trend(points, weight_on, zone):
    """Each ride's best 5 and 20-minute power after each level of work, with kJ/kg from that ride's weight."""
    trend = []
    for ride_id, name, started, kilojoules, seconds, watts in sorted(points, key=lambda point: (point[2], point[3])):
        weight = weight_on(started)
        trend.append({
            'ride_id': ride_id,
            'ride': name,
            'date': started.astimezone(zone).date().isoformat(),
            'seconds': seconds,
            'kj': kilojoules,
            'kj_per_kg': round(kilojoules / weight, 1) if weight else None,
            'watts': round(watts),
        })
    return {'rides': len({point['ride_id'] for point in trend}), 'points': trend}


def _durability(after_best, fresh_best, rides_analysed, zone):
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
                'date': started.astimezone(zone).date().isoformat(),
            })
        if efforts:
            levels.append({'kj': kilojoules, 'efforts': efforts})
    return {'rides_analysed': rides_analysed, 'levels': levels}
