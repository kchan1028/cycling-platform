"""The rider controls which sensor samples are included in their ride analysis."""
from uuid import uuid4

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response

from training.services.sensor_corrections import (
    MAX_EDITS, MAX_ELAPSED, SENSORS, correction_status, invalidate_efforts, recording_key, verified_recording_duration,
)
from training.views.recorded_intervals import lock_ride, own_ride


class ExclusionInput(serializers.Serializer):
    recording_key = serializers.RegexField(r'\A(?:strava:[0-9]+|fit:[0-9a-f]{64})\Z', max_length=68)
    recording_token = serializers.CharField(max_length=400)
    sensor = serializers.ChoiceField(SENSORS)
    start = serializers.IntegerField(min_value=0, max_value=MAX_ELAPSED - 1)
    end = serializers.IntegerField(min_value=1, max_value=MAX_ELAPSED, allow_null=True)

    def validate(self, attrs):
        start, end = attrs['start'], attrs['end']
        if (end is None and start != 0) or (end is not None and end <= start):
            raise ValidationError('Choose the whole sensor recording or an end after the start.')
        return attrs


def _save(ride, key, state, exclusions, sensor):
    ride.sensor_corrections[key] = {**state, 'revision': state.get('revision', 0) + 1, 'exclusions': exclusions}
    invalidate_efforts(ride, key, sensor)
    fields = ['sensor_corrections', 'best_efforts']
    if sensor == 'power':
        # Climb power was read before this change: drop it now and scan the ride again on the next backfill.
        ride.climb_efforts.update(avg_power=None, watts_per_kg=None)
        ride.climbs_checked = False
        fields.append('climbs_checked')
    ride.save(update_fields=fields)
    return Response(correction_status(ride))


@api_view(['GET', 'POST'])
def collection(request, activity_id):
    ride = own_ride(request, activity_id)
    if request.method == 'GET':
        return Response(correction_status(ride))
    form = ExclusionInput(data=request.data)
    form.is_valid(raise_exception=True)
    fields = dict(form.validated_data)
    key = fields.pop('recording_key')
    elapsed = verified_recording_duration(ride, key, fields.pop('recording_token'))
    if elapsed is None:
        raise ValidationError('Load the original timeline before excluding readings.')
    if fields['end'] is not None and fields['end'] > elapsed:
        raise ValidationError('Choose an end within the recording.')
    with transaction.atomic():
        locked = lock_ride(ride, 'strava' if key.startswith('strava:') else 'fit')
        if key.startswith('strava:') and key != recording_key(locked):
            raise ValidationError('The Strava recording changed. Reload the timeline.')
        if key.startswith('fit:') and locked.source_file_sha256 and key != f'fit:{locked.source_file_sha256}':
            raise ValidationError('Use the original FIT recording for this ride.')
        states = locked.sensor_corrections
        state = states.get(key, {})
        exclusions = state.get('exclusions', [])
        if any(all(value == edit.get(field) for field, value in fields.items()) for edit in exclusions):
            return Response(correction_status(locked))
        if sum(len(state['exclusions']) for state in states.values()) >= MAX_EDITS or (
            key not in states and len(states) >= MAX_EDITS
        ):
            raise ValidationError('Restore a previously excluded range before adding another.')
        return _save(locked, key, state, [*exclusions, {'id': uuid4().hex, **fields}], fields['sensor'])


@api_view(['DELETE'])
def detail(request, activity_id, exclusion_id):
    ride = own_ride(request, activity_id)
    with transaction.atomic():
        locked = lock_ride(ride)
        for key, state in locked.sensor_corrections.items():
            for edit in state['exclusions']:
                if edit['id'] == exclusion_id:
                    exclusions = [entry for entry in state['exclusions'] if entry['id'] != exclusion_id]
                    return _save(locked, key, state, exclusions, edit['sensor'])
    raise NotFound('This sensor exclusion was not found.')
