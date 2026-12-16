from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete
from training.services import weekly_summary
from training.services.season_analysis import rider_zone

FIELDS = {'today': 'weekly_summary_today', 'email': 'weekly_summary_email'}


@api_view(['GET', 'PATCH'])
def weekly_summary_settings(request):
    """Where the rider gets their weekly summary (PATCH `today` or `email` as true or false), and the latest
    summary when they get it on Today."""
    viewer = current_athlete(request)
    if request.method == 'PATCH':
        if not isinstance(request.data, dict) or not request.data or set(request.data) - set(FIELDS) \
                or not all(isinstance(value, bool) for value in request.data.values()):
            raise ValidationError(f"Send any of {', '.join(FIELDS)} as true or false.")
        Athlete.objects.filter(pk=viewer.pk).update(**{FIELDS[key]: value for key, value in request.data.items()})
        viewer.refresh_from_db(fields=list(FIELDS.values()))
    latest = weekly_summary.latest(viewer, timezone.now().astimezone(rider_zone(viewer)).date()) \
        if viewer.weekly_summary_today and viewer.has_health_consent else None
    return Response({**{key: getattr(viewer, field) for key, field in FIELDS.items()},
                     'email_verified': bool(viewer.email_verified_at and viewer.user and viewer.user.email),
                     'health_consent': viewer.has_health_consent,
                     'latest': latest.content if latest else None})


@api_view(['POST'])
@permission_classes([AllowAny])
def turn_off_weekly_summary(request):
    """The email's turn-off link: works signed out, from the signed token in the link."""
    token = request.data.get('token') if isinstance(request.data, dict) else None
    if not isinstance(token, str) or not weekly_summary.turn_off(token):
        return Response({'detail': 'This link is invalid. Turn the weekly summary off in Profile instead.'}, status=400)
    return Response({'detail': 'Weekly summary emails are off. You can turn them back on in Profile.'})
