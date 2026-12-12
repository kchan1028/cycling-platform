"""HTTP handlers for challenge events; business logic lives in services."""
from django.shortcuts import get_object_or_404
from django.utils import timezone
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


@api_view(['GET', 'POST'])
def challenges(request):
    athlete = current_athlete(request)
    today = timezone.now().date()
    if request.method == 'POST':
        zone = request.data.get('timezone') if isinstance(request.data, dict) else None
        serializer = ChallengeInput(data=request.data, context={'timezone': zone})
        serializer.is_valid(raise_exception=True)
        event = create_challenge(athlete, serializer.validated_data)
        # Its status on the same date the start was checked against.
        return Response(challenge_summary(event, athlete, rider_today(zone)), status=201)
    return Response([
        challenge_summary(event, athlete, today)
        for event in Challenge.objects.order_by('-starts_on', '-pk')
    ])


@api_view(['POST', 'DELETE'])
def registration(request, challenge_id):
    athlete = current_athlete(request)
    event = get_object_or_404(Challenge, pk=challenge_id)
    today = timezone.now().date()
    try:
        event = set_registration(event, athlete, joining=request.method == 'POST', today=today)
    except ChallengeEnded as error:
        return Response({'detail': str(error)}, status=400)
    return Response(challenge_summary(event, athlete, today))


@api_view(['GET'])
def leaderboard(request, challenge_id):
    event = get_object_or_404(Challenge, pk=challenge_id)
    entries = challenge_leaderboard(event, current_athlete(request), timezone.now().date())
    return Response({'entries': entries})
