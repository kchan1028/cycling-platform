"""The rider's out-and-back drag tests: what they entered for a ride, its result, and all their tests."""
from math import isfinite

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import DragTest
from training.services.drag_results import drag_result, drag_tests, names_of_missing_pairs, saved_runs
from training.views.recorded_intervals import lock_ride, own_ride

MAX_NAME = 40


class SetupInput(serializers.Serializer):
    start_seconds = serializers.IntegerField(min_value=0)
    end_seconds = serializers.IntegerField(min_value=0)
    name = serializers.CharField(max_length=MAX_NAME, allow_blank=True)


class DragTestInput(serializers.Serializer):
    # The same limits as a race course's pacing inputs.
    bike_kg = serializers.FloatField(min_value=4, max_value=30)
    crr = serializers.FloatField(min_value=0.002, max_value=0.015)
    setups = SetupInput(many=True)

    def validate(self, attrs):
        if not all(isfinite(attrs[key]) for key in ('bike_kg', 'crr')):   # NaN passes the limits above
            raise ValidationError('Send bike_kg and crr as numbers.')
        starts = [setup['start_seconds'] for setup in attrs['setups']]
        if len(starts) != len(set(starts)):
            raise ValidationError('Name each pair once.')
        return attrs


@api_view(['GET', 'PUT', 'DELETE'])
def ride_drag_test(request, activity_id):
    """GET the ride's out-and-back pairs and result. PUT the position on each pair (blank for none), bike weight and
    tyres. DELETE what was entered."""
    ride = own_ride(request, activity_id)
    if request.method == 'GET':
        return Response(drag_result(ride, DragTest.objects.filter(activity=ride).first()))
    if request.method == 'DELETE':
        with transaction.atomic():
            locked = lock_ride(ride)
            DragTest.objects.filter(activity=locked).delete()
        return Response(drag_result(locked, None))
    entry = DragTestInput(data=request.data)
    entry.is_valid(raise_exception=True)
    fields = entry.validated_data
    with transaction.atomic():
        locked = lock_ride(ride)
        found = saved_runs(locked)
        runs = {(run['start_seconds'], run['end_seconds']) for run in found}
        if not runs:
            raise ValidationError('No out-and-back passes were found on this ride.')
        # Both times must match: a new analysis can keep a pair's start and move its end, which makes it another pair.
        if any((setup['start_seconds'], setup['end_seconds']) not in runs for setup in fields['setups']):
            raise ValidationError('The ride was analysed again and its passes changed. Reload the page and try again.')
        setups = [dict(setup) for setup in fields['setups'] if setup['name']]
        # The rider can't see the pairs this analysis left out, so their names stay for when they are found again.
        before = DragTest.objects.filter(activity=locked).first()
        setups += names_of_missing_pairs(before.setups if before else [], found)
        test, _ = DragTest.objects.update_or_create(
            activity=locked, defaults={'bike_kg': fields['bike_kg'], 'crr': fields['crr'], 'setups': setups})
    return Response(drag_result(locked, test))


@api_view(['GET'])
def drag_tests_view(request):
    """Every test the rider named a position on (Lab's Aerodynamics card)."""
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': 'Turn on training data consent in My profile first.'}, status=403)
    return Response(drag_tests(athlete))
