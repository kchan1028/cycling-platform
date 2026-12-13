"""A race's result beside the power the rider produced in it.

For each ride on the race's days, the efforts that decide races (a sprint, one,
five and twenty minutes) are compared with the rider's best at that duration in
the 90 days before the race, so a coach can see whether the rider raced at their
level or below it.
"""
from datetime import datetime, time, timedelta

from django.db.models import Q

from .best_efforts import recorded_effort
from .coaching.types import RIDE_SPORTS
from .season_analysis import rider_zone
from .trends import cycling_rides

RACE_DURATIONS = (5, 60, 300, 1200)
BEFORE = timedelta(days=90)
# The calendar accepts any date; races at its very ends have no rides to review.
MIN_YEAR, MAX_YEAR = 1, 9998


def _efforts(efforts, legacy):
    found = {}
    for seconds in RACE_DURATIONS:
        effort = recorded_effort(efforts, legacy, 'power', seconds)
        if effort and effort['value'] > 0:
            found[seconds] = effort['value']
    return found


def race_review(event):
    """{'rides': [...]} for the rider's rides on the race's days, oldest first."""
    athlete = event.athlete
    zone = rider_zone(athlete)
    last = event.end_date or event.event_date
    if event.event_date.year <= MIN_YEAR or last.year >= MAX_YEAR:
        return {'rides': []}   # no rides there, and the 90 days before can't be stepped back to
    start = datetime.combine(event.event_date, time.min, zone)
    end = datetime.combine(last + timedelta(days=1), time.min, zone)
    since = start - BEFORE
    usual = {}
    earlier = cycling_rides(athlete, 'all').filter(started_at__gte=since, started_at__lt=start).filter(
        Q(best_efforts__isnull=False) | Q(power_bests__isnull=False))
    for efforts, legacy in earlier.values_list('best_efforts', 'power_bests').iterator():
        for seconds, watts in _efforts(efforts, legacy).items():
            usual[seconds] = max(watts, usual.get(seconds, 0))

    rides = []
    for ride in cycling_rides(athlete, 'all').filter(started_at__gte=start, started_at__lt=end).order_by('started_at'):
        efforts = _efforts(ride.best_efforts, ride.power_bests)
        rides.append({
            'id': ride.id, 'name': ride.name, 'date': ride.started_at.astimezone(zone).date().isoformat(),
            'minutes': round(ride.duration_seconds / 60), 'normalized_power': ride.normalized_power,
            # A coach's ride page covers these sports only.
            'coach_page': ride.sport_type in RIDE_SPORTS,
            'efforts': [{'seconds': seconds, 'watts': round(watts),
                         'usual_best': round(usual[seconds]) if seconds in usual else None,
                         'percent': round(watts / usual[seconds] * 100) if usual.get(seconds) else None}
                        for seconds, watts in efforts.items()],
        })
    return {'rides': rides}
