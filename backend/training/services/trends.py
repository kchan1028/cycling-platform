from datetime import date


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
    activities = list(athlete.activities.filter(started_at__date__gte=start_date, started_at__date__lte=end_date))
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
