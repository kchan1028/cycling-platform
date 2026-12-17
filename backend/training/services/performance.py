"""Power profile built from the best efforts already saved on each ride.

Every value here comes from the rider's own rides. Durations with no saved
effort are left out rather than estimated from FTP.
"""
from datetime import timedelta
from math import isfinite

from training.services import analysis_rules as rules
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
# The trend marks efforts from this many recent days apart from the same span before them.
RECENT_DAYS = CURVE_WINDOW_DAYS // 2
# The monthly retention line: power after this much work as a share of that month's fresh best.
RETENTION_KJ = 2000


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


def ride_power_bests(efforts, power_bests, durations):
    """One ride's best power (W) for each duration it has, keyed by seconds."""
    efforts = efforts if isinstance(efforts, dict) else {}
    # Strava's own best is dropped once the rider corrected the ride's power.
    legacy_ok = 'power' not in efforts.get('corrected_sensors', [])
    bests = {}
    for seconds in durations:
        # Strava's own best stays when samples with gaps give a lower value, as in Trends.
        found = [w for w in (_power_best(efforts, seconds), _legacy_best(power_bests, seconds) if legacy_ok else None)
                 if w is not None]
        if found:
            bests[seconds] = max(found)
    return bests


def effort_weight(athlete):
    """A function giving the weight in force when a ride started, so an old best keeps the W/kg it had.

    None until the rider has confirmed their numbers, or when no weight was saved for that day.
    """
    weight_at = athlete.setting_lookup('weight_kg')

    def weight_on(started):
        if not athlete.performance_data_confirmed:
            return None
        weight, _ = weight_at(started)
        return weight if weight and weight > 0 else None
    return weight_on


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


def power_profile(athlete, now, ride_type='all'):
    """Best power over the last 90 days (the curve) and over all saved rides (the peaks)."""
    since = now - timedelta(days=CURVE_WINDOW_DAYS)
    zone = athlete_zone(athlete)
    months = retention_months(now.astimezone(zone).date())
    month_since = months[0]
    retention = {}  # (month, seconds) -> [best after RETENTION_KJ, rides with one, best fresh]
    recent_best, all_time_best = {}, {}
    recent_rides = recent_with_power = durability_rides = 0
    after_best = {}  # (kJ, seconds) -> (watts, ride name, start)
    after_points = []  # (ride id, name, start, kJ, seconds, watts): one per ride, work level and trend duration
    # A ride dated after now (a wrong device clock) is left out of every figure.
    rides = cycling_rides(athlete, ride_type).filter(started_at__lte=now).values_list(
        'id', 'name', 'started_at', 'best_efforts', 'power_bests')
    for ride_id, name, started, efforts, power_bests in rides.iterator():
        recent = started >= since
        recent_rides += recent
        efforts = efforts if isinstance(efforts, dict) else {}
        bests = ride_power_bests(efforts, power_bests, [seconds for seconds, _, _ in CURVE_DURATIONS])
        has_power = bool(bests)
        for seconds, watts in bests.items():
            if seconds not in all_time_best or watts > all_time_best[seconds][0]:
                all_time_best[seconds] = (watts, name, started)
            if recent and (seconds not in recent_best or watts > recent_best[seconds][0]):
                recent_best[seconds] = (watts, name, started)
        recent_with_power += recent and has_power
        after_kj = efforts.get('after_kj')
        month = started.astimezone(zone).date().replace(day=1)
        if has_power and month >= month_since:
            add_retention(retention, month, bests, after_kj)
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

    weight_on = effort_weight(athlete)

    return {
        'curve': [_point(s, label, kind, recent_best[s], weight_on(recent_best[s][2]), zone)
                  for s, label, kind in CURVE_DURATIONS if s in recent_best],
        'peaks': [_point(s, label, kind, all_time_best[s], weight_on(all_time_best[s][2]), zone)
                  for s, label, kind in CURVE_DURATIONS if s in all_time_best],
        'durability': _durability(after_best, recent_best, durability_rides, zone),
        'durability_trend': _durability_trend(after_points, weight_on, zone, now - timedelta(days=RECENT_DAYS)),
        'durability_retention': _durability_retention(retention, months),
        'window_days': CURVE_WINDOW_DAYS,
        'rides_in_window': recent_rides,
        'rides_with_power': recent_with_power,
    }


def retention_months(today):
    """The first day of each of the last RETENTION_MONTHS calendar months, oldest first."""
    months = [today.replace(day=1)]
    while len(months) < rules.RETENTION_MONTHS:
        months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
    return months


def add_retention(retention, month, bests, after_kj):
    """Count one ride towards its month: its fresh bests, and its power after RETENTION_KJ when it got there."""
    after = after_kj if isinstance(after_kj, dict) else {}
    for seconds in TREND_DURATIONS:
        entry = retention.setdefault((month, seconds), [None, 0, None])
        if seconds in bests:
            entry[2] = max(entry[2] or 0, bests[seconds])
        watts = power_after_retention_kj(after, seconds)
        if watts is not None:
            entry[0] = watts if entry[0] is None else max(entry[0], watts)
            entry[1] += 1


def power_after_retention_kj(after_kj, seconds):
    """A ride's best power (W) for the duration after RETENTION_KJ of work, from its saved after_kj, or None."""
    return _power_best(after_kj if isinstance(after_kj, dict) else {}, seconds, str(RETENTION_KJ), allow_zero=True)


def month_fresh(retention, month, seconds):
    """The month's best fresh power for the duration, from add_retention's tally, or None."""
    return retention.get((month, seconds), (None, 0, None))[2]


def retention_pct(watts, fresh):
    """Power after work as a whole-number share of fresh power, or None without a fresh best."""
    return round(100 * watts / fresh) if fresh else None


def _durability_retention(retention, months):
    """Each month's best 5 and 20-minute power after RETENTION_KJ as a share of that month's best fresh power.

    A month with fewer than RETENTION_MIN_RIDES rides that reached the work keeps its ride count but no share.
    """
    rows = []
    for month in months:
        durations = []
        for seconds in TREND_DURATIONS:
            after, rides, fresh = retention.get((month, seconds), (None, 0, None))
            shown = rides >= rules.RETENTION_MIN_RIDES and fresh
            durations.append({
                'seconds': seconds,
                'rides': rides,
                'watts': round(after) if shown else None,
                'fresh_watts': round(fresh) if shown else None,
                'retention_pct': retention_pct(after, fresh) if shown else None,
            })
        rows.append({'month': month.isoformat()[:7], 'durations': durations})
    return {'kj': RETENTION_KJ, 'min_rides': rules.RETENTION_MIN_RIDES,
            'confirmed': rules.confirmed('durability_retention'), 'months': rows}


def _durability_trend(points, weight_on, zone, recent_since):
    """Each ride's best 5 and 20-minute power after each level of work, with kJ/kg from that ride's weight.

    'recent' marks the efforts from the last RECENT_DAYS, apart from the RECENT_DAYS before them.
    """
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
            'recent': started >= recent_since,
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
                'retention_pct': retention_pct(watts, fresh),
                'ride': name,
                'date': started.astimezone(zone).date().isoformat(),
            })
        if efforts:
            levels.append({'kj': kilojoules, 'efforts': efforts})
    return {'rides_analysed': rides_analysed, 'levels': levels}


# The Performance tiles compare the latest stretch of this many days with the one before.
COMPARISON_DAYS = 28


def period_comparison(athlete, now, form_today, form_before, ride_type='all'):
    """Efficiency factor, cadence and form for the last COMPARISON_DAYS against the stretch before.

    Efficiency uses only rides with both normalized power and heart rate, so its two averages
    describe the same rides. Form compares today with the same day COMPARISON_DAYS earlier.
    """
    span = timedelta(days=COMPARISON_DAYS)
    rides = list(cycling_rides(athlete, ride_type).filter(started_at__gt=now - 2 * span, started_at__lte=now)
                 .values_list('started_at', 'normalized_power', 'avg_hr', 'avg_cadence'))

    def period(recent):
        chosen = [ride for ride in rides if (ride[0] > now - span) == recent]
        paired = [(power, heart) for _, power, heart, _ in chosen if power and heart]
        cadences = [cadence for *_, cadence in chosen if cadence]
        efficiency = round(sum(p for p, _ in paired) / sum(h for _, h in paired), 2) if paired else None
        return ({'value': efficiency, 'rides': len(paired)},
                {'value': round(sum(cadences) / len(cadences), 1) if cadences else None, 'rides': len(cadences)})

    (efficiency_now, cadence_now), (efficiency_before, cadence_before) = period(True), period(False)
    return {
        'days': COMPARISON_DAYS,
        'efficiency': {'current': efficiency_now, 'previous': efficiency_before},
        'cadence': {'current': cadence_now, 'previous': cadence_before},
        'form': {'current': form_today,
                 'previous': form_before},
    }
