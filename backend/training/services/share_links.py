"""Public links to a ride summary or a monthly recap. Only data from FIT uploads and Wahoo is shown: Strava's API
terms don't allow showing a user's Strava data to other people, so Strava rides can't be shared and recaps leave
them out. A shared ride shows no route unless the rider includes it (from the ride's kept FIT file); notes, health
check-ins, coach messages and other rides never appear."""
import secrets
from datetime import datetime, time, timedelta

from django.db import transaction

from training.models import Athlete, ShareLink

from .best_efforts import recorded_effort
from .challenges import athlete_today, athlete_zone
from .coaching.types import RIDE_SPORTS
from .trends import cycling_rides

SHAREABLE_SOURCES = ('fit', 'wahoo')
MAX_LINKS = 50
EFFORTS = (5, 60, 300, 1200)   # the best efforts a shared ride or recap shows
STRAVA = ('This ride’s data came from Strava, whose terms don’t allow showing it to other people. '
          'Upload the ride’s FIT file to share it.')


class ShareError(ValueError):
    """A link that can't be made, with a plain message."""


def why_not(ride):
    """Why this ride can't be shared, or '' when it can."""
    if ride.source not in SHAREABLE_SOURCES:
        return STRAVA
    if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
        return 'Only cycling rides can be shared.'
    if ride.duplicate_of_id:
        return 'This record counts as another record of the ride. Share that one instead.'
    return ''


def _route(ride):
    """The ride's route from its kept FIT file, for a link that includes it."""
    from .ride_timeline import build_timeline
    from .saved_recordings import data_for
    data = data_for(ride)
    if data is None:
        raise ShareError('Keep the ride’s FIT file with it first: the route comes from that file.')
    return build_timeline(ride, None, data).get('route') or []


def create(athlete, kind, ride=None, month=None, include_route=False):
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not athlete.has_health_consent:
            raise ShareError('Turn on consent for training data in Profile before sharing rides.')
        if athlete.share_links.count() >= MAX_LINKS:
            raise ShareError(f'You can keep up to {MAX_LINKS} shared links. Revoke one first.')
        fields = {'athlete': athlete, 'kind': kind, 'slug': secrets.token_urlsafe(16)}
        if kind == 'ride':
            reason = why_not(ride)
            if reason:
                raise ShareError(reason)
            fields.update(activity=ride, route=_route(ride) if include_route else None)
        else:
            if month > athlete_today(athlete).replace(day=1):
                raise ShareError('Choose this month or an earlier one.')
            fields['month'] = month
        return ShareLink.objects.create(**fields)


def _efforts(rows):
    best = {}
    for efforts, legacy in rows:
        for seconds in EFFORTS:
            effort = recorded_effort(efforts, legacy, 'power', seconds)
            if effort and effort['value'] > best.get(seconds, 0):
                best[seconds] = effort['value']
    return [{'seconds': seconds, 'watts': round(best[seconds])} for seconds in EFFORTS if seconds in best]


def _new_bests(ride, efforts):
    """Each effort marked as a new best when it beats every earlier FIT or Wahoo ride: Strava rides are left out of
    the comparison too, as their data can't be shown, even as a comparison."""
    earlier = cycling_rides(ride.athlete, 'all').filter(source__in=SHAREABLE_SOURCES, started_at__lt=ride.started_at) \
        .values_list('best_efforts', 'power_bests')
    before = {effort['seconds']: effort['watts'] for effort in _efforts(earlier)}
    return [{**effort, 'new_best': effort['watts'] > before.get(effort['seconds'], 0)} for effort in efforts]


def _ride(link):
    ride = link.activity
    zone = athlete_zone(link.athlete)
    return {'kind': 'ride', 'rider': link.athlete.name, 'name': ride.name,
            'date': ride.started_at.astimezone(zone).date().isoformat(), 'duration_seconds': ride.duration_seconds,
            'distance_km': ride.distance_km, 'elevation_m': ride.elevation_m,
            'avg_power': ride.avg_power if ride.avg_power_source == 'measured' else None,
            'best_efforts': _new_bests(ride, _efforts([(ride.best_efforts, ride.power_bests)])), 'route': link.route}


def _recap(link):
    zone = athlete_zone(link.athlete)
    first = link.month
    following = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
    rides = list(cycling_rides(link.athlete, 'all').filter(
        source__in=SHAREABLE_SOURCES, started_at__gte=datetime.combine(first, time.min, zone),
        started_at__lt=datetime.combine(following, time.min, zone)))
    biggest = max(rides, key=lambda ride: (ride.duration_seconds, ride.distance_km or 0), default=None)
    elevations = [ride.elevation_m for ride in rides if ride.elevation_m is not None]
    return {'kind': 'recap', 'rider': link.athlete.name, 'month': first.strftime('%Y-%m'), 'rides': len(rides),
            'hours': round(sum(ride.duration_seconds for ride in rides) / 3600, 1),
            'distance_km': round(sum(ride.distance_km or 0 for ride in rides), 1),
            'elevation_m': round(sum(elevations)) if elevations else None,
            'biggest_ride': biggest and {'name': biggest.name, 'distance_km': biggest.distance_km,
                                         'hours': round(biggest.duration_seconds / 3600, 1),
                                         'date': biggest.started_at.astimezone(zone).date().isoformat()},
            'best_efforts': _efforts((ride.best_efforts, ride.power_bests) for ride in rides),
            'sources_note': 'Counts rides uploaded as FIT files or from Wahoo.'}


def public(slug):
    """What a shared link shows, or None when it doesn't exist (revoked, deleted, or consent withdrawn)."""
    link = ShareLink.objects.select_related('athlete', 'activity').filter(slug=slug).first()
    if link is None or not link.athlete.has_health_consent:
        return None
    if link.kind == 'ride':
        return _ride(link) if link.activity and not why_not(link.activity) else None
    return _recap(link)


def listed(athlete):
    return [{'id': link.id, 'slug': link.slug, 'kind': link.kind, 'created_at': link.created_at.isoformat(),
             'ride': {'id': link.activity_id, 'name': link.activity.name} if link.activity_id else None,
             'month': link.month.strftime('%Y-%m') if link.month else None, 'includes_route': bool(link.route)}
            for link in athlete.share_links.select_related('activity').order_by('-created_at', '-id')]
