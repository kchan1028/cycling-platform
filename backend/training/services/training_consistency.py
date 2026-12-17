"""How consistently a rider built fitness: each day of the last 12 months (load and hours) and each week's change in
fitness against the sustainable ramp band. Load and fitness come from season_load, so there is one load rule; a week
above the band uses the same steep-ramp rule as This Week's warning."""
from datetime import timedelta

from training.services import analysis_rules as rules

from .season_analysis import DAY, season_load, steep_ramp

# The heatmap covers this many days up to today, widened back to a Monday so every week is whole.
CONSISTENCY_DAYS = 365
WEEK = timedelta(days=7)


def ramp_band(ramp):
    """Where a week's change in fitness sits against the band: 'below', 'within' or 'above' (at risk), or None."""
    if ramp is None:
        return None
    return 'above' if steep_ramp(ramp) else 'below' if ramp < rules.RAMP_BAND_LOW else 'within'


def _day_kind(point, hours, paused, planned):
    # Training wins: a ride on a day marked sick still counts, and so does a ride with time but no load. A day
    # before the rider's first recorded load has no data; after it, a day without training is a rest day unless it
    # was paused or had a planned session.
    if (point and point['recorded'] > 0) or hours > 0:
        return 'trained'
    if paused:
        return 'paused'
    if planned:
        return 'planned'
    return 'rest' if point else 'no_data'


def training_consistency(athlete, today, now, zone, ride_type='all'):
    first = today - timedelta(days=CONSISTENCY_DAYS - 1)
    start = first - timedelta(days=first.weekday())
    # Recorded load only (until today, today's unridden sessions left out); the day before `start` anchors week one.
    season = season_load(athlete, today, now, zone, until=today, start=start - DAY, ride_type=ride_type, hours=True)
    points = {point['date']: point for point in season['days']}
    paused = dict(athlete.check_ins.filter(date__gte=start, date__lte=today).exclude(status='well')
                  .values_list('date', 'status'))
    # Planned sessions aren't split by ride type, so as in season_load they show only for all cycling.
    planned = set(athlete.workouts.filter(scheduled_date__gte=start, scheduled_date__lte=today, is_draft=False)
                  .exclude(workout_type__iexact='Rest').values_list('scheduled_date', flat=True)) if ride_type == 'all' else set()

    days = []
    day = start
    while day <= today:
        point, hours = points.get(day.isoformat()), season['hours'].get(day.isoformat(), 0)
        days.append({'date': day.isoformat(), 'kind': _day_kind(point, hours, day in paused, day in planned),
                     'load': point['recorded'] if point else 0, 'hours': hours,
                     'status': paused.get(day)})
        day += DAY

    weeks = []
    week = start
    while week <= today:
        last = min(week + WEEK - DAY, today)
        before, after = points.get((week - DAY).isoformat()), points.get(last.isoformat())
        # As on This Week: riding that starts in a week starts from no fitness.
        start_fitness = before['fitness'] if before else 0.0 if after else None
        ramp = round(after['fitness'] - start_fitness, 1) if after else None
        weeks.append({'start': week.isoformat(), 'ramp': ramp, 'band': ramp_band(ramp), 'at_risk': steep_ramp(ramp),
                      'partial': last < week + WEEK - DAY})
        week += WEEK

    return {'days': days, 'weeks': weeks, 'band': {'low': rules.RAMP_BAND_LOW, 'high': rules.RAMP_BAND_HIGH},
            'band_confirmed': rules.confirmed('ramp_band')}
