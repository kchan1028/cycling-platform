"""How a rider is recovering: 12 weeks of daily check-ins beside training load and form.

Each measure sits against the rider's usual level, the same median of earlier check-ins the check-in flags use
(check_in_flags.usual_level), and the days that raised a flag come from the flag rules themselves
(check_in_flags.starts_in). Load and form come from the season fitness and fatigue model (season_load). A day
without a check-in has no readings (None), never zeros.

Weight has no usual level or flag, and nothing here judges it: it is shown with W/kg and the work done on the bike.
That work is energy spent riding only, so it can't show whether the rider ate enough.
"""
from datetime import datetime, time, timedelta

from training.models import Activity

from . import check_in_flags as flag_rules
from .power_at_heart_rate import copies_of_each
from .season_analysis import positive, rider_zone, season_load
from .trends import cycling_rides

# How far back the chart goes. A display window, not a rule: the flags and usual levels use their own windows.
RECOVERY_DAYS = 84
MEASURES = ('resting_hr', 'hrv_ms', 'sleep_hours', 'soreness')


def _number(value):
    return None if value is None else float(value) if not isinstance(value, int) else value


def _flag_line(measure, usual):
    """The value past which a run of readings raises the measure's flag, or None without a usual level."""
    if measure == 'resting_hr':
        return None if usual is None else usual + flag_rules.RESTING_HR_RISE
    if measure == 'hrv_ms':
        return None if usual is None else usual * (1 - flag_rules.HRV_DROP)   # unrounded, as the flag compares it
    return flag_rules.SHORT_SLEEP_HOURS if measure == 'sleep_hours' else flag_rules.HIGH_SORENESS


def rules():
    return {
        'sustained': flag_rules.SUSTAINED, 'recent_days': flag_rules.RECENT_DAYS,
        'baseline_days': list(flag_rules.BASELINE_DAYS), 'baseline_min': flag_rules.BASELINE_MIN,
        'resting_hr_rise': flag_rules.RESTING_HR_RISE, 'hrv_drop_pct': round(flag_rules.HRV_DROP * 100),
        'short_sleep_hours': flag_rules.SHORT_SLEEP_HOURS, 'high_soreness': flag_rules.HIGH_SORENESS,
        'illness_days': flag_rules.ILLNESS_DAYS,
    }


def _work_kj(ride):
    """The work done on a ride (average power x riding time), or None without measured power."""
    measured = ride.avg_power_source == Activity.PowerSource.MEASURED or (
        ride.source == 'fit' and ride.avg_power_source != Activity.PowerSource.ESTIMATED)
    return ride.avg_power * ride.duration_seconds / 1000 if measured and positive(ride.avg_power) and ride.duration_seconds else None


def _daily_work(athlete, first, now, zone):
    """{day: [each ride's work in kJ, None without measured power]} from `first` to now, each ride once."""
    start = datetime.combine(first, time.min, zone)
    fields = ('pk', 'started_at', 'duration_seconds', 'avg_power', 'avg_power_source', 'source', 'sport_type', 'duplicate_of')
    rides = cycling_rides(athlete, 'all').filter(started_at__gte=start, started_at__lte=now) \
        .order_by('started_at', 'pk').values_list(*fields, named=True)
    records = athlete.activities.filter(started_at__gte=start - timedelta(days=1), started_at__lte=now + timedelta(days=1)) \
        .order_by('started_at', 'pk').values_list(*fields, named=True)
    work = {}
    for copies, linked in copies_of_each(rides, records):
        # Any recording of the ride with measured power will do, also one the rider set aside as a duplicate.
        measured = [kj for kj in map(_work_kj, (*copies, *linked)) if kj is not None]
        work.setdefault(copies[0].started_at.astimezone(zone).date(), []).append(max(measured, default=None))
    return work


def _weeks(days, work):
    """The work in each 7 days counted back from today, oldest first. None: rides but no measured power, or before the
    rider's first ride. 0: no rides."""
    weeks = []
    for start in range(0, len(days), 7):
        block = days[start:start + 7]
        rides = [kj for day in block for kj in work.get(day['date'], [])]
        measured = [kj for kj in rides if kj is not None]
        known = bool(measured) or not rides and any(day['load'] is not None for day in block)
        weeks.append({'date': block[0]['date'], 'end': block[-1]['date'], 'work_kj': round(sum(measured)) if known else None,
                      'rides': len(rides), 'without_power': len(rides) - len(measured)})
    return weeks


def recovery_trends(athlete, now):
    """Each day of the last RECOVERY_DAYS, oldest first: the check-in's readings and status (None without one),
    each measure's usual level and flag line that day, the flags raised that day, the recorded load and form, and the
    weight logged with W/kg from the confirmed FTP in force that day. `weeks`: the work done on the bike."""
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    first = today - timedelta(days=RECOVERY_DAYS - 1)
    rows = flag_rules.check_ins_for(athlete, first - timedelta(days=1), today)
    by_day = {row.date: row for row in rows}
    raised = {}
    for day, flag in flag_rules.starts_in(rows, first, today):
        raised.setdefault(day, []).append(flag)
    load = {point['date']: point for point in season_load(athlete, today, now, zone, until=today, start=first)['days']}

    work = {day.isoformat(): kj for day, kj in _daily_work(athlete, first, now, zone).items()}
    ftp_at = athlete.setting_lookup('ftp') if athlete.performance_data_confirmed else (lambda moment: (None, None))

    days = []
    for n in range(RECOVERY_DAYS):
        day = first + timedelta(days=n)
        check_in = by_day.get(day)
        usual = {measure: _number(flag_rules.usual_level(rows, measure, day)) for measure in MEASURES}
        point = load.get(day.isoformat())
        weight = _number(check_in.weight_kg) if check_in else None
        # The FTP at the end of that day (now, for today): a change at the next midnight belongs to the next day.
        ftp = ftp_at(min(now, datetime.combine(day, time.max, zone)))[0] if weight else None
        days.append({
            'date': day.isoformat(),
            'checked_in': check_in is not None,
            'status': check_in.status if check_in else None,
            **{measure: _number(getattr(check_in, measure)) if check_in else None for measure in MEASURES},
            'usual': usual,
            'flag_line': {measure: _flag_line(measure, usual[measure]) for measure in MEASURES},
            'flags': raised.get(day, []),
            'load': point['recorded'] if point else None,
            'form': point['form'] if point else None,
            'weight_kg': weight,
            'w_per_kg': round(ftp / weight, 2) if positive(ftp) else None,
        })
    return {
        'today': today.isoformat(), 'days': days, 'weeks': _weeks(days, work),
        'check_ins': sum(day['checked_in'] for day in days),
        'current_flags': flag_rules.flags_on(rows, today), 'rules': rules(),
    }
