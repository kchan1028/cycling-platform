"""The rider's bikes and parts: add and edit them, record a replacement, link a bike to Strava gear, and choose the
bike for a ride. Each change answers with every bike and its wear, so the page shows the counts as they are now."""
from math import isfinite

from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Activity, Athlete, Bike, BikePart
from training.services.bike_service import today_reminders
from training.services.challenges import athlete_today
from training.services.coaching.types import RIDE_SPORTS
from training.services.equipment import bike_json, strava_gear

MAX_BIKES = 20
MAX_PARTS = 40   # fitted and replaced, per bike


class BikeInput(serializers.Serializer):
    name = serializers.CharField(max_length=80)
    strava_gear_id = serializers.RegexField(r'\A[A-Za-z0-9]*\Z', max_length=32, required=False, allow_blank=True)
    is_default = serializers.BooleanField(required=False)
    retired = serializers.BooleanField(required=False)


class PartInput(serializers.Serializer):
    kind = serializers.ChoiceField(choices=[kind for kind, _ in BikePart.KINDS])
    name = serializers.CharField(max_length=80, required=False, allow_blank=True)
    installed_on = serializers.DateField()
    limit_km = serializers.FloatField(min_value=1, max_value=200_000, required=False, allow_null=True)
    limit_hours = serializers.FloatField(min_value=1, max_value=20_000, required=False, allow_null=True)

    def validate(self, data):
        for field in ('limit_km', 'limit_hours'):
            if data.get(field) is not None and not isfinite(data[field]):
                raise serializers.ValidationError({field: 'Enter a number.'})
        return data


class ReplaceInput(serializers.Serializer):
    on = serializers.DateField(required=False)   # today when not given


class RideBikeInput(serializers.Serializer):
    bike = serializers.IntegerField(allow_null=True)   # required: null is the explicit "by gear, else default"


def _bikes(athlete):
    today = athlete_today(athlete)
    rows = athlete.bikes.order_by('retired', '-is_default', 'name', 'id')
    return Response({'bikes': [bike_json(bike, today) for bike in rows]})


def _save_bike(athlete, bike, data):
    """Saves the bike's fields; making it the default takes the default from any other bike. A retired bike
    can't be the default (retiring the default leaves rides without gear to no bike until another is chosen)."""
    data = dict(data)
    retired = data.get('retired', bike.retired)
    if retired and data.get('is_default'):
        raise ValidationError('A retired bike can’t be the default. Bring it back first.')
    if retired:
        data['is_default'] = False
    if data.get('is_default'):
        athlete.bikes.exclude(pk=bike.pk).filter(is_default=True).update(is_default=False)
    for field, value in data.items():
        setattr(bike, field, value)
    try:
        with transaction.atomic():
            bike.save()
    except IntegrityError:
        raise ValidationError('Another of your bikes is already linked to that Strava gear.') from None


@api_view(['GET', 'POST'])
def bikes(request):
    athlete = current_athlete(request)
    if request.method == 'GET':
        return _bikes(athlete)
    form = BikeInput(data=request.data)
    form.is_valid(raise_exception=True)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)   # bike changes one at a time per rider
        if athlete.bikes.count() >= MAX_BIKES:
            raise ValidationError(f'You can keep up to {MAX_BIKES} bikes. Remove one first.')
        data = dict(form.validated_data)
        data.setdefault('is_default', not athlete.bikes.filter(is_default=True).exists())   # the first bike is the default
        _save_bike(athlete, Bike(athlete=athlete), data)
    return _bikes(athlete)


@api_view(['PATCH', 'DELETE'])
def bike_detail(request, bike_id):
    athlete = current_athlete(request)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        bike = get_object_or_404(athlete.bikes, pk=bike_id)
        if request.method == 'DELETE':
            bike.delete()   # its rides keep their data; ones chosen for it count by gear or the default bike again
        else:
            form = BikeInput(data=request.data, partial=True)
            form.is_valid(raise_exception=True)
            _save_bike(athlete, bike, form.validated_data)
    return _bikes(athlete)


@api_view(['POST'])
def parts(request, bike_id):
    athlete = current_athlete(request)
    form = PartInput(data=request.data)
    form.is_valid(raise_exception=True)
    if form.validated_data['installed_on'] > athlete_today(athlete):
        raise ValidationError('The fitting date can’t be in the future.')
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        bike = get_object_or_404(athlete.bikes, pk=bike_id)
        if bike.parts.count() >= MAX_PARTS:
            raise ValidationError(f'A bike can keep up to {MAX_PARTS} parts. Remove an old one first.')
        bike.parts.create(**form.validated_data)
    return _bikes(athlete)


@api_view(['PATCH', 'DELETE'])
def part_detail(request, bike_id, part_id):
    athlete = current_athlete(request)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        part = get_object_or_404(BikePart, pk=part_id, bike_id=bike_id, bike__athlete=athlete)
        if request.method == 'DELETE':
            part.delete()
            return _bikes(athlete)
        form = PartInput(data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        installed = data.get('installed_on', part.installed_on)
        if installed > athlete_today(athlete) or (part.removed_on and installed > part.removed_on):
            raise ValidationError('The fitting date must be on or before today, and before the part was replaced.')
        for field, value in data.items():
            setattr(part, field, value)
        part.save()
    return _bikes(athlete)


@api_view(['POST'])
def replace_part(request, bike_id, part_id):
    """{on}: the part was replaced that day (today when not given). Its count stops there, and a new part of
    the same kind, name and limits starts counting from that day."""
    athlete = current_athlete(request)
    today = athlete_today(athlete)
    form = ReplaceInput(data=request.data)
    form.is_valid(raise_exception=True)
    on = form.validated_data.get('on', today)
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)
        part = get_object_or_404(BikePart, pk=part_id, bike_id=bike_id, bike__athlete=athlete)
        if part.removed_on:
            raise ValidationError('That part was already replaced.')
        if not part.installed_on <= on <= today:
            raise ValidationError('The replacement date must be between the fitting date and today.')
        if part.bike.parts.count() >= MAX_PARTS:
            raise ValidationError(f'A bike can keep up to {MAX_PARTS} parts. Remove an old one first.')
        part.removed_on = on
        part.save(update_fields=['removed_on'])
        part.bike.parts.create(kind=part.kind, name=part.name, installed_on=on,
                               limit_km=part.limit_km, limit_hours=part.limit_hours)
    return _bikes(athlete)


@api_view(['GET'])
def service_reminders(request):
    return Response({'reminders': today_reminders(current_athlete(request))})


@api_view(['GET'])
def gear(request):
    """The Strava gear on the rider's rides, with how many rides each has and the bike it's linked to."""
    return Response({'gear': strava_gear(current_athlete(request))})


@api_view(['PUT'])
def ride_bike(request, activity_id):
    """{bike}: the bike this ride was on (null: by its Strava gear, else the default bike)."""
    form = RideBikeInput(data=request.data)
    form.is_valid(raise_exception=True)
    chosen = form.validated_data['bike']
    with transaction.atomic():
        # Locked like every bike change, so the bike can't be removed between choosing and saving it.
        athlete = Athlete.objects.select_for_update().get(pk=current_athlete(request).pk)
        ride = get_object_or_404(Activity, pk=activity_id, athlete=athlete)
        if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
            raise ValidationError('Only a cycling activity has a bike.')
        if ride.duplicate_of_id:
            raise ValidationError('This ride counts as another record of it. Choose the bike on that ride.')
        bike = get_object_or_404(athlete.bikes, pk=chosen) if chosen is not None else None
        Activity.objects.filter(pk=ride.pk).update(bike=bike)
    return Response({'bike': bike.id if bike else None})
