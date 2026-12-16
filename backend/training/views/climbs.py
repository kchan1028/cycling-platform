"""The rider's climbs: each climb's best and most recent effort and how the latest compares with the one
before, and every effort on one climb. Rides confirmed as duplicates and indoor rides don't count. An active
coach reads the same lists for an athlete, read-only. A ride is scanned when it is imported from a FIT file or
first opened, as well as by the scheduled backfill."""
import logging

from django.core.cache import cache
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import ClimbEffort
from training.services.challenges import athlete_zone
from training.services.climbs import is_outdoor_ride
from training.services.effort_backfill import BackfillStopped, rides_lacking_climbs, scan_climbs
from training.services.trends import cycling_rides

logger = logging.getLogger(__name__)

CONSENT_NEEDED = 'Turn on training data consent in My profile to see your climbs.'
COACH_CONSENT_NEEDED = 'This athlete hasn’t turned on training data consent.'
# A ride whose scan failed (Strava answered badly) is tried again on a later open, at most this often.
SCAN_RETRY_SECONDS = 60


def _rider(request, athlete_id):
    """(athlete, None) for the rider's own climbs or a coached athlete's, else (None, the refusal). A coach's
    access is checked on every request: an active link and the athlete's training data consent."""
    from training.views.coach import _coach_or_none, _coached_athlete_or_none
    if athlete_id is None:
        athlete = current_athlete(request)
        return (athlete, None) if athlete.has_health_consent else (None, Response({'detail': CONSENT_NEEDED}, status=403))
    coach = _coach_or_none(request)
    if not coach:
        return None, Response({'detail': 'Only coaches can view an athlete’s climbs.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return None, Response({'detail': 'You do not coach this athlete.'}, status=404)
    if not athlete.has_health_consent:
        return None, Response({'detail': COACH_CONSENT_NEEDED}, status=403)
    return athlete, None


def _efforts(athlete, **filters):
    """The rider's counted efforts, oldest first."""
    return (ClimbEffort.objects.filter(climb__athlete=athlete, activity__in=cycling_rides(athlete, 'outdoor'), **filters)
            .select_related('activity', 'climb').order_by('activity__started_at', 'start_seconds', 'id'))


def effort_json(effort, zone):
    ride = effort.activity
    return {
        'id': effort.id, 'ride_id': ride.id, 'ride_name': ride.name,
        'date': ride.started_at.astimezone(zone).date().isoformat(),
        'seconds': round(effort.seconds), 'avg_power': effort.avg_power, 'watts_per_kg': effort.watts_per_kg,
        'vam': effort.vam, 'start_seconds': effort.start_seconds, 'end_seconds': effort.end_seconds,
    }


def climb_json(climb, efforts, zone):
    """A climb with its effort count, fastest and latest effort, and the latest against the one before."""
    latest = efforts[-1]
    previous = efforts[-2] if len(efforts) > 1 else None
    change = previous and {
        'seconds': round(latest.seconds) - round(previous.seconds),
        'avg_power': (round(latest.avg_power - previous.avg_power)
                      if latest.avg_power is not None and previous.avg_power is not None else None),
    }
    return {
        'id': climb.id, 'distance_m': climb.distance_m, 'gain_m': climb.gain_m, 'avg_grade': climb.avg_grade,
        'efforts': len(efforts), 'best': effort_json(min(efforts, key=lambda effort: effort.seconds), zone),
        'latest': effort_json(latest, zone), 'change': change,
    }


def _named(athlete, athlete_id):
    """The athlete's name on a coach's view, so the page says whose climbs they are."""
    return {} if athlete_id is None else {'athlete_name': athlete.name}


@api_view(['GET'])
def climbs(request, athlete_id=None):
    athlete, refusal = _rider(request, athlete_id)
    if refusal:
        return refusal
    by_climb = {}
    for effort in _efforts(athlete):
        by_climb.setdefault(effort.climb_id, []).append(effort)
    zone = athlete_zone(athlete)
    rows = sorted(by_climb.values(), key=lambda efforts: (efforts[-1].activity.started_at, efforts[-1].start_seconds),
                  reverse=True)
    return Response({**_named(athlete, athlete_id), 'climbs': [climb_json(efforts[0].climb, efforts, zone) for efforts in rows]})


@api_view(['GET'])
def climb_detail(request, climb_id, athlete_id=None):
    athlete, refusal = _rider(request, athlete_id)
    if refusal:
        return refusal
    efforts = list(_efforts(athlete, climb_id=climb_id))
    if not efforts:
        get_object_or_404(athlete.climbs, pk=climb_id)
        return Response({'detail': 'No counted rides reach this climb.'}, status=404)
    zone = athlete_zone(athlete)
    return Response({**_named(athlete, athlete_id), 'climb': climb_json(efforts[0].climb, efforts, zone),
                     'efforts': [effort_json(effort, zone) for effort in reversed(efforts)]})


def ride_climb_efforts(ride):
    """The ride's climb efforts in ride order, for the ride page."""
    if not is_outdoor_ride(ride):   # confirmed as a duplicate, or marked indoor since it was scanned
        return []
    return [{
        'climb_id': effort.climb_id, 'distance_m': effort.climb.distance_m, 'gain_m': effort.climb.gain_m,
        'avg_grade': effort.climb.avg_grade, 'seconds': round(effort.seconds), 'avg_power': effort.avg_power,
        'watts_per_kg': effort.watts_per_kg, 'vam': effort.vam,
        'start_seconds': effort.start_seconds, 'end_seconds': effort.end_seconds,
    } for effort in ride.climb_efforts.select_related('climb').order_by('start_seconds', 'id')]


def climbs_pending(ride):
    """Whether the ride waits for a climb scan that can run now: outdoor, not yet scanned, and readable again
    (from Strava, or a kept FIT file)."""
    return rides_lacking_climbs(ride.athlete).filter(pk=ride.pk).exists()


def scan_imported_ride(ride, data):
    """Find climbs on a ride just imported from a FIT file, from that file. A failure never fails the import:
    a ride that can be read again stays queued for the next open or the backfill."""
    if not is_outdoor_ride(ride):
        return
    try:
        scan_climbs(ride, data)
    except Exception:   # noqa: BLE001 - the ride is imported either way
        logger.exception('Climb scan failed for imported ride %s', ride.pk)


def scan_opened_ride(ride):
    """Scan the rider's ride for climbs when its page is opened and it hasn't been scanned. Returns the response
    with the ride's climb efforts and whether a scan is still pending."""
    if not ride.athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    # One scan per ride at a time, and a failed one is retried at most every SCAN_RETRY_SECONDS, so opening a
    # ride again (or in two tabs) can't spend the app's shared Strava quota.
    if climbs_pending(ride) and cache.add(f'climb-scan:{ride.pk}', 1, SCAN_RETRY_SECONDS):
        try:
            scan_climbs(ride)
        except BackfillStopped:
            return Response({'detail': 'Climbs can’t be checked right now. They’ll be found later.'}, status=503)
    # Pending first: a scan saved between the two reads then shows its efforts rather than none with nothing pending.
    pending = climbs_pending(ride)
    return Response({'climbs_pending': pending, 'climb_efforts': ride_climb_efforts(ride)})
