"""The rider's preview of changes to the next four weeks, and saving them once confirmed (services/plan_preview.py)."""
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services import plan_preview
from training.services.season_analysis import rider_zone

CONSENT_NEEDED = 'Turn on training data consent in My profile to preview your training load.'


@api_view(['POST'])
def preview_plan_changes(request):
    """{changes: [{workout_id, action: move|skip|shorten, date?, option?}]}: the saved plan and the plan with
    those changes, side by side. The rider's own calendar only; uses their recorded rides, so needs consent."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    zone = rider_zone(athlete)
    now = timezone.now()
    try:
        return Response(plan_preview.preview(athlete, now.astimezone(zone).date(), now, zone, request.data))
    except plan_preview.PreviewError as exc:
        return Response({'detail': str(exc)}, status=400)


@api_view(['POST'])
def save_plan_changes(request):
    """{changes, plan_token}: saves the previewed changes together; 409 when the plan changed since the preview."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    today = timezone.now().astimezone(rider_zone(athlete)).date()
    try:
        return Response(plan_preview.save(athlete, today, request.data))
    except plan_preview.PlanChanged as exc:
        return Response({'detail': str(exc)}, status=409)
    except plan_preview.PreviewError as exc:
        return Response({'detail': str(exc)}, status=400)
