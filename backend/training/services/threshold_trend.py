"""The rider's threshold and anaerobic capacity over the last 12 months, for the Training analysis chart.

Each month end (then today) carries critical power and W′ (the accepted critical power test when it was taken in
the 90 days before, else the fit to those 90 days' efforts), the FTP the rider or coach set and W/kg from that FTP
over the weight in force then. Nothing is estimated here that the app doesn't already keep: FTP changes are the
dated settings history, and a month without a reliable fit is left empty with its fit status as the reason."""
from datetime import timedelta

from training.models import PerformanceGoal

from .goals import rounded, values_at
from .race_calendar import goal_race
from .season_analysis import FIT_PERIOD, measured_efforts, month_ends, power_model

# A W/kg change smaller than this is steady.
WKG_STEADY = 0.05
# When the smaller of the watts and weight parts is at least this share of the larger, both moved W/kg.
BOTH_SHARE = 1 / 3


def wkg_change(months):
    """How W/kg moved from the first month with a value to the last, split into the part from FTP (at the first
    month's weight) and the part from weight (at the last month's FTP); the two add up to the change. driver:
    'steady', 'watts', 'weight' or 'both'. None with fewer than two months."""
    known = [month for month in months if month['wkg'] is not None]
    if len(known) < 2:
        return None
    first, last = known[0], known[-1]
    # W/kg is FTP over weight, so weight is FTP over W/kg (both unrounded).
    first_weight, last_weight = first['_ftp'] / first['_wkg'], last['_ftp'] / last['_wkg']
    watts_part = (last['_ftp'] - first['_ftp']) / first_weight
    weight_part = last['_ftp'] / last_weight - last['_ftp'] / first_weight
    total = watts_part + weight_part
    if abs(total) < WKG_STEADY - 1e-9:   # a change of exactly WKG_STEADY isn't lost to float error
        driver = 'steady'
    else:
        # Only a part moving W/kg the same way as the total explains it.
        parts = {'watts': watts_part if watts_part * total > 0 else 0, 'weight': weight_part if weight_part * total > 0 else 0}
        larger, smaller = sorted(parts, key=lambda name: abs(parts[name]), reverse=True)
        driver = 'both' if abs(parts[smaller]) >= BOTH_SHARE * abs(parts[larger]) else larger
    return {'since': first['date'], 'from': first['wkg'], 'to': last['wkg'], 'watts_part': round(watts_part, 2),
            'weight_part': round(weight_part, 2), 'driver': driver}


def ftp_changes(athlete, start, now):
    """[{date, from, to}] for each confirmed FTP change after `start` up to `now`, in the rider's time zone."""
    if not athlete.performance_data_confirmed:
        return []
    began = athlete.user.date_joined if athlete.user_id else None
    lookup = athlete.setting_lookup('ftp')
    rows = athlete.settings_history.filter(field='ftp', effective_at__gt=start, effective_at__lte=now) \
        .order_by('effective_at', 'id').values_list('value', 'effective_at')
    changes = []
    for value, effective_at in rows:
        before = lookup(effective_at - timedelta(microseconds=1))[0]
        if (began and effective_at < began) or not before or round(before) == round(value):
            continue
        changes.append({'date': effective_at.astimezone(start.tzinfo).date().isoformat(),
                        'from': round(before), 'to': round(value)})
    return changes


def threshold_trend(athlete, today, now, zone, ride_type='all'):
    ends = month_ends(today, now, zone)
    moments = [end for _, end in ends]
    rides = list(measured_efforts(athlete, moments[0] - FIT_PERIOD, now, ride_type))
    ftps, wkgs = values_at(athlete, 'ftp', moments), values_at(athlete, 'wkg', moments)
    months = []
    for (day, end), ftp, wkg in zip(ends, ftps, wkgs):
        model = power_model(athlete, end - FIT_PERIOD, end, rides)
        fitted = model['status'] in ('estimated', 'tested')
        months.append({'date': day.isoformat(), 'status': model['status'], 'efforts': len(model.get('efforts', [])),
                       'cp_watts': model['cp_watts'] if fitted else None,
                       'w_prime_joules': model['w_prime_joules'] if fitted else None,
                       'ftp': rounded('ftp', ftp), 'wkg': rounded('wkg', wkg), '_ftp': ftp, '_wkg': wkg})
    change = wkg_change(months)
    for month in months:
        del month['_ftp'], month['_wkg']

    race = goal_race(athlete, today)
    race_day = max(race.event_date, today) if race else athlete.a_race_date
    goal = PerformanceGoal.objects.filter(athlete=athlete).first()
    return {
        'months': months,
        'ftp_changes': ftp_changes(athlete, moments[0], now),
        'wkg_change': change,
        'a_race': {'date': race_day.isoformat(), 'title': race.title if race else None}
        if race_day and race_day >= today else None,
        'goal': {'metric': goal.metric, 'target': rounded(goal.metric, goal.target),
                 'target_date': goal.target_date.isoformat()} if goal else None,
    }
