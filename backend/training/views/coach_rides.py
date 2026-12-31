"""A coach reads one of a coached athlete's rides: the same ride page the
athlete sees, without any way to change the ride."""
import hashlib

from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Activity, Athlete, CoachAthlete, SavedRecording
from training.serializers import ActivitySerializer
from training.services import saved_recordings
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


def _still_allowed(coach, ride, recording):
    """Access checked again after reading the samples: while that ran the athlete
    may have removed the coach, withdrawn consent, deleted the ride, removed the
    kept file or disconnected Strava (which deletes Strava rides and unlinks the
    rest). `recording` is the lookup that finds the ride with the samples just read."""
    return CoachAthlete.objects.filter(coach=coach, athlete_id=ride.athlete_id, status='active').exists() and \
        Athlete.objects.filter(pk=ride.athlete_id, health_data_consent_at__isnull=False).exists() and \
        Activity.objects.filter(pk=ride.pk, athlete_id=ride.athlete_id, **recording).exists()


@api_view(['GET'])
def coached_ride(request, athlete_id, activity_id):
    ride, error = _coached_ride(request, athlete_id, activity_id)
    if error:
        return error
    # The same highlights and comparison the athlete sees, against their own earlier rides.
    viewer = {'viewer_coach_id': current_athlete(request).id}   # replies to other coaches stay with them
    # Climb efforts as found so far: a coach's view never scans the ride (it stays read-only).
    return Response({**ActivitySerializer(ride, context=viewer).data, 'highlights': ride_highlights(ride),
                     'comparison': ride_comparison(ride), 'climb_efforts': ride_climb_efforts(ride),
                     # Whether the athlete kept the FIT file, so its timeline opens. Its name and the file stay theirs.
                     'has_recording': SavedRecording.objects.filter(activity=ride).exists()})


@api_view(['POST'])
def coached_ride_timeline(request, athlete_id, activity_id):
    """The timeline from the FIT file the athlete kept with the ride, else from Strava, as on the athlete's own
    page; source=saved or source=strava asks for one of them only. A file sent by the coach is
    never read, so they can't load one onto the athlete's ride.
    Every kept file was saved under wording that says coaches can open its timeline: none existed before it did."""
    ride, error = _coached_ride(request, athlete_id, activity_id)
    if error:
        return error
    source = request.data.get('source')
    # A source asked for by name is never swapped for the other, which the page would show under the wrong name.
    if source == 'strava' and not ride.strava_id:
        return Response({'detail': 'This ride is no longer linked to Strava.'}, status=400)
    data = None if source == 'strava' else saved_recordings.data_for(ride)
    if data is None and source == 'saved':
        return Response({'detail': 'The athlete no longer keeps a FIT file with this ride.'}, status=400)
    if data is None and not ride.strava_id:
        return Response({'detail': 'This ride has no recording you can open. The athlete can keep its FIT file with the ride.'},
                        status=400)
    recording = {'strava_id': ride.strava_id} if data is None \
        else {'saved_recording__sha256': hashlib.sha256(data).hexdigest()}
    response = timeline_response(ride, data, workout_start=request.data.get('workout_start_seconds'))
    if not _still_allowed(ride.coach, ride, recording):
        return Response({'detail': 'You no longer have access to this athlete’s rides.'}, status=403)
    # The GPS track shows where the athlete lives and rides, and athletes can be minors, so a
    # coach gets it only while the athlete has opted in. One query, after the samples are read, checks the
    # opt-in together with the coach link, consent and the ride, so they come from one state.
    shares_route = Athlete.objects.filter(
        pk=ride.athlete_id, coach_route_sharing_at__isnull=False, health_data_consent_at__isnull=False,
        coaches__coach=ride.coach, coaches__status='active',
        activities__pk=ride.pk, **{f'activities__{field}': value for field, value in recording.items()}).exists()
    if response.status_code == 200 and not shares_route:
        response.data.pop('route', None)
        response.data.pop('race_pacing_review', None)
    if response.status_code == 200:
        response.data.pop('drag_analysis', None)   # only the rider sees their drag test
        response.data.pop('drag_waiting', None)
    return response
