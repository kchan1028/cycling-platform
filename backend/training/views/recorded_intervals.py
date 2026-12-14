"""Owner-only saved intervals on a cycling activity."""
from hashlib import sha256

from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from training.models import Activity, Athlete, RecordedInterval
from training.services.coaching.types import RIDE_SPORTS
from training.services.fit_import import FitImportError
from training.services.interval_analysis import IntervalAnalysisError
from training.services.recorded_intervals import summarize_interval
from training.services.ride_timeline import MAX_ELAPSED
from training.services.sensor_corrections import correction_revision, recording_key
from training.services.strava import StravaStreamError
from training.views import checked_fit_file


class RecordedIntervalInput(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    start_seconds = serializers.IntegerField(min_value=0, max_value=MAX_ELAPSED)
    end_seconds = serializers.IntegerField(min_value=1, max_value=MAX_ELAPSED)

    def validate(self, attrs):
        start, end = attrs.get('start_seconds'), attrs.get('end_seconds')
        if (start is None) != (end is None):
            raise ValidationError('Provide both interval boundaries.')
        if start is not None and start >= end:
            raise ValidationError('The interval end must come after its start.')
        return attrs


class RecordedIntervalSerializer(serializers.ModelSerializer):
    needs_refresh = serializers.SerializerMethodField()

    def get_needs_refresh(self, interval):
        key = recording_key(interval.activity) if interval.source == 'strava' else f'fit:{interval.fit_sha256}'
        return interval.sensor_revision != correction_revision(interval.activity, key)

    class Meta:
        model = RecordedInterval
        fields = ['id', 'name', 'start_seconds', 'end_seconds', 'source', 'metrics', 'needs_refresh']


def own_ride(request, activity_id):
    ride = get_object_or_404(
        Activity.objects.select_related('athlete'),
        pk=activity_id, athlete__user=request.user, sport_type__in=RIDE_SPORTS | {'EBikeRide'},
    )
    if not ride.athlete.has_health_consent:
        raise PermissionDenied('Turn on training data consent in My profile to manage ride intervals.')
    return ride


def lock_ride(ride, source=None):
    # Match consent withdrawal and Strava disconnect's lock order. Reject results
    # fetched before either operation rather than writing the removed data back.
    athlete = get_object_or_404(Athlete.objects.select_for_update(), pk=ride.athlete_id)
    if athlete.health_data_consent_at != ride.athlete.health_data_consent_at:
        raise PermissionDenied('Training data consent changed. Reopen the ride and try again.')
    locked = get_object_or_404(Activity.objects.select_for_update(), pk=ride.pk)
    if source == 'strava' and locked.strava_id != ride.strava_id:
        raise ValidationError('The Strava recording changed. Reopen the ride and try again.')
    return locked


def analyze(request, ride, fields, source, original_hash=''):
    if request.data.get('source') != source:
        raise ValidationError('Load the original recording to change the interval boundaries.')
    digest = ''
    if source == 'fit':
        data = checked_fit_file(request).read()
        digest = sha256(data).hexdigest()
        if original_hash and original_hash != digest:
            raise ValidationError('Use the same FIT recording that was used to save this interval.')
    elif source == 'strava' and ride.strava_id:
        data = None
    else:
        raise ValidationError('Choose a Strava recording for this ride or load its original FIT file.')
    metrics = summarize_interval(ride, fields['start_seconds'], fields['end_seconds'], data)
    key = recording_key(ride) if source == 'strava' else f'fit:{digest}'
    return {'source': source, 'fit_sha256': digest, 'metrics': metrics,
            'sensor_revision': correction_revision(ride, key)}


def check_revision(locked, analysis):
    key = recording_key(locked) if analysis['source'] == 'strava' else f"fit:{analysis['fit_sha256']}"
    if correction_revision(locked, key) != analysis['sensor_revision']:
        raise ValidationError('Sensor exclusions changed. Try again with the updated timeline.')


@api_view(['GET', 'POST'])
def collection(request, activity_id):
    ride = own_ride(request, activity_id)
    if request.method == 'GET':
        return Response(RecordedIntervalSerializer(ride.recorded_intervals.all(), many=True).data)
    serializer = RecordedIntervalInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    source = request.data.get('source')
    fields = serializer.validated_data
    try:
        analysis = analyze(request, ride, fields, source)
    except (FitImportError, IntervalAnalysisError) as exc:
        return Response({'detail': str(exc)}, status=422)
    except StravaStreamError as exc:
        return Response({'detail': str(exc)}, status=exc.status_code)
    with transaction.atomic():
        locked = lock_ride(ride, source)
        check_revision(locked, analysis)
        interval = locked.recorded_intervals.create(**fields, **analysis)
    return Response(RecordedIntervalSerializer(interval).data, status=201)


@api_view(['PATCH', 'DELETE'])
def detail(request, activity_id, interval_id):
    ride = own_ride(request, activity_id)
    original = get_object_or_404(ride.recorded_intervals, pk=interval_id)
    fields = {}
    if request.method == 'PATCH':
        serializer = RecordedIntervalInput(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        fields = dict(serializer.validated_data)
        if 'start_seconds' in fields:
            try:
                fields.update(analyze(request, ride, fields, original.source, original.fit_sha256))
            except (FitImportError, IntervalAnalysisError) as exc:
                return Response({'detail': str(exc)}, status=422)
            except StravaStreamError as exc:
                return Response({'detail': str(exc)}, status=exc.status_code)
    with transaction.atomic():
        locked = lock_ride(ride, fields.get('source'))
        interval = get_object_or_404(locked.recorded_intervals, pk=interval_id)
        if request.method == 'DELETE':
            interval.delete()
            return Response(status=204)
        if 'sensor_revision' in fields:
            check_revision(locked, fields)
        for field, value in fields.items():
            setattr(interval, field, value)
        interval.save(update_fields=fields)
    return Response(RecordedIntervalSerializer(interval).data)
