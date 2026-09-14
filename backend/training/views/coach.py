"""Endpoints for a coach to manage a roster of athletes, author training plan
templates, and assign those plans onto an athlete's calendar."""
import uuid
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone
from django.utils.text import slugify
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, CoachAthlete, Workout, WorkoutTemplateGroup, WorkoutTemplateGroupItem
from training.serializers import AthleteSerializer, WorkoutSerializer
from training.serializers.coach import WorkoutTemplateGroupInput
from training.serializers.workout_templates import WorkoutTemplateGroupSerializer


def _coach_or_none(request):
    athlete = current_athlete(request)
    return athlete if athlete.role == 'coach' else None


def _coached_athlete_or_none(coach, athlete_id):
    link = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id).select_related('athlete').first()
    return link.athlete if link else None


@api_view(['GET', 'POST'])
def coached_athletes(request):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a roster of athletes.'}, status=403)

    if request.method == 'POST':
        username = (request.data.get('username') or '').strip()
        if not username:
            return Response({'detail': 'username is required.'}, status=400)
        try:
            target = Athlete.objects.get(user__username=username)
        except Athlete.DoesNotExist:
            return Response({'detail': 'No athlete found with that username.'}, status=404)
        if target.role != 'athlete':
            return Response({'detail': 'That account is not an athlete account.'}, status=400)
        if target.id == coach.id:
            return Response({'detail': 'You cannot coach yourself.'}, status=400)
        _, created = CoachAthlete.objects.get_or_create(coach=coach, athlete=target)
        if not created:
            return Response({'detail': 'You already coach this athlete.'}, status=400)
        return Response(AthleteSerializer(target).data, status=201)

    athletes = Athlete.objects.filter(coaches__coach=coach).order_by('name')
    return Response(AthleteSerializer(athletes, many=True).data)


@api_view(['DELETE'])
def remove_coached_athlete(request, athlete_id):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a roster of athletes.'}, status=403)
    deleted, _ = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id).delete()
    if not deleted:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    return Response(status=204)


@api_view(['GET'])
def coached_athlete_workouts(request, athlete_id):
    """Read-only view of a coached athlete's full training calendar."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can view an athlete roster.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    workouts = athlete.workouts.order_by('scheduled_date')
    return Response({
        'athlete': AthleteSerializer(athlete).data,
        'workouts': WorkoutSerializer(workouts, many=True).data,
    })


def _unique_template_key(name):
    base = slugify(name)[:24] or 'plan'
    return f'{base}-{uuid.uuid4().hex[:8]}'


@api_view(['GET', 'POST'])
def coach_templates(request):
    """A coach's training plan templates: the built-in plans plus any this coach has authored."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage training plan templates.'}, status=403)

    if request.method == 'POST':
        serializer = WorkoutTemplateGroupInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        validated = serializer.validated_data

        group = WorkoutTemplateGroup.objects.create(
            key=_unique_template_key(validated['name']),
            name=validated['name'],
            description=validated.get('description', ''),
            created_by=coach,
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
            )
        return Response(WorkoutTemplateGroupSerializer(group).data, status=201)

    groups = WorkoutTemplateGroup.objects.filter(
        Q(created_by__isnull=True) | Q(created_by=coach)
    ).prefetch_related('items').order_by('order', 'id')
    return Response(WorkoutTemplateGroupSerializer(groups, many=True).data)


@api_view(['DELETE'])
def delete_coach_template(request, group_id):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage training plan templates.'}, status=403)
    deleted, _ = WorkoutTemplateGroup.objects.filter(id=group_id, created_by=coach).delete()
    if not deleted:
        return Response({'detail': 'Template not found, or it is not one you created.'}, status=404)
    return Response(status=204)


@api_view(['POST'])
def assign_training_plan(request, athlete_id):
    """Apply a built-in or coach-authored WorkoutTemplateGroup plan onto a coached athlete's calendar."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can assign training plans.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    group_key = request.data.get('group_key')
    if not group_key:
        return Response({'detail': 'group_key is required.'}, status=400)
    group = WorkoutTemplateGroup.objects.filter(key=group_key).filter(
        Q(created_by__isnull=True) | Q(created_by=coach)
    ).prefetch_related('items').first()
    if not group:
        return Response({'detail': 'Unknown training plan.'}, status=404)

    week_start_str = request.data.get('week_start')
    if week_start_str:
        try:
            week_start = date.fromisoformat(week_start_str)
        except ValueError:
            return Response({'detail': 'week_start must be an ISO date (YYYY-MM-DD).'}, status=400)
    else:
        today = timezone.now().date()
        week_start = today - timedelta(days=today.weekday())

    created = [
        Workout.objects.create(
            athlete=athlete,
            scheduled_date=week_start + timedelta(days=item.day_offset),
            name=item.title,
            workout_type=item.workout_type,
            duration_minutes=item.duration_minutes,
            target_intensity=item.target_intensity,
            status='planned',
            notes=item.notes,
            is_draft=True,
        )
        for item in group.items.all()
    ]

    return Response(WorkoutSerializer(created, many=True).data, status=201)


@api_view(['POST'])
def publish_draft_workouts(request, athlete_id):
    """Make all of a coached athlete's currently-drafted workouts visible to them."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can publish a training plan.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    draft_ids = list(athlete.workouts.filter(is_draft=True).values_list('id', flat=True))
    Workout.objects.filter(id__in=draft_ids).update(is_draft=False)
    # Re-fetch rather than reuse the pre-update queryset results, which would
    # still carry the stale in-memory is_draft=True from before the UPDATE.
    published = Workout.objects.filter(id__in=draft_ids).order_by('scheduled_date')
    return Response(WorkoutSerializer(published, many=True).data)


@api_view(['DELETE'])
def delete_coach_draft_workout(request, athlete_id, workout_id):
    """Remove a single workout from a coached athlete's calendar, while it's still a draft."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can manage a draft plan.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)

    deleted, _ = Workout.objects.filter(id=workout_id, athlete=athlete, is_draft=True).delete()
    if not deleted:
        return Response({'detail': 'Draft workout not found. Published workouts cannot be removed this way.'}, status=404)
    return Response(status=204)
