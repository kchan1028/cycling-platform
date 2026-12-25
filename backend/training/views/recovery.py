"""A rider or their active coach sees how the rider is recovering (services/recovery.py). Check-ins are health
data, so both need the rider's training data consent."""
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.recovery import recovery_trends
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET'])
def recovery_view(request, athlete_id=None):
    if athlete_id is None:
        athlete = current_athlete(request)
        if not athlete.has_health_consent:
            return Response({'detail': 'Turn on consent for training and heart-rate data in Profile to see your '
                                       'recovery.'}, status=403)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return Response({'detail': 'Only coaches can view an athlete’s recovery.'}, status=403)
        # Checked on every request, so ending the link or withdrawing consent hides it at once.
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        if not athlete.has_health_consent:
            return Response({'detail': 'This athlete hasn’t given training data consent, so their check-ins aren’t '
                                       'shared.'}, status=403)
    # Weights are shown in the viewer's own unit.
    return Response({**recovery_trends(athlete, timezone.now()), 'weight_unit': current_athlete(request).weight_unit})
