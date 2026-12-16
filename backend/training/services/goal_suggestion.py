"""A goal suggested for the power profile's limiter: the duration the rider is relatively weakest at.

The rule, kept here only: the target is the rider's best for that duration in the last 90 days (the value the goal
chart shows today) plus the larger of a modest fixed gain (MIN_GAIN, 3%) and the rider's own trend carried on for
the 12 weeks, at most MAX_GAIN (10%), within the goal limits. The date is SUGGESTION_WEEKS out. It's in W/kg when the
rider has confirmed their weight, else in watts. Nothing is saved: the suggestion pre-fills the goal form, and the
rider or coach changes it as they like before saving it through the usual goal save.

No suggestion ({'suggestion': None, 'reason': ...}) without training data consent ('no_consent'), when the latest
90-day profile has too little data ('few_rides', 'no_20_min', 'few_durations'), when it names no limiter
('no_limiter'), or without a measured best for the limiter's duration ('no_best')."""
from datetime import timedelta

from .goals import DAYS_PER_MONTH, LIMITS, history, per_kg, rounded, rounded_rate, trend, values_at
from .power_profile import DURATIONS, power_profile_shape
from .season_analysis import rider_zone

SUGGESTION_WEEKS = 12
MIN_GAIN = 0.03
MAX_GAIN = 0.10


def suggest(athlete, now):
    """{'suggestion': {metric, target, target_date, limiter, best, gain_pct, trend_per_month, basis}, 'reason': None},
    or {'suggestion': None, 'reason': why}."""
    if not athlete.has_health_consent:
        return _none('no_consent')
    latest = power_profile_shape(athlete, now)['periods'][0]
    if not latest['judged']:
        return _none(latest['reason'])
    if not latest['limiters']:
        return _none('no_limiter')
    # The weakest limiter; on a tie, the shorter duration.
    seconds = min(latest['limiters'], key=lambda s: (latest['relative'][s], s))
    metric = f"{'w' if athlete.performance_data_confirmed else 'p'}{seconds}"
    best = values_at(athlete, metric, [now])[0]
    if best is None:
        return _none('no_best')

    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    target_date = today + timedelta(weeks=SUGGESTION_WEEKS)
    fitted = trend(history(athlete, metric, today, now, zone), today, target_date)
    trend_gain = fitted['per_day'] * (target_date - today).days if fitted else 0
    gain = min(max(best * MIN_GAIN, trend_gain), best * MAX_GAIN)
    low, high = LIMITS[metric]
    target = rounded(metric, min(max(best + gain, low), high))
    shown = rounded(metric, best)
    label = next(label for s, label, _ in DURATIONS if s == seconds)
    unit = 'W/kg' if per_kg(metric) else 'W'
    gain_pct = round(100 * (target - shown) / shown, 1)
    if fitted and trend_gain > best * MAX_GAIN:
        source = 'the trend over 12 weeks, capped at 10%'
    elif fitted and trend_gain > best * MIN_GAIN:
        source = 'the trend over 12 weeks'
    else:
        source = 'a modest gain for 12 weeks'
    # Worded without "you", as the rider and their coach both read it.
    basis = f'{label} is the relative limiter. Best {label} in the last 90 days: {shown:g} {unit}. The target adds {gain_pct:g}%, {source}.'
    return {'suggestion': {
        'metric': metric, 'target': target, 'target_date': target_date.isoformat(), 'limiter': seconds,
        'best': shown, 'gain_pct': gain_pct,
        'trend_per_month': rounded_rate(metric, fitted['per_day'] * DAYS_PER_MONTH) if fitted else None,
        'basis': basis,
    }, 'reason': None}


def _none(reason):
    return {'suggestion': None, 'reason': reason}
