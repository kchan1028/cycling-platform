"""Place a ride among the rider's usual rides: how its effort, length and climbing
rank against the same kind of ride (indoor or outdoor) over the year before it."""
from datetime import timedelta
from statistics import median

from django.db.models import Q

from .trends import cycling_rides

WINDOW = timedelta(days=365)
MIN_RIDES = 5  # Fewer than this and a percentage says more than the data can.

# Only measured values: training load falls back to a time-based estimate and
# Strava can send estimated watts, so neither ranks a ride's effort.
METRICS = (
    ('effort', 'relative_effort'),
    ('duration', 'duration_seconds'),
    ('climbing', 'elevation_m'),
)


def _measured(metric, value):
    # A ride saved with no moving time (a stopped recording) has no length to rank.
    return value is not None and (metric != 'duration' or value > 0)


def _is_indoor(ride):
    return ride.sport_type == 'VirtualRide' or ride.is_indoor is True


def ride_comparison(ride):
    """None when no metric has enough earlier rides of the same kind to compare with."""
    indoor = _is_indoor(ride)
    kind = Q(sport_type='VirtualRide') | Q(is_indoor=True)
    peers = cycling_rides(ride.athlete, 'all').filter(
        started_at__lt=ride.started_at, started_at__gte=ride.started_at - WINDOW,
    ).exclude(pk=ride.pk)
    peers = peers.filter(kind) if indoor else peers.exclude(kind)
    rows = list(peers.values_list(*(field for _, field in METRICS)))

    metrics = []
    for index, (metric, field) in enumerate(METRICS):
        value = getattr(ride, field)
        if not _measured(metric, value):
            continue
        values = [row[index] for row in rows if _measured(metric, row[index])]
        if len(values) < MIN_RIDES:
            continue
        # Counts, not rounded percentages, so one different ride among hundreds still shows.
        metrics.append({
            'metric': metric, 'value': value, 'usual': median(values), 'rides': len(values),
            'rides_below': sum(1 for other in values if other < value),
            'rides_above': sum(1 for other in values if other > value),
        })
    if not metrics:
        return None
    return {'kind': 'indoor' if indoor else 'outdoor', 'window_days': WINDOW.days, 'metrics': metrics}
