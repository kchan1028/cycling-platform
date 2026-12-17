"""A rider or their active coach sees whether the same intensity is being rated harder (services/rpe_drift.py)."""
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.rpe_drift import rpe_drift
from training.services.season_analysis import rider_zone
from training.services.trends import RIDE_TYPES
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET'])
def rpe_drift_view(request, athlete_id=None):
    if athlete_id is None:
        athlete = current_athlete(request)
    else:
        coach = _coach_or_none(request)
        if not coach:
            return Response({'detail': 'Only coaches can view an athlete’s training analysis.'}, status=403)
        athlete = _coached_athlete_or_none(coach, athlete_id)
        if not athlete:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
    if not athlete.has_health_consent:
        return Response({'detail': 'Training data consent is required to view this analysis.'}, status=403)
    ride_type = request.query_params.get('ride_type', 'all')
    if ride_type not in RIDE_TYPES:
        return Response({'detail': 'Unknown ride type.'}, status=400)
    now = timezone.now()
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    return Response({'today': today.isoformat(), **rpe_drift(athlete, today, now, zone, ride_type)})
