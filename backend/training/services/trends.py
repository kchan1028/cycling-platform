from datetime import date, datetime, time, timedelta
from math import isfinite

from django.db.models import Q

from training.models import Activity
from training.services.best_efforts import DENIED, DURATIONS, METRICS, UNAVAILABLE, lacks_durability, recorded_effort
from training.services.coaching.types import RIDE_SPORTS


INDOOR_RIDES = Q(sport_type='VirtualRide') | Q(is_indoor=True)


def season_bounds(today, seasons_ago=0):
    """Return the (start, end) dates for a training season.

    A season is treated as a calendar year, since the app has no separate
    concept of a race season yet. seasons_ago=0 is the current, in-progress
    season (Jan 1 through today); seasons_ago=1 is the prior full year.
    """
    year = today.year - seasons_ago
    start = date(year, 1, 1)
    end = today if seasons_ago == 0 else date(year, 12, 31)
    return start, end


def compute_period_stats(athlete, start_date, end_date):
    """Aggregate an athlete's ride activities within [start_date, end_date] into
    the key stats used to compare training periods on the Performance Trends page.
    """
    activities = list(athlete.activities.filter(started_at__date__gte=start_date, started_at__date__lte=end_date, duplicate_of__isnull=True))
    count = len(activities)

    total_distance_km = sum(a.distance_km for a in activities)
    total_duration_hours = sum(a.duration_seconds for a in activities) / 3600
    total_training_load = sum(a.training_load for a in activities)

    avg_power_vals = [a.avg_power for a in activities if a.avg_power]
    np_vals = [a.normalized_power for a in activities if a.normalized_power]
    hr_vals = [a.avg_hr for a in activities if a.avg_hr]
    cadence_vals = [a.avg_cadence for a in activities if a.avg_cadence]

    def mean(values):
        return round(sum(values) / len(values), 1) if values else None

    return {
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat(),
        'ride_count': count,
        'total_distance_km': round(total_distance_km, 1),
        'total_duration_hours': round(total_duration_hours, 1),
        'total_training_load': round(total_training_load, 1),
        'avg_training_load_per_ride': round(total_training_load / count, 1) if count else 0,
        'avg_power': mean(avg_power_vals),
        'avg_normalized_power': mean(np_vals),
        'avg_hr': mean(hr_vals),
        'avg_cadence': mean(cadence_vals),
    }


def compute_cycling_comparison(athlete, first, second, zone, ride_type):
    def bounds(period):
        start, end = period
        return datetime.combine(start, time.min, zone), datetime.combine(end + timedelta(days=1), time.min, zone)

    first_start, first_end = bounds(first)
    second_start, second_end = bounds(second)
    rides = cycling_rides(athlete, ride_type).filter(
        Q(started_at__gte=first_start, started_at__lt=first_end) |
        Q(started_at__gte=second_start, started_at__lt=second_end)
    )
    days = max((period[1] - period[0]).days + 1 for period in (first, second))
    interval = 'day' if days <= 7 else 'week' if days <= 84 else 'month'
    rows = list(rides.order_by('-started_at', '-id').values(
        'id', 'name', 'source', 'strava_id', 'best_efforts', 'started_at', 'duration_seconds', 'distance_km', 'training_load',
        'elevation_m', 'avg_power', 'avg_power_source', 'normalized_power', 'avg_hr', 'avg_cadence', 'power_bests',
    ))

    def summarize(period, start, end):
        selected = [ride for ride in rows if start <= ride['started_at'] < end]
        elevations = [ride['elevation_m'] for ride in selected if ride['elevation_m'] is not None]

        efforts = summarize_efforts(selected, zone, athlete.has_health_consent)
        power = efforts['records']['power']

        return {
            'days': (period[1] - period[0]).days + 1,
            'ride_count': len(selected),
            'total_distance_km': sum(ride['distance_km'] for ride in selected),
            'total_duration_hours': sum(ride['duration_seconds'] for ride in selected) / 3600,
            'total_training_load': sum(ride['training_load'] for ride in selected),
            'elevation_m': sum(elevations) if elevations else None,
            'rides_with_power': sum(bool(ride['avg_power'] or ride['normalized_power'] or ride['power_bests']) for ride in selected),
            'rides_with_paired_power_hr': sum(
                _positive_sensor_value(ride['normalized_power']) and _positive_sensor_value(ride['avg_hr'])
                for ride in selected
            ),
            'best_5_min_watts': power.get(300, {}).get('value'),
            'best_20_min_watts': power.get(1200, {}).get('value'),
            'sensors': summarize_sensors(selected, period, zone, interval),
            'power_by_source': summarize_power_sources(selected),
            'efforts': efforts,
        }

    return {
        'sensor_interval': interval,
        'first': summarize(first, first_start, first_end),
        'second': summarize(second, second_start, second_end),
    }



# More than one batch, so rides Strava fails to read can be skipped for the visit.
PENDING_IDS = 50


def summarize_efforts(rides, zone, allow_analysis):
    records = {metric: {} for metric in METRICS}
    pending, backfill = [], []
    analyzed = denied = power_rides = 0
    for ride in rides:
        cached = ride['best_efforts']
        if cached == DENIED:
            denied += 1
            cached = {}
        elif cached == UNAVAILABLE:
            cached = {}
        elif cached is not None and cached.get('sensor_refresh_pending'):
            if allow_analysis and ride['source'] == 'strava' and ride['strava_id']:
                pending.append(ride['id'])
        elif cached is not None:
            analyzed += 1
            if allow_analysis and lacks_durability(cached) and ride['source'] == 'strava' and ride['strava_id']:
                backfill.append(ride['id'])  # analysed again to add durability; its records count meanwhile
        elif allow_analysis and ride['source'] == 'strava' and ride['strava_id']:
            pending.append(ride['id'])
        legacy_power = ride['power_bests'] if isinstance(ride['power_bests'], dict) else {}

        has_power = False
        for metric, winners in records.items():
            for duration in DURATIONS:
                effort = recorded_effort(cached, legacy_power, metric, duration)
                if effort is None:
                    continue
                has_power = has_power or metric == 'power'
                if duration not in winners or effort['value'] > winners[duration]['value']:
                    winners[duration] = {
                        **effort, 'ride_id': ride['id'], 'ride_name': ride['name'],
                        'ride_date': ride['started_at'].astimezone(zone).date().isoformat(),
                    }
        power_rides += has_power

    # Rides never analysed come first, so durability backfills can't crowd them out.
    pending += backfill
    return {'records': records, 'analyzed': analyzed, 'pending': len(pending), 'denied': denied,
            'next_ride_ids': pending[:PENDING_IDS], 'power_rides': power_rides}

def _positive_sensor_value(value):
    return value is not None and isfinite(value) and value > 0


def _average(values, digits=1):
    return {'average': round(sum(values) / len(values), digits) if values else None, 'rides': len(values)}


def summarize_power_sources(rides):
    groups = {source: [] for source in Activity.PowerSource.values}
    for ride in rides:
        watts = ride['avg_power']
        if _positive_sensor_value(watts) or watts == 0:
            groups.get(ride['avg_power_source'], groups[Activity.PowerSource.UNKNOWN]).append(watts)
    return {source: _average(values) for source, values in groups.items()}


SENSOR_FIELDS = {'heart_rate': 'avg_hr', 'power': 'avg_power', 'cadence': 'avg_cadence'}
RIDE_TYPES = ('all', 'indoor', 'outdoor')


def summarize_sensors(rides, period, zone, interval):
    first_day, last_day = period

    def bucket_index(day):
        if interval == 'month':
            return (day.year - first_day.year) * 12 + day.month - first_day.month
        return (day - first_day).days // (7 if interval == 'week' else 1)

    sensors = (*SENSOR_FIELDS, 'efficiency_factor')
    buckets = [{sensor: [] for sensor in sensors} for _ in range(bucket_index(last_day) + 1)]
    totals = {sensor: [] for sensor in sensors}
    for ride in rides:
        bucket = buckets[bucket_index(ride['started_at'].astimezone(zone).date())]
        for sensor, field in SENSOR_FIELDS.items():
            value = ride[field]
            if _positive_sensor_value(value) or (sensor == 'power' and value == 0):
                bucket[sensor].append(value)
                totals[sensor].append(value)
        np, hr = ride['normalized_power'], ride['avg_hr']
        if _positive_sensor_value(np) and _positive_sensor_value(hr):
            bucket['efficiency_factor'].append(np / hr)
            totals['efficiency_factor'].append(np / hr)

    result = {}
    for sensor, values in totals.items():
        digits = 2 if sensor == 'efficiency_factor' else 1
        result[sensor] = {**_average(values, digits), 'buckets': [_average(bucket[sensor], digits) for bucket in buckets]}
    return result


def cycling_rides(athlete, ride_type):
    # A record the rider confirmed as a duplicate counts once, through the record they kept.
    rides = athlete.activities.filter(sport_type__in=RIDE_SPORTS | {'EBikeRide'}, duplicate_of__isnull=True)
    if ride_type == 'indoor':
        return rides.filter(INDOOR_RIDES)
    if ride_type == 'outdoor':
        return rides.exclude(INDOOR_RIDES)
    return rides


def cycling_period_extremes(athlete, zone, ride_type, scale):
    duration_by_period = {}
    earliest = latest = None
    rides = cycling_rides(athlete, ride_type).values_list('started_at', 'duration_seconds')
    for started, seconds in rides.iterator():
        day = started.astimezone(zone).date()
        earliest = min(earliest, day) if earliest else day
        latest = max(latest, day) if latest else day
        key = date(day.year, day.month if scale == 'month' else 1, 1)
        duration_by_period[key] = duration_by_period.get(key, 0) + seconds
    if earliest is None:
        return None

    def next_period(day):
        if scale == 'year' or day.month == 12:
            return date(day.year + 1, 1, 1)
        return date(day.year, day.month + 1, 1)

    start = date(earliest.year, earliest.month if scale == 'month' else 1, 1)
    if start < earliest:
        start = next_period(start)
    end = date(latest.year, latest.month if scale == 'month' else 1, 1)
    periods = []
    while start < end:
        periods.append((start, duration_by_period.get(start, 0)))
        start = next_period(start)
    if len(periods) < 2:
        return None

    busiest = max(periods, key=lambda item: (item[1], item[0]))
    quietest = min((item for item in periods if item != busiest), key=lambda item: (item[1], -item[0].toordinal()))

    def describe(item):
        day = item[0]
        return {'year': day.year, 'month': day.month - 1}

    return {'first': describe(busiest), 'second': describe(quietest)}
