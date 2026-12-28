"""A coach reads one of a coached athlete's rides: the same ride page the
athlete sees, without any way to change the ride."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Activity, Athlete, CoachAthlete
from training.serializers import ActivitySerializer
from training.services.ride_comparison import ride_comparison
from training.services.ride_highlights import ride_highlights
from training.views import timeline_response
from training.views.climbs import ride_climb_efforts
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


def _still_allowed(coach, ride):
    """Access checked again after a slow Strava fetch: while it ran the athlete
    may have removed the coach, withdrawn consent, deleted the ride or
    disconnected Strava (which deletes Strava rides and unlinks the rest)."""
    return CoachAthlete.objects.filter(coach=coach, athlete_id=ride.athlete_id, status='active').exists() and \
        Athlete.objects.filter(pk=ride.athlete_id, health_data_consent_at__isnull=False).exists() and \
        Activity.objects.filter(pk=ride.pk, athlete_id=ride.athlete_id, strava_id=ride.strava_id).exists()


@api_view(['GET'])
def coached_ride(request, athlete_id, activity_id):
    ride, error = _coached_ride(request, athlete_id, activity_id)
    if error:
        return error
    # The same highlights and comparison the athlete sees, against their own earlier rides.
    viewer = {'viewer_coach_id': current_athlete(request).id}   # replies to other coaches stay with them
    # Climb efforts as found so far: a coach's view never scans the ride (it stays read-only).
    return Response({**ActivitySerializer(ride, context=viewer).data, 'highlights': ride_highlights(ride),
                     'comparison': ride_comparison(ride), 'climb_efforts': ride_climb_efforts(ride)})


@api_view(['POST'])
def coached_ride_timeline(request, athlete_id, activity_id):
    """Strava samples only: a coach can't load a FIT file onto the athlete's ride."""
    ride, error = _coached_ride(request, athlete_id, activity_id)
    if error:
        return error
    if not ride.strava_id:
        return Response({'detail': 'Only rides imported from Strava have a timeline a coach can open.'}, status=400)
    response = timeline_response(ride, workout_start=request.data.get('workout_start_seconds'))
    if not _still_allowed(ride.coach, ride):
        return Response({'detail': 'You no longer have access to this athlete’s rides.'}, status=403)
    # The GPS track shows where the athlete lives and rides, and athletes can be minors, so a
    # coach gets it only while the athlete has opted in. One query, after the slow fetch, checks the
    # opt-in together with the coach link, consent and the ride, so they come from one state.
    shares_route = Athlete.objects.filter(
        pk=ride.athlete_id, coach_route_sharing_at__isnull=False, health_data_consent_at__isnull=False,
        coaches__coach=ride.coach, coaches__status='active',
        activities__pk=ride.pk, activities__strava_id=ride.strava_id).exists()
    if response.status_code == 200 and not shares_route:
        response.data.pop('route', None)
        response.data.pop('race_pacing_review', None)
    if response.status_code == 200:
        response.data.pop('drag_analysis', None)   # only the rider sees their drag test
        response.data.pop('drag_waiting', None)
    return response
