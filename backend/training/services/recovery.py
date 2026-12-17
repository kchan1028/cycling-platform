"""How a rider is recovering: 12 weeks of daily check-ins beside training load and form.

Each measure sits against the rider's usual level, the same median of earlier check-ins the check-in flags use
(check_in_flags.usual_level), and the days that raised a flag come from the flag rules themselves
(check_in_flags.starts_in). Load and form come from the season fitness and fatigue model (season_load). A day
without a check-in has no readings (None), never zeros.
"""
from datetime import timedelta

from . import check_in_flags as flag_rules
from .season_analysis import rider_zone, season_load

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


def recovery_trends(athlete, now):
    """Each day of the last RECOVERY_DAYS, oldest first: the check-in's readings and status (None without one),
    each measure's usual level and flag line that day, the flags raised that day, and the recorded load and form."""
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    first = today - timedelta(days=RECOVERY_DAYS - 1)
    rows = flag_rules.check_ins_for(athlete, first - timedelta(days=1), today)
    by_day = {row.date: row for row in rows}
    raised = {}
    for day, flag in flag_rules.starts_in(rows, first, today):
        raised.setdefault(day, []).append(flag)
    load = {point['date']: point for point in season_load(athlete, today, now, zone, until=today, start=first)['days']}

    days = []
    for n in range(RECOVERY_DAYS):
        day = first + timedelta(days=n)
        check_in = by_day.get(day)
        usual = {measure: _number(flag_rules.usual_level(rows, measure, day)) for measure in MEASURES}
        point = load.get(day.isoformat())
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
        })
    return {
        'today': today.isoformat(), 'days': days, 'check_ins': sum(day['checked_in'] for day in days),
        'current_flags': flag_rules.flags_on(rows, today), 'rules': rules(),
    }
