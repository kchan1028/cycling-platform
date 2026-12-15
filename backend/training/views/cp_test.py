"""Critical power tests: schedule one, see each test's fit, and accept it as the rider's CP and W′ (sent to the
coach for approval while the rider has one). The fit is worked out again on every request, never taken from it."""
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete
from training.services import cp_test
from training.services.challenges import athlete_today
from training.views.coach import _coach_or_none, _coached_athlete_or_none, _link_still_active

RECENT_TESTS = 5


class ScheduleInput(serializers.Serializer):
    date = serializers.DateField()


class AcceptInput(serializers.Serializer):
    workout_id = serializers.IntegerField()
    revision = serializers.CharField(max_length=32)


class DecisionInput(serializers.Serializer):
    approve = serializers.BooleanField()
    proposal_id = serializers.CharField(max_length=64)


def _state(athlete, coach=None):
    proposal = cp_test.pending_proposal(athlete, coach)
    return {'tests': [cp_test.result(workout) for workout in cp_test.tests(athlete)[:RECENT_TESTS]],
            'current': cp_test.current_model(athlete, athlete_today(athlete)), 'proposal': proposal,
            'minutes': cp_test.MINUTES}


def _schedule(request, athlete, assigned_by=None):
    form = ScheduleInput(data=request.data)
    form.is_valid(raise_exception=True)
    day = form.validated_data['date']
    if day < athlete_today(athlete):
        raise ValidationError('Choose today or a later date.')
    cp_test.schedule(athlete, day, assigned_by)


@api_view(['GET', 'POST'])
def my_cp_test(request):
    """GET: the rider's recent tests with their fits, the CP and W′ in use, and any waiting for the coach.
    POST {date}: schedules a test."""
    athlete = current_athlete(request)
    if request.method == 'POST':
        _schedule(request, athlete)
        return Response(_state(athlete), status=201)
    return Response(_state(athlete))


@api_view(['POST'])
def accept_cp_test(request):
    """{workout_id, revision}: takes that test's fit as the rider's CP and W′, or sends it to their coach.
    `revision` must match the fit as it is now, so a changed ride isn't accepted unseen."""
    form = AcceptInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=current_athlete(request).pk)
        workout = get_object_or_404(cp_test.tests(athlete), pk=form.validated_data['workout_id'])
        fitted = cp_test.result(workout)
        if fitted['status'] != 'fitted' or fitted['revision'] != form.validated_data['revision']:
            return Response({'detail': 'This test’s result changed. Reload the page to see it.'}, status=409)
        links = list(athlete.coaches.filter(status='active').values_list('pk', flat=True))
        if links:
            athlete.power_model_proposal = cp_test.proposal_from(fitted, links)
            athlete.save(update_fields=['power_model_proposal'])
        else:
            athlete.tested_power_model = cp_test.model_from(fitted)
            athlete.power_model_proposal = None
            athlete.save(update_fields=['tested_power_model', 'power_model_proposal'])
    return Response(_state(athlete))


@api_view(['GET', 'POST'])
def coached_cp_test(request, athlete_id):
    """The athlete's tests for their coach; POST {date} schedules one in the athlete's calendar."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    athlete = _coached_athlete_or_none(coach, athlete_id)
    if not athlete:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    if request.method == 'POST':
        _schedule(request, athlete, assigned_by=coach)
        return Response(_state(athlete, coach), status=201)
    return Response(_state(athlete, coach))


@api_view(['POST'])
def decide_cp_proposal(request, athlete_id):
    """{approve, proposal_id}: the coach approves the test (it becomes the athlete's CP and W′) or declines it."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    form = DecisionInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        athlete = get_object_or_404(Athlete.objects.select_for_update(), pk=athlete_id)
        if not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        proposal = cp_test.pending_proposal(athlete, coach)
        if not proposal:
            return Response({'detail': 'There is no test result waiting for your approval.'}, status=404)
        if proposal['id'] != form.validated_data['proposal_id']:
            return Response({'detail': 'The athlete sent a different result since; reload to see it.'}, status=409)
        # The test is fitted again: a ride corrected, unmatched or replaced since it was sent isn't approved unseen.
        workout = cp_test.tests(athlete).filter(pk=proposal['workout_id']).first()
        now = cp_test.result(workout) if workout else {'status': 'gone'}
        if form.validated_data['approve'] and (now['status'] != 'fitted' or now.get('revision') != proposal.get('revision')):
            athlete.power_model_proposal = None
            athlete.save(update_fields=['power_model_proposal'])
            return Response({'detail': 'The test ride changed since the athlete sent it, so it was withdrawn.'}, status=409)
        fields = ['power_model_proposal']
        if form.validated_data['approve']:
            athlete.tested_power_model = {key: proposal[key] for key in ('cp_watts', 'w_prime_joules', 'ride_id',
                                                                          'workout_id', 'tested_on')}
            fields.append('tested_power_model')
        athlete.power_model_proposal = None
        athlete.save(update_fields=fields)
    return Response(_state(athlete, coach))
