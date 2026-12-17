"""Progress toward a rider's goal (an FTP, W/kg, critical power, or best power for a power profile duration, to reach
by a date).

The values come from what the app already keeps: the confirmed FTP and weight in force at each month's end
(their dated history), critical power from the accepted test or the fit to the 90 days of efforts before each
month's end, and best power from the rides' measured best efforts in those same 90 days (in W/kg, each ride's
watts over the confirmed weight in force on its date). On track means a straight line fitted (least squares) through the last six months' values reaches
the target by the target date. With fewer than three values, or values spanning under two months, it's too
little data to judge, and the reply says so instead."""
import hashlib
import json
from datetime import date, datetime, time, timedelta
from statistics import mean

from training.models import PastGoal

from .season_analysis import FIT_PERIOD, measured_efforts, month_ends, power_model, rider_zone

TREND_PERIOD = timedelta(days=183)      # about six months of values make the trend
MIN_POINTS = 3
MIN_SPAN_DAYS = 60
DAYS_PER_MONTH = 30.44
PROFILE_SECONDS = (5, 60, 300, 1200)
LIMITS = {'ftp': (50, 800), 'cp': (50, 800), 'wkg': (0.5, 10),
          'p5': (100, 2500), 'p60': (50, 1500), 'p300': (50, 800), 'p1200': (50, 800),
          'w5': (1, 30), 'w60': (0.5, 20), 'w300': (0.5, 10), 'w1200': (0.5, 10)}
LONGEST_AHEAD = timedelta(days=730)


def profile_seconds(metric):
    """The power profile duration a best-power goal is for (p300 and w300 are 300), else None."""
    if metric[0] in 'pw' and metric[1:].isdigit():
        return int(metric[1:])
    return None


def per_kg(metric):
    return metric == 'wkg' or (metric[0] == 'w' and profile_seconds(metric) is not None)


def needs_confirmed_settings(metric):
    """FTP and W/kg goals rest on the FTP or weight the rider confirmed; critical power and best watts don't."""
    return metric == 'ftp' or per_kg(metric)


def rounded(metric, value):
    if value is None:
        return None
    return round(value, 2) if per_kg(metric) else round(value)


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
    if needs_confirmed_settings(metric) and not athlete.performance_data_confirmed:
        return [None] * len(moments)
    if profile_seconds(metric):
        return _best_power(athlete, metric, moments)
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


def _best_power(athlete, metric, moments):
    """The best measured power over the metric's duration in the 90 days before each moment (None without one);
    in W/kg, each ride's watts over the weight in force on the ride's date."""
    seconds, divide = str(profile_seconds(metric)), per_kg(metric)
    weight_at = athlete.setting_lookup('weight_kg') if divide else None
    efforts = []
    for _, started, cached in measured_efforts(athlete, moments[0] - FIT_PERIOD, moments[-1]):
        power = cached.get('power') if isinstance(cached, dict) else None
        point = power.get(seconds) if isinstance(power, dict) else None
        watts = point.get('value') if isinstance(point, dict) else None
        if not isinstance(watts, (int, float)) or watts <= 0:
            continue
        if divide:
            weight = weight_at(started)[0]
            if not weight or weight <= 0:
                continue
            watts = watts / weight
        efforts.append((started, watts))
    return [max((value for started, value in efforts if moment - FIT_PERIOD <= started < moment), default=None)
            for moment in moments]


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
    if goal.metric == 'cp' or profile_seconds(goal.metric):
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
        reply['reason'] = 'unconfirmed' if needs_confirmed_settings(metric) and not athlete.performance_data_confirmed else 'few_points'
    else:
        # Judged on the projection as shown, so the heading never says "reaches 280 W, short of 280 W".
        status = 'on_track' if reply['trend']['projected'] >= rounded(metric, goal.target) else 'behind'
    return {**reply, 'status': status}


def rounded_rate(metric, value):
    return round(value, 3) if per_kg(metric) else round(value, 1)


def _setter(goal, viewer):
    """Who set the goal, from the viewer's side: 'you', 'athlete' (seen by a coach), 'coach' or None."""
    return _who(goal.set_by_id, goal.athlete_id, viewer)


def _who(person_id, athlete_id, viewer):
    if person_id is None:
        return None
    if person_id == viewer.pk:
        return 'you'
    return 'athlete' if person_id == athlete_id else 'coach'


def validate(metric, target, target_date, today):
    """An error message for a goal that can't be saved, else None."""
    low, high = LIMITS[metric]
    if not low <= target <= high:
        unit = 'W/kg' if per_kg(metric) else 'W'
        return f'Choose a target between {low:g} and {high:g} {unit}.'
    if target_date <= today:
        return 'Choose a target date after today.'
    if target_date > today + LONGEST_AHEAD:
        return 'Choose a target date within two years.'
    return None



def close(goal, closed_by, closing, now):
    """Keeps the goal in the rider's past goals as it stands now (closing is 'replaced' or 'removed'): its target and
    date, the value today and the outcome. Without training data consent nothing is judged, so it's too little data."""
    state = progress(goal, goal.athlete, now)
    outcome = 'too_little_data' if state['status'] == 'no_consent' else state['status']
    closed_early = outcome != 'reached' and goal.target_date >= date.fromisoformat(state['today'])
    return PastGoal.objects.create(athlete=goal.athlete, metric=goal.metric, target=goal.target, target_date=goal.target_date,
                                   set_by_id=goal.set_by_id, set_at=goal.updated_at, closed_at=now, closed_by=closed_by,
                                   closing=closing, outcome=outcome, closed_early=closed_early, last_value=state['current'])


def past_goal_rows(athlete, viewer):
    """The rider's past goals for the API, newest closed first."""
    zone = rider_zone(athlete)
    return [past_goal_row(past, viewer, zone) for past in PastGoal.objects.filter(athlete=athlete)]


def past_goal_row(past, viewer, zone):
    """A past goal for the API, with who set and closed it from the viewer's side (as _setter)."""
    metric = past.metric
    return {'id': past.pk, 'metric': metric, 'target': rounded(metric, past.target), 'target_date': past.target_date.isoformat(),
            'set_by': _who(past.set_by_id, past.athlete_id, viewer), 'set_at': past.set_at.isoformat(),
            'closed_by': _who(past.closed_by_id, past.athlete_id, viewer), 'closed_at': past.closed_at.isoformat(),
            'closed_on': past.closed_at.astimezone(zone).date().isoformat(),   # in the rider's time zone, as the outcome
            'closing': past.closing, 'outcome': past.outcome,
            'closed_early': past.closed_early,
            'last_value': rounded(metric, past.last_value)}
