from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.ride_environment import ride_environment
from training.services.season_analysis import rider_zone


@api_view(['GET'])
def ride_environment_view(request):
    """The rider's outdoor rides compared by temperature and by altitude (Lab's Environment card). Only with training
    data consent, which the saved results come from."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': 'Turn on training data consent in My profile first.'}, status=403)
    return Response(ride_environment(athlete, timezone.now(), rider_zone(athlete)))
