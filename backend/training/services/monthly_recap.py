"""A rider's month in one page they can share: time ridden, power bests that
beat everything before the month, the biggest ride, and the change in fitness.
Months are calendar months in the rider's time zone."""
from collections import defaultdict
from datetime import datetime, time, timedelta

from training.services.season_analysis import DAY, heart_rate_threshold, ride_load, strength_days
from training.services.trends import cycling_rides, summarize_efforts

# Short sprint to hour power: the durations riders recognise.
RECAP_DURATIONS = (5, 60, 300, 1200, 3600)
# Fitness is the 42-day average of daily load; a year of rides before the month warms it up.
FITNESS_DAYS = 42
WARMUP = timedelta(days=365)
EFFORT_FIELDS = ('id', 'name', 'source', 'strava_id', 'best_efforts', 'started_at', 'power_bests')


def next_month(day):
    return (day.replace(day=28) + timedelta(days=4)).replace(day=1)


def _bounds(start, end, zone):
    return datetime.combine(start, time.min, zone), datetime.combine(end, time.min, zone)


def _fitness(athlete, start, last_day, zone):
    """Fitness the evening before `start` and on `last_day`."""
    threshold = heart_rate_threshold(athlete)
    loads = defaultdict(float)
    first, until = _bounds(start - WARMUP, last_day + DAY, zone)
    rows = cycling_rides(athlete, 'all').filter(started_at__gte=first, started_at__lt=until).values_list(
        'started_at', 'duration_seconds', 'avg_power', 'normalized_power', 'avg_hr', 'training_load', 'rpe')
    for started, seconds, power, normalized, hr, saved, rpe in rows.iterator():
        load, _ = ride_load(seconds, power, normalized, hr, saved, threshold, rpe)
        if load > 0:
            loads[started.astimezone(zone).date()] += load
    for day, load, _ in strength_days(athlete, first, until, zone):
        if load > 0:
            loads[day] += load
    if not loads:
        return None
    fitness, before, day = 0.0, 0.0, start - WARMUP
    while day <= last_day:
        fitness += (loads[day] - fitness) / FITNESS_DAYS
        if day == start - DAY:
            before = fitness
        day += DAY
    return {'start': round(before, 1), 'end': round(fitness, 1)}


def power_bests(period, earlier, zone):
    """([best], has_earlier_power): the period's power bests at RECAP_DURATIONS that beat every earlier ride.
    Rides are value dicts with EFFORT_FIELDS. Without earlier power, each best is a first mark rather than a
    new best; it's listed all the same and `has_earlier_power` says so."""
    best = summarize_efforts(period, zone, False)['records']['power']
    before = summarize_efforts(earlier, zone, False)['records']['power']
    found = [{'seconds': seconds, 'watts': round(best[seconds]['value']),
              'previous_watts': round(before[seconds]['value']) if seconds in before else None,
              'ride_id': best[seconds]['ride_id'], 'ride_name': best[seconds]['ride_name'],
              'ride_date': best[seconds]['ride_date']}
             for seconds in RECAP_DURATIONS
             # Compared in whole watts, as shown, so a new best never reads "300 W (was 300 W)".
             if seconds in best and (seconds not in before or round(best[seconds]['value']) > round(before[seconds]['value']))]
    return found, bool(before)


def monthly_recap(athlete, start, today, zone):
    """The month beginning `start`; a month still under way runs to today."""
    end = next_month(start)
    complete = end <= today
    last_day = end - DAY if complete else today
    # A month under way stops at the end of today, so later-dated rides don't count yet.
    month_first, month_end = _bounds(start, last_day + DAY, zone)
    previous_first, _ = _bounds((start - DAY).replace(day=1), start, zone)
    rides = cycling_rides(athlete, 'all')
    month = list(rides.filter(started_at__gte=month_first, started_at__lt=month_end).values(
        *EFFORT_FIELDS, 'duration_seconds', 'distance_km', 'elevation_m'))
    earlier = list(rides.filter(started_at__lt=month_first).values(*EFFORT_FIELDS))
    previous_seconds = sum(rides.filter(started_at__gte=previous_first, started_at__lt=month_first)
                           .values_list('duration_seconds', flat=True))

    # Strava rides not yet analysed for power have no stored efforts; they're counted so
    # the page can say bests may change, rather than present a lower effort as a record.
    new_bests, has_earlier_power = power_bests(month, earlier, zone)
    unanalyzed = sum(1 for ride in month + earlier
                     if ride['best_efforts'] is None and ride['source'] == 'strava' and ride['strava_id'])

    biggest = max(month, key=lambda ride: (ride['duration_seconds'], ride['distance_km'] or 0), default=None)
    elevations = [ride['elevation_m'] for ride in month if ride['elevation_m'] is not None]
    return {
        'month': start.strftime('%Y-%m'), 'start': start.isoformat(), 'end': last_day.isoformat(), 'complete': complete,
        'rides': len(month),
        'hours': round(sum(ride['duration_seconds'] for ride in month) / 3600, 1),
        'distance_km': round(sum(ride['distance_km'] or 0 for ride in month), 1),
        'elevation_m': round(sum(elevations)) if elevations else None,
        'previous_hours': round(previous_seconds / 3600, 1),
        'biggest_ride': biggest and {
            'id': biggest['id'], 'name': biggest['name'], 'date': biggest['started_at'].astimezone(zone).date().isoformat(),
            'hours': round(biggest['duration_seconds'] / 3600, 1), 'distance_km': biggest['distance_km']},
        'new_bests': new_bests,
        # Without earlier power, every best this month is a first mark, not a new best.
        'has_earlier_power': has_earlier_power,
        'unanalyzed_rides': unanalyzed,
        'fitness': _fitness(athlete, start, last_day, zone),
    }
