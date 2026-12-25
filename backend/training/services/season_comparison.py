"""This season over last season, week by week, so a rider can see whether they are ahead of the same point last year.

A season is a calendar year, as on Performance Trends. Each week from the one holding 1 January to the one holding
31 December is paired with the week exactly 52 weeks earlier, so weekdays line up. The current week and its pair both
stop at today's weekday. A side of a week is None when it hasn't started yet or nothing was recorded by then. Riding
values start with the first ride and fitness with the first training load (strength included), which can differ, and a
value is None when too few rides support it (the block response rule).
"""
from datetime import date, datetime, time, timedelta

from training.services import analysis_rules as rules
from training.services.aerobic_progress import ROLLING_DAYS
from training.services.block_response import (
    EF_WINDOW, POWER_DURATIONS, POWER_WINDOW, efficiency_setting, read_rides, rolling_best, rolling_efficiency,
)
from training.services.coaching.metrics import week_start_of
from training.services.season_analysis import season_load
from training.services.trends import cycling_rides

YEAR_BACK = timedelta(weeks=52)
# Fitness is a 42-day average that starts from zero, so it reads low until this many days after the first load.
FITNESS_SETTLES = timedelta(days=42)


def compared_from(today, zone):
    """When last season's side of the comparison starts."""
    last_first = week_start_of(date(today.year, 1, 1)) - YEAR_BACK
    # In some years the first paired Monday is after 1 January, where last season's total starts.
    return datetime.combine(min(last_first, date(today.year - 1, 1, 1)), time.min, zone)


def season_comparison(athlete, today, now, zone, ride_type='all'):
    first = week_start_of(date(today.year, 1, 1))
    current = (week_start_of(today) - first).days // 7
    last_first = first - YEAR_BACK
    begin = compared_from(today, zone)
    ridden, powered, steady = read_rides(athlete, begin, now, zone, ride_type)
    setting = efficiency_setting(steady, begin, ride_type)
    first_ride = cycling_rides(athlete, ride_type).filter(started_at__lte=now).order_by('started_at').values_list(
        'started_at', flat=True).first()
    rides_from = first_ride.astimezone(zone).date() if first_ride else None
    # Starts early enough to tell a first load just before last season from one long before it.
    load = season_load(athlete, today, now, zone, until=today, start=last_first - FITNESS_SETTLES, ride_type=ride_type)
    fitness = {date.fromisoformat(day['date']): day['fitness'] for day in load['days']}
    load_from = min(fitness, default=None)
    history_from = min((day for day in (rides_from, load_from) if day), default=None)

    def hours(start, end):
        """Riding hours from `start` to `end`, or None when the first ride came later, so none isn't read as zero."""
        if rides_from is None or end < rides_from:
            return None
        return round(sum(seconds for day, seconds in ridden if start <= day <= end) / 3600, 2)

    def week(start, until):
        """A week's values up to `until`: today for this season's weeks, the same weekday 52 weeks ago for the
        current week's pair."""
        last_day = min(start + timedelta(days=6), until)
        if start > until or history_from is None or last_day < history_from:
            return None
        # Rolling windows end with the last day counted, so a part-finished week still has its full 28 days.
        end = datetime.combine(last_day + timedelta(days=1), time.min, zone)
        best = {}
        for seconds in POWER_DURATIONS:
            effort, _ = rolling_best(powered, seconds, end - POWER_WINDOW, end)
            best[str(seconds)] = effort['watts'] if effort else None
        return {'hours': hours(start, last_day), 'fitness': fitness.get(last_day), 'best_power': best,
                'ef': rolling_efficiency(steady[setting], end - EF_WINDOW, end)[0]}

    def to_date(year, day):
        """Hours from 1 January of `year` to `day` (never past that year), and fitness that day; None where the
        rides, or the training load, don't reach back far enough for a fair comparison. A first ride in the first
        week counts as a full season."""
        start = date(year, 1, 1)
        return {'date': day.isoformat(),
                'hours': hours(start, min(day, date(year, 12, 31)))
                if rides_from and rides_from <= start + timedelta(days=6) else None,
                'fitness': fitness.get(day) if load_from and day - load_from >= FITNESS_SETTLES else None}

    # Every week that touches the calendar year (53, rarely 54), so last season keeps its final days in January too.
    count = (week_start_of(date(today.year, 12, 31)) - first).days // 7 + 1
    starts = [first + timedelta(weeks=index) for index in range(count)]
    return {
        'today': today.isoformat(), 'season': today.year, 'current': current,
        'rides_from': rides_from.isoformat() if rides_from else None,
        'load_from': load_from.isoformat() if load_from else None,
        'weeks': [{'start': start.isoformat(), 'last_start': (start - YEAR_BACK).isoformat(),
                   'this': week(start, today),
                   'last': week(start - YEAR_BACK, today - YEAR_BACK if index == current else today)}
                  for index, start in enumerate(starts)],
        'to_date': {'this': to_date(today.year, today), 'last': to_date(today.year - 1, today - YEAR_BACK)},
        'ef_setting': setting, 'rule_confirmed': rules.confirmed('block_response'),
        'rule': {'power_days': rules.BLOCK_RESPONSE_POWER_DAYS, 'ef_days': ROLLING_DAYS,
                 'min_power_rides': rules.BLOCK_RESPONSE_MIN_POWER_RIDES,
                 'min_steady_rides': rules.BLOCK_RESPONSE_MIN_STEADY_RIDES},
    }
