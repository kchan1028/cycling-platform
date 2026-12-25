"""The rider's daily check-in: resting heart rate, HRV, sleep, soreness, weight, and
whether they are well, sick or injured. Health data, so every endpoint needs
the rider's health-data consent."""
from datetime import date, timedelta

from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete, DailyCheckIn
from training.services.challenges import athlete_today

CONSENT_REQUIRED = 'Turn on consent for training and heart-rate data in Profile before logging a check-in.'
# How far back a check-in can be added or listed.
HISTORY_DAYS = 365


def _ranged(field, bounds, **kwargs):
    low, high = bounds
    return field(min_value=low, max_value=high, allow_null=True, required=False, default=None, **kwargs)


class CheckInInput(serializers.Serializer):
    resting_hr = _ranged(serializers.IntegerField, DailyCheckIn.RESTING_HR_RANGE)
    hrv_ms = _ranged(serializers.IntegerField, DailyCheckIn.HRV_RANGE)
    sleep_hours = _ranged(serializers.DecimalField, DailyCheckIn.SLEEP_HOURS_RANGE, max_digits=3, decimal_places=1)
    soreness = _ranged(serializers.IntegerField, DailyCheckIn.SORENESS_RANGE)
    weight_kg = _ranged(serializers.DecimalField, DailyCheckIn.WEIGHT_KG_RANGE, max_digits=5, decimal_places=2)
    status = serializers.ChoiceField(choices=[c[0] for c in DailyCheckIn.STATUSES], required=False, default='well')
    note = serializers.CharField(max_length=500, allow_blank=True, required=False, default='')


def check_in_json(check_in):
    return {
        'date': check_in.date.isoformat(), 'resting_hr': check_in.resting_hr, 'hrv_ms': check_in.hrv_ms,
        'sleep_hours': float(check_in.sleep_hours) if check_in.sleep_hours is not None else None,
        'soreness': check_in.soreness,
        'weight_kg': float(check_in.weight_kg) if check_in.weight_kg is not None else None,
        'status': check_in.status, 'note': check_in.note,
        # The version a client sends back as expected_updated_at, so a stale form can't overwrite a newer save.
        'updated_at': check_in.updated_at.isoformat(),
    }


def _consented(request):
    athlete = current_athlete(request)
    return athlete if athlete and athlete.has_health_consent else None


@api_view(['GET'])
def check_ins(request):
    """The rider's check-ins over the last `days` days (default 28), newest first."""
    athlete = _consented(request)
    if not athlete:
        return Response({'detail': CONSENT_REQUIRED}, status=403)
    try:
        days = int(request.query_params.get('days', 28))
    except ValueError:
        days = 0
    if not 1 <= days <= HISTORY_DAYS:
        return Response({'detail': f'days must be between 1 and {HISTORY_DAYS}.'}, status=400)
    today = athlete_today(athlete)
    rows = athlete.check_ins.filter(date__gt=today - timedelta(days=days), date__lte=today)
    return Response({'today': today.isoformat(), 'weight_unit': athlete.weight_unit,
                     'check_ins': [check_in_json(row) for row in rows]})


@api_view(['PUT', 'DELETE'])
def check_in_detail(request, day):
    """Saves (replacing) the check-in for today or a day in the past year, or
    deletes the one for any day."""
    athlete = _consented(request)
    if not athlete:
        return Response({'detail': CONSENT_REQUIRED}, status=403)
    try:
        when = date.fromisoformat(day)
    except ValueError:
        return Response({'detail': 'Use a date like 2026-12-12.'}, status=400)
    if request.method == 'DELETE':
        # Any stored day can be deleted, however old. Under the same lock as a save,
        # so a save that checked the version first can't bring it back.
        with transaction.atomic():
            Athlete.objects.select_for_update().get(pk=athlete.pk).check_ins.filter(date=when).delete()
        return Response(status=204)

    today = athlete_today(athlete)
    if not today - timedelta(days=HISTORY_DAYS) < when <= today:
        return Response({'detail': 'Check in for today or a day in the past year.'}, status=400)
    if isinstance(request.data, dict) and request.data.get('for_today') is True and when != today:
        # Sent from Today's card: a save that crossed midnight must not land on yesterday.
        return Response({'detail': f"It's now {today.isoformat()}. The form is ready for today's check-in."}, status=409)

    serializer = CheckInInput(data=request.data)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        # Consent can be withdrawn while this request runs; withdrawal locks the
        # same row, so a check-in is never saved after its data was deleted.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not locked.has_health_consent:
            return Response({'detail': CONSENT_REQUIRED}, status=403)
        if isinstance(request.data, dict) and 'expected_updated_at' in request.data:
            # The day as the form saw it (null: not checked in yet). Saved since? Refuse, and send the newer one.
            current = locked.check_ins.filter(date=when).first()
            if (current.updated_at.isoformat() if current else None) != request.data['expected_updated_at']:
                return Response({'detail': 'This check-in was changed somewhere else. The form now shows the saved one.',
                                 'check_in': check_in_json(current) if current else None}, status=409)
        check_in, _ = DailyCheckIn.objects.update_or_create(athlete=locked, date=when, defaults=serializer.validated_data)
    return Response(check_in_json(check_in))
