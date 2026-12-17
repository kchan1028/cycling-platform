from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.repeatability import repeatability_season
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET'])
def repeatability_view(request, athlete_id=None):
    """Hard efforts, fade and time to exhaustion per ride over the season: the rider's own, or a coached athlete's
    for their active coach (only with the athlete's training data consent)."""
    if athlete_id is None:
        athlete = current_athlete(request)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return Response({'detail': 'Only coaches can view an athlete’s repeatability.'}, status=403)
        # Checked on every request, so ending the link or withdrawing consent hides it at once.
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        if not athlete.has_health_consent:
            return Response({'detail': 'This athlete hasn’t given training data consent, so their rides aren’t '
                                       'shared.'}, status=403)
    return Response(repeatability_season(athlete, timezone.now()))
