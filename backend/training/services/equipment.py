"""Bike and part wear from the rider's rides. A ride counts for the bike the rider chose for it; with none chosen,
for the bike linked to its Strava gear; otherwise for the default bike. A ride confirmed as a duplicate counts
once (through cycling_rides). A part counts the rides on its bike from the day it was fitted to the day it was
replaced (or to today), in the rider's time zone; a ride on the replacement day counts for the new part."""
from datetime import datetime, time, timedelta

from django.db.models import Count, Q, Sum

from .challenges import athlete_today, athlete_zone
from .trends import cycling_rides

NEAR = 0.9   # a part at 90% of a limit is near it


def rides_for(bike):
    """The rider's counted cycling rides on this bike."""
    unchosen = Q(bike__isnull=True)
    counted = Q(bike=bike)
    if bike.strava_gear_id:
        counted |= unchosen & Q(strava_gear_id=bike.strava_gear_id)
    if bike.is_default:
        linked = list(bike.athlete.bikes.exclude(strava_gear_id='').values_list('strava_gear_id', flat=True))
        counted |= unchosen & ~Q(strava_gear_id__in=linked)
    return cycling_rides(bike.athlete, 'all').filter(counted)


def _usage(rides):
    """(km, hours), unrounded: limits are checked on these, and they're rounded only for display."""
    totals = rides.aggregate(km=Sum('distance_km'), seconds=Sum('duration_seconds'))
    return totals['km'] or 0, (totals['seconds'] or 0) / 3600


def _between(rides, athlete, first, before):
    """Rides from the start of `first` up to (not including) the start of `before`, in the rider's zone."""
    zone = athlete_zone(athlete)
    return rides.filter(started_at__gte=datetime.combine(first, time.min, zone),
                        started_at__lt=datetime.combine(before, time.min, zone))


def limit_status(used, limit):
    if not limit:
        return 'no_limit'
    share = used / limit
    return 'over' if share >= 1 else 'near' if share >= NEAR else 'ok'


def part_usage(part, rides, today):
    return _usage(_between(rides, part.bike.athlete, part.installed_on,
                           part.removed_on or today + timedelta(days=1)))


def part_json(part, rides, today):
    used_km, used_hours = part_usage(part, rides, today)
    statuses = (limit_status(used_km, part.limit_km), limit_status(used_hours, part.limit_hours))
    status = next(kind for kind in ('over', 'near', 'ok', 'no_limit') if kind in statuses)
    return {'id': part.id, 'kind': part.kind, 'name': part.name, 'installed_on': part.installed_on.isoformat(),
            'removed_on': part.removed_on.isoformat() if part.removed_on else None,
            'limit_km': part.limit_km, 'limit_hours': part.limit_hours,
            'used_km': round(used_km, 1), 'used_hours': round(used_hours, 1),
            'status': 'replaced' if part.removed_on else status}


def bike_json(bike, today=None):
    """The bike with its total distance and hours, its fitted parts (with wear and status) and replaced ones."""
    today = today or athlete_today(bike.athlete)
    rides = rides_for(bike)
    km, hours = (round(value, 1) for value in _usage(rides))
    parts = [part_json(part, rides, today) for part in bike.parts.order_by('kind', '-installed_on', '-id')]
    return {'id': bike.id, 'name': bike.name, 'strava_gear_id': bike.strava_gear_id, 'is_default': bike.is_default,
            'retired': bike.retired, 'km': km, 'hours': hours, 'rides': rides.count(),
            'parts': [p for p in parts if p['removed_on'] is None], 'replaced': [p for p in parts if p['removed_on']]}


def strava_gear(athlete):
    """[{gear_id, rides, linked_bike}] for the Strava gear on the rider's rides, so a bike can be linked to it."""
    linked = dict(athlete.bikes.exclude(strava_gear_id='').values_list('strava_gear_id', 'id'))
    rows = (cycling_rides(athlete, 'all').exclude(strava_gear_id='').values('strava_gear_id')
            .annotate(rides=Count('id')).order_by('-rides', 'strava_gear_id'))
    return [{'gear_id': row['strava_gear_id'], 'rides': row['rides'], 'linked_bike': linked.get(row['strava_gear_id'])}
            for row in rows]
