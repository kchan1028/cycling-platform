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
from training.services.race_types import RACE_TYPE_KEYS
from training.services.rider_profile import rider_profile
from training.services.trends import RIDE_TYPES
from training.views.coach import _coach_or_none, _coached_athlete_or_none


def _profile_athlete(request, athlete_id, what):
    """The signed-in rider, or a coached athlete for their active coach with the athlete's training
    data consent: (athlete, None), or (None, the refusal)."""
    if athlete_id is None:
        return current_athlete(request), None
    coach = _coach_or_none(request)
    if not coach:
        return None, Response({'detail': f'Only coaches can view an athlete’s {what}.'}, status=403)
    # Checked on every request, so ending the link or withdrawing consent hides it at once.
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return None, Response({'detail': 'You do not coach this athlete.'}, status=404)
    if not athlete.has_health_consent:
        return None, Response({'detail': f'This athlete hasn’t given training data consent, so their {what} '
                                         'isn’t shared.'}, status=403)
    return athlete, None


@api_view(['GET', 'PATCH'])
def power_profile_view(request, athlete_id=None):
    """The rider's own power profile, or a coached athlete's for their active coach
    (only with the athlete's training data consent). PATCH {'train_limiter': bool}
    turns on or off leaning weekly plans toward the limiter, for the rider or that coach."""
    athlete, refused = _profile_athlete(request, athlete_id, 'power profile')
    if refused is not None:
        return refused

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


@api_view(['GET'])
def rider_profile_view(request, athlete_id=None):
    """The five-axis rider profile against earlier periods and the rider's races (?race_type=all or a race
    type, ?ride_type=all, indoor or outdoor), for the rider or their active coach with the same checks as the
    power profile."""
    athlete, refused = _profile_athlete(request, athlete_id, 'rider profile')
    if refused is not None:
        return refused
    race_type = request.query_params.get('race_type', 'all')
    ride_type = request.query_params.get('ride_type', 'all')
    # Before race types, ?race_type=indoor or outdoor chose the setting; older clients still send it and
    # label the series from the race_type they get back, so it is echoed to them unchanged.
    legacy = race_type if race_type in ('indoor', 'outdoor') and 'ride_type' not in request.query_params else None
    if legacy:
        race_type, ride_type = 'all', legacy
    if race_type not in ('all', *RACE_TYPE_KEYS):
        return Response({'detail': 'Unknown race type.'}, status=400)
    if ride_type not in RIDE_TYPES:
        return Response({'detail': 'Unknown ride type.'}, status=400)
    profile = rider_profile(athlete, timezone.now(), race_type, ride_type)
    return Response({**profile, 'race_type': legacy} if legacy else profile)
