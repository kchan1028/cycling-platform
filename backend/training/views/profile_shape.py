from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.power_profile import power_profile_shape
from training.services.trends import RIDE_TYPES
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET'])
def power_profile_view(request, athlete_id=None):
    """The rider's own power profile, or a coached athlete's for their active coach
    (read-only, and only with the athlete's training data consent)."""
    if athlete_id is None:
        athlete = current_athlete(request)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return Response({'detail': 'Only coaches can view an athlete’s power profile.'}, status=403)
        # Checked on every request, so ending the link or withdrawing consent hides it at once.
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        if not athlete.has_health_consent:
            return Response({'detail': 'This athlete hasn’t given training data consent, so their power profile '
                                       'isn’t shared.'}, status=403)

    ride_type = request.query_params.get('ride_type', 'all')
    if ride_type not in RIDE_TYPES:
        return Response({'detail': 'Unknown ride type.'}, status=400)
    return Response(power_profile_shape(athlete, timezone.now(), ride_type))
