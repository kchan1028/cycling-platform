from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from training.auth import current_athlete
from training.services import weekly_summary
from training.services.season_analysis import rider_zone

@api_view(['GET'])
def latest_weekly_summary(request):
    """The rider's latest weekly summary when they get it on Today, else None. Where they get it is set with
    the other notifications (views/notifications.py)."""
    viewer = current_athlete(request)
    latest = weekly_summary.latest(viewer, timezone.now().astimezone(rider_zone(viewer)).date()) \
        if viewer.weekly_summary_today and viewer.has_health_consent else None
    return Response({'latest': latest.content if latest else None})


@api_view(['POST'])
@permission_classes([AllowAny])
def turn_off_weekly_summary(request):
    """The email's turn-off link: works signed out, from the signed token in the link."""
    token = request.data.get('token') if isinstance(request.data, dict) else None
    if not isinstance(token, str) or not weekly_summary.turn_off(token):
        return Response({'detail': 'This link is invalid. Turn the weekly summary off in Profile, Notifications instead.'}, status=400)
    return Response({'detail': 'Weekly summary emails are off. You can turn them back on in Profile, Notifications.'})
