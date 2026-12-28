"""Move or copy a block of workouts on the rider's own calendar, or on a coached athlete's calendar by their
active coach: preview first, then apply what was previewed in one transaction."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, CoachAthlete, Workout
from training.serializers import WorkoutSerializer
from training.services import garmin as garmin_service
from training.services import wahoo as wahoo_service
from training.services import workout_block as block
from training.services.challenges import athlete_today
from training.services.health_withdrawal import marks_copy
from training.views.coach import _coach_or_none, _coached_athlete_or_none, _snapshot, visible_to

GARMIN_BUDGET_SECONDS = 20   # after this, moved copies stay marked out of date for the rider to resend


def _visible(athlete, coach):
    """What the viewer may see and change: a rider their published workouts; a coach also their own drafts."""
    workouts = Workout.objects.filter(athlete=athlete)
    return workouts.filter(visible_to(coach)) if coach else workouts.filter(is_draft=False)


def _preview(request, athlete, coach):
    try:
        parsed = block.parse(request.data, athlete_today(athlete))
    except block.BlockError as exc:
        return Response({'detail': str(exc)}, status=400)
    try:
        workouts = block.workouts_in(_visible(athlete, coach), *parsed[1:])
    except block.BlockError as exc:
        return Response({'detail': str(exc)}, status=400)
    prefs = athlete.plan_preferences
    result = block.plan(*parsed, workouts, prefs)
    viewer = coach or athlete
    return Response({**block.preview_json(*parsed, result),
                     'preview_token': block.fingerprint(viewer.id, *parsed, workouts, prefs)})


def _apply(request, athlete, coach):
    try:
        mode, start, end, new_start = parsed = block.parse(request.data, athlete_today(athlete))
    except block.BlockError as exc:
        return Response({'detail': str(exc)}, status=400)
    token = request.data.get('preview_token')
    if not isinstance(token, str) or not token:
        return Response({'detail': 'Preview the change before applying it.'}, status=400)
    viewer = coach or athlete
    moved_ids, created = [], []
    with transaction.atomic():
        # Athlete row first, then the workouts: the order Garmin, Wahoo and coach publishing lock in.
        locked_athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if coach and not CoachAthlete.objects.select_for_update().filter(
                coach=coach, athlete=athlete, status='active').exists():
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        try:
            workouts = block.workouts_in(_visible(athlete, coach).select_for_update(), start, end, new_start)
        except block.BlockError as exc:
            return Response({'detail': str(exc)}, status=400)
        prefs = locked_athlete.plan_preferences
        if block.fingerprint(viewer.id, *parsed, workouts, prefs) != token:
            return Response({'detail': 'This calendar changed after the preview. Preview again.'}, status=409)
        result = block.plan(*parsed, workouts, prefs)
        for placement in result['placements']:
            workout, to = placement['workout'], placement['to']
            if mode == block.MOVE:
                before = garmin_service.garmin_snapshot(workout)
                workout.scheduled_date = to
                fields = ['scheduled_date']
                # The coach's own move isn't an athlete edit on the roster.
                if coach and workout.assigned_by_id == coach.id and workout.assigned_snapshot:
                    workout.assigned_snapshot = {**workout.assigned_snapshot, 'date': to.isoformat()}
                    fields.append('assigned_snapshot')
                workout.save(update_fields=fields)
                if garmin_service.garmin_snapshot(workout) != before:
                    garmin_service.mark_needs_sync(workout.pk)   # same transaction as the move
                moved_ids.append(workout.pk)
            else:
                copy = Workout(**block.copy_fields(workout, to, marks_copy(workout, locked_athlete)))
                if coach:
                    copy.assigned_by = coach
                    if not copy.is_draft:
                        copy.assigned_snapshot = _snapshot(copy)
                copy.save()
                created.append(copy.pk)
    # Like a single move: a Garmin copy is replaced after the commit; a failure (or running out of time)
    # leaves it marked out of date for the rider to send again. Wahoo copies don't follow moves, so a
    # moved workout sent there shows as needing a resend.
    garmin_sync = {}
    deadline = timezone.now() + timedelta(seconds=GARMIN_BUDGET_SECONDS)
    for workout in Workout.objects.filter(pk__in=moved_ids, garmin_out_of_date=True).select_related('athlete'):
        garmin_sync[workout.pk] = garmin_service.sync_change(workout) if timezone.now() < deadline else 'failed'
    # Read again with the viewer's access as it is now: a coach whose link ended meanwhile gets nothing back.
    still_allowed = not coach or CoachAthlete.objects.filter(coach=coach, athlete=athlete, status='active').exists()
    changed = list(_visible(athlete, coach).filter(pk__in=moved_ids + created)
                   .select_related('completed_activity', 'athlete').order_by('scheduled_date', 'id')) if still_allowed else []
    return Response({
        'mode': mode,
        'workouts': WorkoutSerializer(changed, many=True).data,
        'skipped': block.skipped_json(result),
        'garmin_sync': garmin_sync,
        'wahoo_resend': sum(1 for w in changed if w.pk in moved_ids and wahoo_service.out_of_date(w)),
    })


@api_view(['POST'])
def preview_block(request):
    return _preview(request, current_athlete(request), None)


@api_view(['POST'])
def apply_block(request):
    return _apply(request, current_athlete(request), None)


def _coached(request, athlete_id):
    coach = _coach_or_none(request)
    if not coach:
        return None, None, Response({'detail': 'Only coach accounts can change an athlete’s calendar.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return None, None, Response({'detail': 'You do not coach this athlete.'}, status=404)
    return coach, athlete, None


@api_view(['POST'])
def coached_preview_block(request, athlete_id):
    coach, athlete, error = _coached(request, athlete_id)
    return error or _preview(request, athlete, coach)


@api_view(['POST'])
def coached_apply_block(request, athlete_id):
    coach, athlete, error = _coached(request, athlete_id)
    return error or _apply(request, athlete, coach)
