"""Carbohydrate an hour on long rides against how much the rider faded late in them.

Two measures of fade, each from a value saved when the ride was analysed, so nothing here reads ride streams:
aerobic decoupling (aerobic_progress.saved_decoupling, the value the aerobic progress chart uses) and the best
20-minute power after 2,000 kJ as a share of that month's best fresh power (durability retention's rule in
performance.py). Rides are split at the carbohydrate an hour that best halves them, and each side's average fade is
compared. It is a pattern in the rider's own rides, not cause and effect.
"""
from datetime import timedelta

from .aerobic_progress import saved_decoupling
from .analysis_rules import FUELING_FADE_SECONDS, FUELING_MIN_RIDES_PER_SIDE, RETENTION_MONTHS, confirmed
from .challenges import athlete_zone
from .fueling import carbs_per_hour
from .performance import (
    RETENTION_KJ, TREND_DURATIONS, add_retention, month_fresh, power_after_retention_kj, retention_months,
    retention_pct, ride_power_bests,
)
from .trends import cycling_rides

# From the requirement: shorter rides rarely run low on carbohydrate.
MIN_MINUTES = 90
# Why a long ride is left out of both comparisons, in the order they are checked.
REASONS = ('no_log', 'no_power', 'not_analysed')
# Why a logged, analysed ride is left out of one comparison.
DECOUPLING_REASONS = ('no_heart_rate', 'no_steady_hour', 'not_worked_out')
RETENTION_REASONS = ('under_kj', 'no_fresh')


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0


def _ride_reason(carbs, avg_power, power_source, efforts):
    if carbs is None:
        return 'no_log'
    if not _number(avg_power) or power_source == 'estimated':
        return 'no_power'
    if not efforts.get('power'):
        return 'not_analysed'
    return None


def _decoupling(duration, avg_hr, efforts):
    """(percent, None) or (None, the DECOUPLING_REASONS entry saying why there is none)."""
    if not _number(avg_hr):
        return None, 'no_heart_rate'
    percent, status = saved_decoupling(duration, efforts)
    if status == 'measured':
        return percent, None
    return None, 'not_worked_out' if status in ('pending', 'unavailable') else 'no_steady_hour'


def _split(points):
    """The whole grams an hour that splits the rides most evenly into 'at or above' and 'below', or None when no
    split leaves FUELING_MIN_RIDES_PER_SIDE rides on each side."""
    best = None
    for grams in sorted({per_hour for per_hour, _ in points})[1:]:
        less = sum(per_hour < grams for per_hour, _ in points)
        more = len(points) - less
        if min(less, more) >= FUELING_MIN_RIDES_PER_SIDE and (best is None or abs(more - less) < best[1]):
            best = grams, abs(more - less)
    return best and best[0]


def _side(values, digits):
    average = sum(values) / len(values)
    return {'rides': len(values), 'average': round(average, digits) if digits else round(average)}


def _pattern(points, digits):
    """The average fade on each side of the carbohydrate split, or why there is no pattern to show yet."""
    base = {'rides': len(points), 'needed_per_side': FUELING_MIN_RIDES_PER_SIDE}
    if len(points) < 2 * FUELING_MIN_RIDES_PER_SIDE:
        return {'status': 'too_few', **base}
    grams = _split(points)
    if grams is None:
        # Enough rides, but too many logged at the same amount to split them into two groups.
        return {'status': 'too_alike', **base}
    return {'status': 'shown', **base, 'split_g_per_hour': grams,
            'more': _side([value for per_hour, value in points if per_hour >= grams], digits),
            'less': _side([value for per_hour, value in points if per_hour < grams], digits)}


def _left_out(groups, reasons):
    return [{'reason': reason, 'count': len(groups[reason]), 'rides': groups[reason][::-1]}
            for reason in reasons if groups[reason]]


def _how():
    minutes = FUELING_FADE_SECONDS // 60
    return (f'Rides of {MIN_MINUTES} minutes or more from the last {RETENTION_MONTHS} months count when you logged '
            f'carbohydrate on them and they have measured power. Carbohydrate an hour is what you logged divided by '
            f'the ride’s moving time. Decoupling (it needs heart rate too) compares power per heartbeat in the first '
            f'and second half of the ride’s longest steady hour or more, after a 10-minute warm-up: lower means less '
            f'drift. Power after {RETENTION_KJ:,} kJ is the ride’s best {minutes}-minute power once it had done that '
            f'much work, as a share of your best fresh {minutes}-minute power that month, as on the monthly retention '
            f'line: higher means less fade. Rides are split at the carbohydrate an hour that divides them most evenly, '
            f'and a pattern needs {FUELING_MIN_RIDES_PER_SIDE} rides on each side.')


def fueling_fade(athlete, now, ride_type='all'):
    """Long rides from the last RETENTION_MONTHS calendar months with their carbohydrate an hour, decoupling and power
    after RETENTION_KJ as a share of fresh; each comparison's pattern; and the rides left out, by reason."""
    zone = athlete_zone(athlete)
    months = retention_months(now.astimezone(zone).date())
    rows = cycling_rides(athlete, ride_type).filter(
        # A day's margin either side of the first month; the month check below is exact in the rider's zone.
        started_at__gte=now - timedelta(days=31 * RETENTION_MONTHS + 1), started_at__lte=now,
    ).order_by('started_at', 'pk').values_list(
        'pk', 'name', 'started_at', 'duration_seconds', 'carbs_g', 'avg_power', 'avg_power_source', 'avg_hr',
        'best_efforts', 'power_bests')
    retention = {}  # durability retention's monthly tally: every ride with power sets its month's fresh best
    long_rides = []
    for pk, name, started, duration, carbs, power, source, heart, efforts, power_bests in rows.iterator():
        month = started.astimezone(zone).date().replace(day=1)
        if month < months[0]:
            continue
        efforts = efforts if isinstance(efforts, dict) else {}
        bests = ride_power_bests(efforts, power_bests, TREND_DURATIONS)
        if bests:
            add_retention(retention, month, bests, efforts.get('after_kj'))
        if (duration or 0) >= MIN_MINUTES * 60:
            long_rides.append((pk, name, started, month, duration, carbs, power, source, heart, efforts))

    left_out = {reason: [] for reason in REASONS + DECOUPLING_REASONS + RETENTION_REASONS}
    rides, decoupling_points, retention_points = [], [], []
    for pk, name, started, month, duration, carbs, power, source, heart, efforts in long_rides:
        ride = {'id': pk, 'name': name, 'date': started.astimezone(zone).date().isoformat()}
        reason = _ride_reason(carbs, power, source, efforts)
        if reason:
            left_out[reason].append(ride)
            continue
        per_hour = carbs_per_hour(carbs, duration)
        decoupling, missing = _decoupling(duration, heart, efforts)
        if missing:
            left_out[missing].append(ride)
        else:
            decoupling_points.append((per_hour, decoupling))
        after = power_after_retention_kj(efforts.get('after_kj'), FUELING_FADE_SECONDS)
        fresh = month_fresh(retention, month, FUELING_FADE_SECONDS)
        share = retention_pct(after, fresh) if after is not None else None
        # No effort that long after the work, or (rarely) no fresh best that month to compare it with.
        share_missing = None if share is not None else 'under_kj' if after is None else 'no_fresh'
        if share_missing:
            left_out[share_missing].append(ride)
        else:
            retention_points.append((per_hour, share))
        rides.append({**ride, 'carbs_per_hour': per_hour, 'decoupling': decoupling, 'decoupling_missing': missing,
                      'retention_pct': share,
                      'retention_missing': share_missing})
    return {
        'min_minutes': MIN_MINUTES, 'months': RETENTION_MONTHS, 'kj': RETENTION_KJ, 'seconds': FUELING_FADE_SECONDS,
        'considered': len(long_rides), 'rides': rides[::-1],
        'left_out': _left_out(left_out, REASONS),
        'decoupling': {**_pattern(decoupling_points, 1), 'left_out': _left_out(left_out, DECOUPLING_REASONS)},
        'retention': {**_pattern(retention_points, 0), 'left_out': _left_out(left_out, RETENTION_REASONS)},
        'confirmed': confirmed('fueling_fade'), 'how': _how(),
    }
