"""The rider's climbs: each climb's best and most recent effort and how the latest compares with the one
before, and every effort on one climb. Rides confirmed as duplicates and indoor rides don't count."""
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import ClimbEffort
from training.services.challenges import athlete_zone
from training.services.climbs import is_outdoor_ride
from training.services.trends import cycling_rides

CONSENT_NEEDED = 'Turn on training data consent in My profile to see your climbs.'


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


@api_view(['GET'])
def climbs(request):
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    by_climb = {}
    for effort in _efforts(athlete):
        by_climb.setdefault(effort.climb_id, []).append(effort)
    zone = athlete_zone(athlete)
    rows = sorted(by_climb.values(), key=lambda efforts: (efforts[-1].activity.started_at, efforts[-1].start_seconds),
                  reverse=True)
    return Response({'climbs': [climb_json(efforts[0].climb, efforts, zone) for efforts in rows]})


@api_view(['GET'])
def climb_detail(request, climb_id):
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    efforts = list(_efforts(athlete, climb_id=climb_id))
    if not efforts:
        get_object_or_404(athlete.climbs, pk=climb_id)
        return Response({'detail': 'No counted rides reach this climb.'}, status=404)
    zone = athlete_zone(athlete)
    return Response({'climb': climb_json(efforts[0].climb, efforts, zone),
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
