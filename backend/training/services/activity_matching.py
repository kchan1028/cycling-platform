"""Match ride imports across providers without relying on recorded duration."""
from datetime import timedelta

DUPLICATE_WINDOW = timedelta(minutes=2)


def _sport_family(sport_type):
    sport = (sport_type or '').lower()
    return 'ride' if 'ride' in sport else sport


def same_ride(activity, started_at, sport_type):
    return (_sport_family(activity.sport_type) == _sport_family(sport_type)
            and abs(activity.started_at - started_at) <= DUPLICATE_WINDOW)


def nearby_rides(activities, started_at, sport_type):
    nearby = activities.filter(started_at__range=(started_at - DUPLICATE_WINDOW, started_at + DUPLICATE_WINDOW))
    return [activity for activity in nearby if same_ride(activity, started_at, sport_type)]


def nearby_ride(activities, started_at, sport_type):
    return next(iter(nearby_rides(activities, started_at, sport_type)), None)
