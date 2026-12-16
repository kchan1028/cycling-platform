"""Progress toward a rider's goal (an FTP, W/kg or critical power to reach by a date).

The values come from what the app already keeps: the confirmed FTP and weight in force at each month's end
(their dated history), and critical power from the accepted test or the fit to the 90 days of efforts before each
month's end. On track means a straight line fitted (least squares) through the last six months' values reaches
the target by the target date. With fewer than three values, or values spanning under two months, it's too
little data to judge, and the reply says so instead."""
import hashlib
import json
from datetime import date, datetime, time, timedelta
from statistics import mean

from .season_analysis import FIT_PERIOD, measured_efforts, month_ends, power_model, rider_zone

TREND_PERIOD = timedelta(days=183)      # about six months of values make the trend
MIN_POINTS = 3
MIN_SPAN_DAYS = 60
DAYS_PER_MONTH = 30.44
LIMITS = {'ftp': (50, 800), 'cp': (50, 800), 'wkg': (0.5, 10)}
LONGEST_AHEAD = timedelta(days=730)


def rounded(metric, value):
    if value is None:
        return None
    return round(value, 2) if metric == 'wkg' else round(value)


def revision(goal):
    """Changes with every save, so an edit made from an older copy of the goal is refused."""
    fields = [goal.metric, goal.target, goal.target_date.isoformat(), goal.updated_at.isoformat(), goal.set_by_id]
    return hashlib.sha256(json.dumps(fields).encode()).hexdigest()[:16]


def history(athlete, metric, today, now, zone):
    """[{date, value}] at the end of each of the last 11 months, then today. value is None where nothing is known:
    FTP and weight before the account began or while they're unconfirmed, CP where the efforts don't fit."""
    ends = month_ends(today, now, zone)
    values = values_at(athlete, metric, [end for _, end in ends])
    return [{'date': day.isoformat(), 'value': rounded(metric, value)} for (day, _), value in zip(ends, values)]


def values_at(athlete, metric, moments):
    """The rider's value (unrounded, or None) at each moment, oldest moment first."""
    if not moments:
        return []
    if metric == 'cp':
        rides = list(measured_efforts(athlete, moments[0] - FIT_PERIOD, moments[-1]))
        models = [power_model(athlete, moment - FIT_PERIOD, moment, rides) for moment in moments]
        return [model['cp_watts'] if model['status'] in ('estimated', 'tested') else None for model in models]
    if not athlete.performance_data_confirmed:
        return [None] * len(moments)
    ftp_at, weight_at = athlete.setting_lookup('ftp'), athlete.setting_lookup('weight_kg')
    # An undated value stands for every earlier ride, but not for months before the account existed.
    began = athlete.user.date_joined if athlete.user_id else None
    values = []
    for moment in moments:
        ftp, weight = ftp_at(moment)[0], weight_at(moment)[0]
        if (began and moment < began) or not ftp or ftp < 10:
            values.append(None)
        elif metric == 'ftp':
            values.append(ftp)
        else:
            values.append(ftp / weight if weight and weight > 0 else None)
    return values


def reached(goal, now, zone):
    """Whether the value met the target at any moment from the goal's last save to the end of the target date (or
    now, if sooner). Checked at the save, at each FTP or weight change, and for CP whenever the fit can change: after
    each ride with efforts, when a ride's efforts leave the 90-day window, and when a CP test is taken or expires.
    Independent of the chart's months, so a goal met on time stays met; a goal changed since counts from then."""
    athlete, start = goal.athlete, goal.updated_at
    day_end = datetime.combine(goal.target_date + timedelta(days=1), time.min, zone) - timedelta(microseconds=1)
    end = min(now, day_end)
    if end < start:
        return False
    moments = {start, end}
    if goal.metric == 'cp':
        step = timedelta(seconds=1)
        for _, started, _ in measured_efforts(athlete, start - FIT_PERIOD, end):
            moments |= {started + step, started + FIT_PERIOD + step}
        tested = athlete.tested_power_model
        if tested:
            taken = datetime.fromisoformat(tested['tested_at'])
            moments |= {taken + step, taken + FIT_PERIOD + step}
    else:
        moments |= set(athlete.settings_history.filter(effective_at__gt=start, effective_at__lte=end)
                       .values_list('effective_at', flat=True))
    target = rounded(goal.metric, goal.target)
    return any(value is not None and rounded(goal.metric, value) >= target
               for value in values_at(athlete, goal.metric, sorted(m for m in moments if start <= m <= end)))


def trend(points, today, target_date):
    """The least-squares line through the last six months' values: {per_month, projected (on the target date),
    since, points}. None with fewer than three values or under two months between the first and last."""
    known = [(_days(point['date'], today), point['value']) for point in points if point['value'] is not None]
    known = [(x, y) for x, y in known if x >= -TREND_PERIOD.days]
    if len(known) < MIN_POINTS or known[-1][0] - known[0][0] < MIN_SPAN_DAYS:
        return None
    xs, ys = [x for x, _ in known], [y for _, y in known]
    middle_x, middle_y = mean(xs), mean(ys)
    slope = sum((x - middle_x) * (y - middle_y) for x, y in known) / sum((x - middle_x) ** 2 for x in xs)
    ahead = (target_date - today).days
    return {'per_day': slope, 'projected': middle_y + slope * (ahead - middle_x),
            'since': (today + timedelta(days=known[0][0])).isoformat(), 'points': len(known)}


def _days(iso, today):
    return (date.fromisoformat(iso) - today).days


def progress(goal, viewer, now):
    """The goal, the rider's values over time, the trend and whether it's on track. Statuses: 'no_consent'
    (no training data consent, so no values), 'reached', 'missed' (the date has passed), 'too_little_data'
    ('unconfirmed' when FTP or weight isn't confirmed), 'on_track' and 'behind'. 'reached' means the value met it
    between the goal's last save and the end of the target date; after the date, 'missed' otherwise."""
    athlete = goal.athlete
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    metric = goal.metric
    reply = {'goal': {'metric': metric, 'target': rounded(metric, goal.target), 'target_date': goal.target_date.isoformat(),
                      'set_by': _setter(goal, viewer), 'updated_at': goal.updated_at.isoformat(), 'revision': revision(goal)},
             'today': today.isoformat(), 'points': [], 'current': None, 'trend': None, 'needed_per_month': None, 'reason': None}
    if not athlete.has_health_consent:
        return {**reply, 'status': 'no_consent'}
    points = history(athlete, metric, today, now, zone)
    current = points[-1]['value']
    fitted = trend(points, today, goal.target_date)
    months_left = (goal.target_date - today).days / DAYS_PER_MONTH
    reply.update(points=points, current=current)
    if fitted:
        reply['trend'] = {'per_month': rounded_rate(metric, fitted['per_day'] * DAYS_PER_MONTH),
                          'projected': rounded(metric, fitted['projected']), 'since': fitted['since'], 'points': fitted['points']}
    if current is not None and months_left > 0:
        reply['needed_per_month'] = rounded_rate(metric, (goal.target - current) / months_left)
    # A goal met late stays missed, and one met on time stays reached.
    if reached(goal, now, zone):
        status = 'reached'
    elif goal.target_date < today:
        status = 'missed'
    elif not fitted:
        status = 'too_little_data'
        reply['reason'] = 'unconfirmed' if metric != 'cp' and not athlete.performance_data_confirmed else 'few_points'
    else:
        # Judged on the projection as shown, so the heading never says "reaches 280 W, short of 280 W".
        status = 'on_track' if reply['trend']['projected'] >= rounded(metric, goal.target) else 'behind'
    return {**reply, 'status': status}


def rounded_rate(metric, value):
    return round(value, 3) if metric == 'wkg' else round(value, 1)


def _setter(goal, viewer):
    """Who set the goal, from the viewer's side: 'you', 'athlete' (seen by a coach), 'coach' or None."""
    if goal.set_by_id is None:
        return None
    if goal.set_by_id == viewer.pk:
        return 'you'
    return 'athlete' if goal.set_by_id == goal.athlete_id else 'coach'


def validate(metric, target, target_date, today):
    """An error message for a goal that can't be saved, else None."""
    low, high = LIMITS[metric]
    if not low <= target <= high:
        unit = 'W/kg' if metric == 'wkg' else 'W'
        return f'Choose a target between {low:g} and {high:g} {unit}.'
    if target_date <= today:
        return 'Choose a target date after today.'
    if target_date > today + LONGEST_AHEAD:
        return 'Choose a target date within two years.'
    return None

