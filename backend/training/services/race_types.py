"""Race types: the kind of race a ride marked as a race, or a race event, was.

The rider sets the type. For a race ride with none set, one is suggested where the app can tell: the type of
the race on the rider's calendar that day, else the Strava ride type (a mountain bike or gravel ride). Nothing
is saved until the rider chooses, so rides marked as races before race types existed stay untyped.
"""
from django.db.models import Q

from training.models import RACE_TYPES, Event
from training.services.challenges import athlete_zone

RACE_TYPE_KEYS = tuple(key for key, _ in RACE_TYPES)

# Strava ride types that say what kind of race it was. A plain Ride could be any road race,
# criterium or time trial, so it suggests nothing.
SPORT_RACE_TYPES = {
    'MountainBikeRide': 'mountain_bike',
    'EMountainBikeRide': 'mountain_bike',
    'GravelRide': 'gravel',
    # A virtual race is none of the outdoor kinds.
    'VirtualRide': 'other',
}


def race_event_on(athlete, day):
    """The race on the rider's own calendar covering `day` that has a race type, or None."""
    return Event.objects.filter(
        athlete=athlete, event_type='race', visibility__in=('personal', 'assigned'), event_date__lte=day,
    ).filter(Q(end_date__gte=day) | Q(end_date__isnull=True, event_date=day)).exclude(race_type='') \
        .order_by('event_date', 'id').first()


def suggested_race_type(ride):
    """{'race_type', 'source': 'event' | 'sport_type', 'event'} for a race ride with no type set, or None."""
    if not ride.is_race or ride.race_type:
        return None
    day = ride.started_at.astimezone(athlete_zone(ride.athlete)).date()
    event = race_event_on(ride.athlete, day)
    if event is not None:
        return {'race_type': event.race_type, 'source': 'event', 'event': event.title}
    if ride.sport_type in SPORT_RACE_TYPES:
        return {'race_type': SPORT_RACE_TYPES[ride.sport_type], 'source': 'sport_type', 'event': None}
    return None
