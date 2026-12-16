"""A goal suggested for the power profile's limiter: the duration the rider is relatively weakest at.

The rule (its values in analysis_rules): the target is the rider's best for that duration in the last 90 days (the value the goal
chart shows today) plus the larger of a modest fixed gain (MIN_GAIN, 3%) and the rider's own trend carried on for
the 12 weeks, at most MAX_GAIN (10%), within the goal limits. The date is SUGGESTION_WEEKS out. It's in W/kg when the
rider has confirmed their weight, else in watts. Nothing is saved: the suggestion pre-fills the goal form, and the
rider or coach changes it as they like before saving it through the usual goal save.

No suggestion ({'suggestion': None, 'reason': ...}) without training data consent ('no_consent'), when the latest
90-day profile has too little data ('few_rides', 'no_20_min', 'few_durations'), when it names no limiter
('no_limiter'), or without a measured best for the limiter's duration ('no_best')."""
from datetime import timedelta

from . import analysis_rules as rules
from .goals import DAYS_PER_MONTH, LIMITS, history, per_kg, rounded, rounded_rate, trend, values_at
from .power_profile import DURATIONS, power_profile_shape
from .season_analysis import rider_zone

SUGGESTION_WEEKS = rules.GOAL_WEEKS
MIN_GAIN = rules.GOAL_MIN_GAIN
MAX_GAIN = rules.GOAL_MAX_GAIN


def suggest(athlete, now):
    """{'suggestion': {metric, target, target_date, limiter, best, gain_pct, trend_per_month, basis, how, rule_confirmed},
    'reason': None},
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
    weeks, low_pct, high_pct = SUGGESTION_WEEKS, round(100 * MIN_GAIN), round(100 * MAX_GAIN)
    if fitted and trend_gain > best * MAX_GAIN:
        source = f'the trend over {weeks} weeks, capped at {high_pct}%'
    elif fitted and trend_gain > best * MIN_GAIN:
        source = f'the trend over {weeks} weeks'
    else:
        source = f'a modest gain for {weeks} weeks'
    amount = lambda value: f'{rounded(metric, value):g} {unit}'
    start = f'The target is the best {label} in the last 90 days, {amount(best)}, plus'
    cap = f'at most {high_pct}% ({amount(best * MAX_GAIN)})'
    if fitted:
        trend_text = f'{"+" if trend_gain >= 0 else ""}{amount(trend_gain)}'
        how = (f'{start} the larger of {low_pct}% ({amount(best * MIN_GAIN)}) and the trend in this measure carried '
               f'on for {weeks} weeks ({trend_text}), {cap}.')
    else:
        how = (f'{start} {low_pct}% ({amount(best * MIN_GAIN)}): there are too few values for a trend yet, which '
               f'could raise it to {cap}.')
    how += f' The date is {weeks} weeks from today.'
    if not low <= best + gain <= high:
        how += f' Targets are kept between {amount(low)} and {amount(high)}.'
    # Worded without "you", as the rider and their coach both read it.
    basis = f'{label} is the relative limiter. Best {label} in the last 90 days: {shown:g} {unit}. The target adds {gain_pct:g}%, {source}.'
    return {'suggestion': {
        'metric': metric, 'target': target, 'target_date': target_date.isoformat(), 'limiter': seconds,
        'best': shown, 'gain_pct': gain_pct,
        'trend_per_month': rounded_rate(metric, fitted['per_day'] * DAYS_PER_MONTH) if fitted else None,
        'basis': basis, 'how': how, 'rule_confirmed': rules.confirmed('suggested_goal'),
    }, 'reason': None}


def _none(reason):
    return {'suggestion': None, 'reason': reason}
