from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.interval_execution import interval_execution_season


@api_view(['GET'])
def interval_execution_view(request):
    """The rider's time in target on key sessions over the season (Lab's interval execution card). Only with training
    data consent, which the saved results come from."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': 'Turn on training data consent in My profile first.'}, status=403)
    return Response(interval_execution_season(athlete, timezone.now()))
