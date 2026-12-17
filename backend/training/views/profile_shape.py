from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete
from training.services.coach_explanations import explanation
from training.services.coaching.persist import LIMITER_KEY
from training.services.coaching.planner import limiter_rule
from training.services.power_profile import power_profile_shape
from training.services.trends import RIDE_TYPES
from training.views.coach import _coach_or_none, _coached_athlete_or_none


@api_view(['GET', 'PATCH'])
def power_profile_view(request, athlete_id=None):
    """The rider's own power profile, or a coached athlete's for their active coach
    (only with the athlete's training data consent). PATCH {'train_limiter': bool}
    turns on or off leaning weekly plans toward the limiter, for the rider or that coach."""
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

    if request.method == 'PATCH':
        value = request.data.get(LIMITER_KEY) if isinstance(request.data, dict) else None
        if not isinstance(value, bool):
            return Response({'detail': 'train_limiter must be true or false.'}, status=400)
        with transaction.atomic():
            # Locked, so a week saved at the same time (which writes the standing choices) keeps this change.
            locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
            locked.plan_preferences = {**locked.plan_preferences, LIMITER_KEY: value}
            locked.save(update_fields=['plan_preferences'])
        return Response({LIMITER_KEY: value})

    ride_type = request.query_params.get('ride_type', 'all')
    if ride_type not in RIDE_TYPES:
        return Response({'detail': 'Unknown ride type.'}, status=400)
    return Response({**power_profile_shape(athlete, timezone.now(), ride_type),
                     LIMITER_KEY: athlete.plan_preferences.get(LIMITER_KEY, True),
                     # Which session each limiter's week leans toward, and in which weeks, for the weekly-plan switch.
                     'limiter_rule': limiter_rule(),
                     # A coach's note on what the limiter sessions are for, with who wrote it and when.
                     'limiter_note': explanation(athlete, 'limiter', current_athlete(request))})
