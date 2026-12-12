"""A coach reads one of a coached athlete's rides: the same ride page the
athlete sees, without any way to change the ride."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.models import Athlete, CoachAthlete
from training.serializers import ActivitySerializer
from training.views import timeline_response
from training.views.coach import RIDE_PAGE_SPORTS, _coach_and_athlete


def _coached_ride(request, athlete_id, activity_id):
    """The ride, or the response that refuses it."""
    coach, athlete, error = _coach_and_athlete(request, athlete_id)
    if error:
        return None, error
    if not athlete.has_health_consent:
        return None, Response({'detail': 'This athlete hasn’t turned on training data consent.'}, status=403)
    ride = athlete.activities.filter(pk=activity_id, sport_type__in=RIDE_PAGE_SPORTS) \
        .prefetch_related('feedback__coach').first()
    if not ride:
        return None, Response({'detail': 'Ride not found.'}, status=404)
    ride.coach = coach
    return ride, None


def _still_allowed(coach, athlete_id):
    """Access checked again after a slow Strava fetch: the athlete may have
    removed the coach or withdrawn consent while it ran."""
    return CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active').exists() and \
        Athlete.objects.filter(pk=athlete_id, health_data_consent_at__isnull=False).exists()


@api_view(['GET'])
def coached_ride(request, athlete_id, activity_id):
    ride, error = _coached_ride(request, athlete_id, activity_id)
    return error or Response(ActivitySerializer(ride).data)


@api_view(['POST'])
def coached_ride_timeline(request, athlete_id, activity_id):
    """Strava samples only: a coach can't load a FIT file onto the athlete's ride."""
    ride, error = _coached_ride(request, athlete_id, activity_id)
    if error:
        return error
    if not ride.strava_id:
        return Response({'detail': 'Only rides imported from Strava have a timeline a coach can open.'}, status=400)
    response = timeline_response(ride)
    if not _still_allowed(ride.coach, ride.athlete_id):
        return Response({'detail': 'You no longer have access to this athlete’s rides.'}, status=403)
    return response
