"""Assign one training plan to several coached athletes at once: preview what
it adds, replaces and keeps for each athlete, then publish it."""
import hashlib
import json
import re
from datetime import date, timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.models import (Athlete, CoachAthlete, PendingWahooDeletion, Workout, WorkoutTemplateGroup,
                             WorkoutTemplateGroupItem)
from training.services import garmin as garmin_service
from training.services import wahoo as wahoo_service
from training.views.coach import _coach_or_none, _snapshot, athlete_changes, athlete_labels, plan_workout_fields

MAX_ATHLETES = 50
PLAN_KEY = re.compile(r'[-a-zA-Z0-9_]{1,48}')   # a SlugField of 48


def _session(workout):
    return {'id': workout.id, 'date': workout.scheduled_date.isoformat(), 'name': workout.name,
            'workout_type': workout.workout_type, 'duration_minutes': workout.duration_minutes}


MAX_ID = 2**63 - 1   # the database's largest id


def _id_list(value):
    return isinstance(value, list) and all(isinstance(i, int) and not isinstance(i, bool) and 0 < i <= MAX_ID for i in value)


def _parse(request, coach):
    """The plan, its first Monday and the athletes, or an error response."""
    data = request.data if isinstance(request.data, dict) else {}
    group_key = data.get('group_key')
    if not isinstance(group_key, str) or not PLAN_KEY.fullmatch(group_key):
        group_key = ''
    group = WorkoutTemplateGroup.objects.filter(key=group_key).filter(
        Q(created_by__isnull=True) | Q(created_by=coach)).prefetch_related('items').first()
    if not group:
        return None, Response({'detail': 'Unknown training plan.'}, status=404)
    items = list(group.items.all())
    if not items:
        return None, Response({'detail': 'This plan has no workouts.'}, status=400)
    try:
        week_start = date.fromisoformat(data.get('week_start'))
        week_start + timedelta(days=max(item.day_offset for item in items))
    except (TypeError, ValueError, OverflowError):
        return None, Response({'detail': 'week_start must be an ISO date (YYYY-MM-DD).'}, status=400)
    if week_start.weekday() != 0:
        return None, Response({'detail': 'week_start must be a Monday.'}, status=400)
    ids = data.get('athlete_ids')
    if not _id_list(ids) or not ids:
        return None, Response({'detail': 'Choose at least one athlete.'}, status=400)
    ids = list(dict.fromkeys(ids))
    if len(ids) > MAX_ATHLETES:
        return None, Response({'detail': f'Choose up to {MAX_ATHLETES} athletes at a time.'}, status=400)
    links = CoachAthlete.objects.filter(coach=coach, athlete_id__in=ids, status='active').select_related('athlete')
    athletes = {link.athlete_id: link.athlete for link in links}
    if len(athletes) != len(ids):
        return None, Response({'detail': 'You do not coach one or more of these athletes.'}, status=404)
    return (group, week_start, [athletes[i] for i in ids]), None


def _classify(coach, workouts):
    """Sorts the athlete's workouts in the plan's dates into what the plan
    replaces and what it keeps: completed sessions, the athlete's own (and other
    coaches') sessions, and this coach's sessions the athlete edited."""
    out = {'replace': [], 'keep_edited': [], 'keep_completed': [], 'keep_other': []}
    for w in workouts:
        if w.completed_activity_id or w.status == 'completed':
            out['keep_completed'].append(w)
        elif w.assigned_by_id != coach.id:
            out['keep_other'].append(w)
        elif not w.is_draft and athlete_changes(w):
            out['keep_edited'].append(w)
        else:
            out['replace'].append(w)
    return out


def _fingerprint(coach, group, week_start, athletes, fields, workouts_by_athlete):
    """Identifies exactly what the coach previewed: who assigns, to whom, the
    plan's sessions with their dates, and every workout already in those dates.
    Publishing refuses if any of it changed."""
    def row(w):
        return [w.id, w.scheduled_date, w.name, w.workout_type, w.duration_minutes, w.target_intensity, w.notes,
                w.structure, w.status, w.completed_activity_id, w.is_draft, w.assigned_by_id, w.assigned_snapshot]
    state = {'coach': coach.id, 'plan_id': group.id, 'week_start': week_start, 'plan': fields,
             'athletes': [[a.id, [row(w) for w in workouts]] for a, workouts in zip(athletes, workouts_by_athlete)]}
    return hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()


def _visible(coach):
    # Another coach's unpublished drafts are theirs alone: not shown, not touched.
    return Q(is_draft=False) | Q(assigned_by=coach)


def _window(fields):
    days = [f['scheduled_date'] for f in fields]
    return min(days), max(days)


@api_view(['POST'])
def preview_plan_assignment(request):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can assign training plans.'}, status=403)
    parsed, error = _parse(request, coach)
    if error:
        return error
    group, week_start, athletes = parsed
    fields = plan_workout_fields(group, week_start)
    start, end = _window(fields)
    add = [{'date': f['scheduled_date'].isoformat(), 'name': f['name'], 'workout_type': f['workout_type'],
            'duration_minutes': f['duration_minutes']} for f in fields]
    preview, seen, labels = [], [], athlete_labels(coach)
    for athlete in athletes:
        workouts = list(athlete.workouts.filter(_visible(coach), scheduled_date__range=(start, end)).order_by('scheduled_date', 'id'))
        seen.append(workouts)
        groups = _classify(coach, workouts)
        preview.append({
            'athlete': {'id': athlete.id, 'name': athlete.name, 'label': labels.get(athlete.id, athlete.name)},
            'add': add,
            'replace': [_session(w) for w in groups['replace']],
            'keep_edited': [{**_session(w), 'changes': athlete_changes(w)} for w in groups['keep_edited']],
            'keep_completed': [_session(w) for w in groups['keep_completed']],
            'keep_other': [_session(w) for w in groups['keep_other']],
        })
    return Response({'plan': {'key': group.key, 'name': group.name}, 'start': start.isoformat(), 'end': end.isoformat(),
                     'preview_token': _fingerprint(coach, group, week_start, athletes, fields, seen), 'athletes': preview})


@api_view(['POST'])
def apply_plan_assignment(request):
    """Publishes the plan to every chosen athlete. The split is worked out again
    under lock, so only what is replaceable now is removed: an edited session is
    replaced only when its id is in replace_edited_ids."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts can assign training plans.'}, status=403)
    parsed, error = _parse(request, coach)
    if error:
        return error
    group, week_start, athletes = parsed
    approved = request.data.get('replace_edited_ids', [])
    if not _id_list(approved):
        return Response({'detail': 'replace_edited_ids must be a list of workout ids.'}, status=400)
    approved = set(approved)
    token = request.data.get('preview_token')
    if not isinstance(token, str) or not token:
        return Response({'detail': 'Preview the assignment before publishing it.'}, status=400)
    results, wahoo_queued, garmin_athletes = {}, [], set()
    labels = athlete_labels(coach)
    with transaction.atomic():
        # The plan as it is now, locked, so the sessions published are the ones checked below.
        group = WorkoutTemplateGroup.objects.select_for_update().filter(pk=group.pk).filter(
            Q(created_by__isnull=True) | Q(created_by=coach)).first()
        if group:
            # Its sessions too, so an edit can't land between this read and the writes below.
            list(WorkoutTemplateGroupItem.objects.select_for_update().filter(group=group))
        try:
            fields = plan_workout_fields(group, week_start) if group else []
        except OverflowError:
            fields = []
        if not fields:
            return Response({'detail': 'This plan changed after the preview. Preview again before publishing.'}, status=409)
        start, end = _window(fields)
        # Lock everything first: athletes in id order, each athlete row before its
        # workouts (the order every Garmin and Wahoo exchange locks in).
        locked = {}
        for athlete in sorted(athletes, key=lambda a: a.pk):
            Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
            if not CoachAthlete.objects.select_for_update().filter(coach=coach, athlete=athlete, status='active').exists():
                return Response({'detail': 'You do not coach one or more of these athletes.'}, status=404)
            locked[athlete.id] = list(Workout.objects.select_for_update()
                                      .filter(_visible(coach), athlete=athlete, scheduled_date__range=(start, end)).order_by('scheduled_date', 'id'))
        if _fingerprint(coach, group, week_start, athletes, fields, [locked[a.id] for a in athletes]) != token:
            return Response({'detail': 'These calendars changed after the preview. Preview again before publishing.'}, status=409)
        for athlete in athletes:
            groups = _classify(coach, locked[athlete.id])
            edited_replaced = [w for w in groups['keep_edited'] if w.id in approved]
            for w in groups['replace'] + edited_replaced:
                if garmin_service.queue_removal(athlete, w.garmin_workout_id, w.garmin_schedule_id):
                    garmin_athletes.add(athlete.pk)
                queued = wahoo_service.queue_removal(athlete, w.wahoo_plan_id, w.wahoo_workout_id)
                if queued:
                    wahoo_queued.append(queued)
                w.delete()
            for f in fields:
                workout = Workout(athlete=athlete, is_draft=False, assigned_by=coach, **f)
                workout.assigned_snapshot = _snapshot(workout)
                workout.save()
            results[athlete.id] = {'athlete': {'id': athlete.id, 'name': athlete.name, 'label': labels.get(athlete.id, athlete.name)},
                                   'added': len(fields),
                                   'replaced': len(groups['replace']) + len(edited_replaced),
                                   'kept_edited': len(groups['keep_edited']) - len(edited_replaced),
                                   'kept_completed': len(groups['keep_completed'])}
    # Device copies go after the commit; Garmin and Wahoo keep any failure
    # queued and retry it each time the athlete's dashboard checks the device.
    for athlete in Athlete.objects.filter(pk__in=garmin_athletes):
        garmin_service.flush_removals(athlete)
    # One time budget for the whole publish, so many athletes can't hold the response;
    # whatever is left is retried on each athlete's next status check.
    deadline = timezone.now() + timedelta(seconds=wahoo_service.DRAIN_BUDGET_SECONDS)
    for athlete in Athlete.objects.filter(pk__in={queued.athlete_id for queued in wahoo_queued}):
        if timezone.now() >= deadline:
            break
        wahoo_service.flush_removals(athlete, deadline=deadline)
    wahoo_failed = PendingWahooDeletion.objects.filter(pk__in=[queued.pk for queued in wahoo_queued]).count()
    return Response({'plan': {'key': group.key, 'name': group.name}, 'start': start.isoformat(), 'end': end.isoformat(),
                     'athletes': [results[a.id] for a in athletes],
                     # Copies Wahoo couldn't remove yet; they stay queued and are retried.
                     'wahoo_removals_failed': wahoo_failed}, status=201)
