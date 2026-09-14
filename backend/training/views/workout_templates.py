"""Read-only endpoints for the workout template catalog and template groups."""
from rest_framework.viewsets import ReadOnlyModelViewSet

from training.models import WorkoutTemplate, WorkoutTemplateGroup
from training.serializers.workout_templates import (
    WorkoutTemplateGroupSerializer,
    WorkoutTemplateSerializer,
)


class WorkoutTemplateViewSet(ReadOnlyModelViewSet):
    queryset = WorkoutTemplate.objects.all()
    serializer_class = WorkoutTemplateSerializer


class WorkoutTemplateGroupViewSet(ReadOnlyModelViewSet):
    # Coach-authored plans are only surfaced to that coach via /coach/templates/,
    # not in this shared catalog every athlete's own "Apply Training Plan" uses.
    queryset = WorkoutTemplateGroup.objects.filter(created_by__isnull=True).prefetch_related('items')
    serializer_class = WorkoutTemplateGroupSerializer
