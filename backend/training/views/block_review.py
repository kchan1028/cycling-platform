"""A rider or their active coach reviews completed cycling weeks."""
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.coaching.block_review import block_review
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET'])
def training_block_review(request, athlete_id=None):
    if athlete_id is None:
        athlete = current_athlete(request)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return Response({'detail': 'Coach access required.'}, status=403)
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
    if not athlete.has_health_consent:
        return Response({'detail': 'Training data consent is required to review recorded rides.'}, status=403)
    try:
        data = block_review(athlete, request.query_params.get('start'), request.query_params.get('end'), timezone.now())
    except ValueError as exc:
        return Response({'detail': str(exc)}, status=400)
    return Response(data)
