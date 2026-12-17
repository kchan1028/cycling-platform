"""The rider's measurable goal and progress toward it. The rider and each active coach can read, set and remove
it; nobody else sees it. A save or removal carries the revision it was made from, so one from an older copy
(the rider and coach editing at once) is refused instead of overwriting the other's change. A goal that is removed, or
replaced by one with another measure, target or date, is kept in the rider's past goals (goal/history/)."""
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, CoachExplanation, PastGoal, PerformanceGoal
from training.services import goals, setup_steps
from training.services.coach_explanations import explanation
from training.services.goal_suggestion import suggest
from training.services.challenges import athlete_today
from training.views.coach import _coach_or_none, _coached_athlete_or_none, _link_still_active


class GoalInput(serializers.Serializer):
    metric = serializers.ChoiceField(choices=[key for key, _ in PerformanceGoal.METRICS])
    target = serializers.FloatField()
    target_date = serializers.DateField()
    # The goal's revision when the form loaded; null when there was no goal.
    revision = serializers.CharField(max_length=32, allow_null=True)


def _state(athlete, viewer):
    goal = PerformanceGoal.objects.filter(athlete=athlete).select_related('athlete').first()
    if not goal:
        return {'goal': None, 'today': athlete_today(athlete).isoformat()}
    # The coach's note on why this goal was chosen, with who wrote it and when.
    return {**goals.progress(goal, viewer, timezone.now()), 'note': explanation(athlete, 'goal', viewer)}


def _conflict(athlete, viewer):
    return Response({'detail': 'The goal was changed in another window or by your athlete or coach. It now shows the latest version; change it again if you still need to.',
                     'state': _state(athlete, viewer)}, status=409)


def _change(request, athlete_id, viewer, coach):
    """PUT saves the goal, DELETE removes it, under the athlete row lock (and, for a coach, the link's)."""
    form = None
    if request.method == 'PUT':
        form = GoalInput(data=request.data)
        form.is_valid(raise_exception=True)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete_id)
        if coach and not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        goal = PerformanceGoal.objects.filter(athlete=athlete).first()
        expected = form.validated_data['revision'] if form else request.query_params.get('revision')
        if (goals.revision(goal) if goal else None) != (expected or None):
            return _conflict(athlete, viewer)
        if not form:
            if goal:
                goals.close(goal, viewer, 'removed', timezone.now())
                goal.delete()
                # The coach's note on the goal goes with it.
                CoachExplanation.objects.filter(athlete=athlete, topic='goal').delete()
            return Response(_state(athlete, viewer))
        values = form.validated_data
        error = goals.validate(values['metric'], values['target'], values['target_date'], athlete_today(athlete))
        if error:
            return Response({'detail': error}, status=400)
        changed = goal is not None and (goal.metric, goal.target, goal.target_date) != (values['metric'], values['target'], values['target_date'])
        if changed:
            goals.close(goal, viewer, 'replaced', timezone.now())
        if not goal or changed:
            # A changed goal is a new goal: the coach's note explained the old one.
            CoachExplanation.objects.filter(athlete=athlete, topic='goal').delete()
        goal = goal or PerformanceGoal(athlete=athlete)
        goal.metric, goal.target, goal.target_date, goal.set_by = values['metric'], values['target'], values['target_date'], viewer
        goal.save()
        # Saved with the goal, so its Guides step stays ticked even if the goal is removed before the rider looks.
        setup_steps.mark_done(athlete, ['goal'])
    return Response(_state(athlete, viewer))


@api_view(['GET', 'PUT', 'DELETE'])
def my_goal(request):
    """GET: the rider's goal with their values over time and whether they're on track ({goal: null} without one).
    PUT {metric, target, target_date, revision}: sets it. DELETE ?revision=: removes it."""
    athlete = current_athlete(request)
    if request.method == 'GET':
        return Response(_state(athlete, athlete))
    return _change(request, athlete.pk, athlete, None)


@api_view(['GET', 'PUT', 'DELETE'])
def coached_goal(request, athlete_id):
    """The same for an athlete's active coach."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    if request.method == 'GET':
        return Response(_state(athlete, coach))
    return _change(request, athlete.pk, coach, coach)


@api_view(['GET'])
def my_goal_suggestion(request):
    """A goal suggested for the rider's power profile limiter ({suggestion, reason}); nothing is saved."""
    return Response(suggest(current_athlete(request), timezone.now()))


@api_view(['GET'])
def coached_goal_suggestion(request, athlete_id):
    """The same for an athlete's active coach (training data consent is checked in suggest)."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    return Response(suggest(athlete, timezone.now()))


@api_view(['GET'])
def my_past_goals(request):
    """The rider's past goals, newest closed first ({goals: [...]})."""
    athlete = current_athlete(request)
    return Response({'goals': goals.past_goal_rows(athlete, athlete), 'reason': None})


@api_view(['DELETE'])
def delete_past_goal(request, past_goal_id):
    """Deletes one of the rider's past goals for good (204; 404 if it isn't theirs)."""
    deleted, _ = PastGoal.objects.filter(athlete=current_athlete(request), pk=past_goal_id).delete()
    return Response(status=204 if deleted else 404)


@api_view(['GET'])
def coached_past_goals(request, athlete_id):
    """The same list for an athlete's active coach, only with the athlete's training data consent
    ({goals: null, reason: 'no_consent'} without it)."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    if not athlete.has_health_consent:
        return Response({'goals': None, 'reason': 'no_consent'})
    return Response({'goals': goals.past_goal_rows(athlete, coach), 'reason': None})
