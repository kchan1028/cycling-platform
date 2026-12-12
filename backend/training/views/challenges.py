"""HTTP handlers for challenge events; business logic lives in services."""
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Challenge
from training.serializers import ChallengeInput
from training.services.challenges import (
    ChallengeEnded,
    challenge_leaderboard,
    challenge_summary,
    create_challenge,
    rider_today,
    set_registration,
)


def _zone(request):
    # The browser's IANA time zone, sent as ?timezone= with every challenge call,
    # so "today" (start dates, status, joining, scoring) is the rider's today.
    return request.query_params.get('timezone')


@api_view(['GET', 'POST'])
def challenges(request):
    athlete = current_athlete(request)
    today = rider_today(_zone(request))
    if request.method == 'POST':
        serializer = ChallengeInput(data=request.data, context={'today': today})
        serializer.is_valid(raise_exception=True)
        event = create_challenge(athlete, serializer.validated_data)
        return Response(challenge_summary(event, athlete, today), status=201)
    return Response([
        challenge_summary(event, athlete, today)
        for event in Challenge.objects.order_by('-starts_on', '-pk')
    ])


@api_view(['POST', 'DELETE'])
def registration(request, challenge_id):
    athlete = current_athlete(request)
    event = get_object_or_404(Challenge, pk=challenge_id)
    today = rider_today(_zone(request))
    try:
        event = set_registration(event, athlete, joining=request.method == 'POST', today=today)
    except ChallengeEnded as error:
        return Response({'detail': str(error)}, status=400)
    return Response(challenge_summary(event, athlete, today))


@api_view(['GET'])
def leaderboard(request, challenge_id):
    event = get_object_or_404(Challenge, pk=challenge_id)
    entries = challenge_leaderboard(event, current_athlete(request), rider_today(_zone(request)))
    return Response({'entries': entries})
