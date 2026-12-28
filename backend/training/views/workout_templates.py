"""Endpoints for the workout template catalog, template groups, and an
athlete's own self-authored training plans."""
import uuid

from django.db import transaction
from django.db.models import Q
from django.utils.text import slugify
from rest_framework.decorators import api_view, parser_classes
from rest_framework.generics import ListCreateAPIView
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.viewsets import ReadOnlyModelViewSet

from training.auth import current_athlete
from training.models import Athlete, SavedWorkout, WorkoutTemplate, WorkoutTemplateGroup, WorkoutTemplateGroupItem
from training.serializers.coach import WorkoutTemplateGroupInput
from training.serializers.workout_templates import (
    SavedWorkoutSerializer,
    WorkoutTemplateGroupSerializer,
    WorkoutTemplateSerializer,
)
from training.services.health_withdrawal import on_create
from training.services.workout_import import MAX_FILE_BYTES, WorkoutImportError, read_workout_file

class SavedWorkoutList(ListCreateAPIView):
    serializer_class = SavedWorkoutSerializer

    def get_queryset(self):
        return SavedWorkout.objects.filter(athlete__user=self.request.user).select_related('athlete')

    def perform_create(self, serializer):
        with transaction.atomic():   # the athlete row first, so a withdrawal is either before this or cleans it
            athlete = Athlete.objects.select_for_update().get(pk=current_athlete(self.request).pk)
            serializer.save(athlete=athlete, **on_create(athlete, serializer.validated_data, self.request.data))


@api_view(['POST'])
@parser_classes([MultiPartParser])
def import_saved_workouts(request):
    files = request.FILES.getlist('files')
    if not files:
        return Response({'detail': 'Choose at least one workout file.'}, status=400)

    athlete = current_athlete(request)
    imported, skipped = [], []
    for upload in files:
        try:
            fields = read_workout_file(upload.name, upload.read(MAX_FILE_BYTES + 1))
        except WorkoutImportError as exc:
            skipped.append({'file': upload.name, 'reason': str(exc)})
            continue
        # Keep the library defaults where the structure cannot supply a summary.
        saved = SavedWorkout.objects.create(athlete=athlete, **{
            key: value for key, value in fields.items() if value is not None
        })
        imported.append(saved)
    return Response({'imported': SavedWorkoutSerializer(imported, many=True).data, 'skipped': skipped})


class WorkoutTemplateViewSet(ReadOnlyModelViewSet):
    queryset = WorkoutTemplate.objects.all()
    serializer_class = WorkoutTemplateSerializer


class WorkoutTemplateGroupViewSet(ReadOnlyModelViewSet):
    # The plain built-in catalog. A coach's own authored plans are surfaced
    # to them via /coach/templates/, and an athlete's own via
    # /training-plans/, rather than in this shared read-only list.
    queryset = WorkoutTemplateGroup.objects.filter(created_by__isnull=True).prefetch_related('items')
    serializer_class = WorkoutTemplateGroupSerializer


def _unique_template_key(name):
    base = slugify(name)[:24] or 'plan'
    return f'{base}-{uuid.uuid4().hex[:8]}'


@api_view(['GET', 'POST'])
def my_templates(request):
    """An athlete's own training plan templates: the built-in plans plus any
    multi-day plan this athlete has authored themselves (distinct from a
    coach's own /coach/templates/, which they assign onto a coached
    athlete's calendar rather than their own)."""
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)

    if request.method == 'POST':
        serializer = WorkoutTemplateGroupInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        group = WorkoutTemplateGroup.objects.create(
            key=_unique_template_key(validated['name']),
            name=validated['name'],
            description=validated.get('description', ''),
            created_by=athlete,
        )
        for order, item in enumerate(validated['items']):
            WorkoutTemplateGroupItem.objects.create(
                group=group,
                order=order,
                day_offset=item['day_offset'],
                title=item['title'],
                workout_type=item['workout_type'],
                duration_minutes=item['duration_minutes'],
                target_intensity=item['target_intensity'],
                notes=item.get('notes', ''),
                structure=item.get('structure'),
            )
        return Response(WorkoutTemplateGroupSerializer(group).data, status=201)

    groups = WorkoutTemplateGroup.objects.filter(
        Q(created_by__isnull=True) | Q(created_by=athlete)
    ).order_by('order', 'id').prefetch_related('items')
    return Response(WorkoutTemplateGroupSerializer(groups, many=True).data)


@api_view(['DELETE'])
def delete_my_template(request, group_id):
    athlete = current_athlete(request)
    if not athlete:
        return Response({'detail': 'No athlete profile found.'}, status=400)
    deleted, _ = WorkoutTemplateGroup.objects.filter(id=group_id, created_by=athlete).delete()
    if not deleted:
        return Response({'detail': 'Template not found, or it is not one you created.'}, status=404)
    return Response(status=204)
