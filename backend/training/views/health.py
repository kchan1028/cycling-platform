"""Public health check for an outside uptime monitor (README, "Monitoring"). It says only whether the API answers
and whether the scheduler's heartbeat is fresh: no counts, names or personal data."""
from django.db import DatabaseError
from django.utils import timezone
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from training.services import scheduler


class HealthThrottle(AnonRateThrottle):
    rate = '30/min'

    def allow_request(self, request, view):
        try:
            return super().allow_request(request, view)
        except DatabaseError:   # the count lives in the database cache: let the check through to say it's down
            return True


@api_view(['GET'])
@authentication_classes([])      # no session: a monitor has no account
@permission_classes([AllowAny])
@throttle_classes([HealthThrottle])
def health(request):
    """200 {"status": "ok", "scheduler": "ok"} when all is well; 503 when the scheduler's heartbeat is stale
    ("scheduler": "stale") or the database can't be read ("database": "down"), so a monitor alerts on the status."""
    try:
        alive = scheduler.is_alive(timezone.now())
    except DatabaseError:
        return Response({'status': 'down', 'database': 'down'}, status=503)
    if not alive:
        return Response({'status': 'down', 'scheduler': 'stale'}, status=503)
    return Response({'status': 'ok', 'scheduler': 'ok'})
