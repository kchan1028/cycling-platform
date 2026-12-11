"""FIT *Activity* import: a ride recorded on a bike computer or trainer app,
uploaded as a .FIT file, becomes one Activity (source 'fit'). Only the session
summary is kept, the same fields a Strava import stores; no GPS track or
second-by-second records are read or saved.

Decoded with Garmin's FIT SDK (`garmin-fit-sdk`), the same package that writes
our FIT Workout files.
"""
from datetime import timedelta
from pathlib import Path

from django.db import transaction
from garmin_fit_sdk import Decoder, Stream

from ..models import Activity, Athlete
from .strava import calculate_training_load

# The same ride already imported (e.g. via Strava): a start within two minutes
# and a moving time within 10% (at least 2 minutes) of each other.
DUPLICATE_WINDOW = timedelta(minutes=2)
DURATION_TOLERANCE = 0.10
MIN_DURATION_TOLERANCE_S = 120
SPORT_TYPES = {'cycling': 'Ride', 'running': 'Run', 'walking': 'Walk', 'swimming': 'Swim', 'training': 'Workout'}


class FitImportError(ValueError):
    """A message safe to show the rider."""


def _summary(data):
    try:
        messages, errors = Decoder(Stream.from_byte_array(bytearray(data))).read()
    except Exception:
        raise FitImportError('That file couldn’t be read as a FIT file.')
    if errors and not messages.get('session_mesgs'):
        raise FitImportError('That file couldn’t be read as a FIT file.')
    file_type = (messages.get('file_id_mesgs') or [{}])[0].get('type')
    if file_type != 'activity':
        raise FitImportError('That’s a FIT workout or settings file, not a recorded ride. '
                             'Upload the .FIT file of a ride you’ve finished.')
    sessions = messages.get('session_mesgs') or []
    if not sessions or not sessions[0].get('start_time'):
        raise FitImportError('That ride file has no session summary to import.')
    return sessions


def _number(value):
    return float(value) if isinstance(value, (int, float)) else None


def _same_ride(activity, started_at, duration):
    tolerance = max(MIN_DURATION_TOLERANCE_S, duration * DURATION_TOLERANCE)
    return (abs((activity.started_at - started_at).total_seconds()) <= DUPLICATE_WINDOW.total_seconds()
            and abs(activity.duration_seconds - duration) <= tolerance)


def import_activity(athlete, data, filename):
    """Returns (activity, created). The same ride already on file (see
    _same_ride) is returned instead of being imported twice."""
    sessions = _summary(data)
    # A multisport file has one session per leg. Only the cycling leg is
    # imported (or the first leg if none is cycling), so its power, time and
    # distance always describe the same effort.
    first = next((s for s in sessions if s.get('sport') == 'cycling'), sessions[0])
    started_at = first['start_time']
    duration = round(_number(first.get('total_timer_time')) or 0)
    distance_m = _number(first.get('total_distance')) or 0
    if duration <= 0:
        raise FitImportError('That ride file has no recorded time.')

    # The athlete row lock serializes concurrent uploads, so the same file sent
    # twice at once can't pass the duplicate check in both requests.
    with transaction.atomic():
        Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        nearby = athlete.activities.filter(started_at__range=(started_at - DUPLICATE_WINDOW,
                                                              started_at + DUPLICATE_WINDOW))
        existing = next((a for a in nearby if _same_ride(a, started_at, duration)), None)
        if existing:
            return existing, False
        return _create(athlete, first, started_at, duration, distance_m, filename), True


def _create(athlete, first, started_at, duration, distance_m, filename):
    avg_power, norm_power = _number(first.get('avg_power')), _number(first.get('normalized_power'))
    sport = SPORT_TYPES.get(str(first.get('sport')), str(first.get('sport') or 'Ride').replace('_', ' ').title())
    if sport == 'Ride' and first.get('sub_sport') == 'virtual_activity':
        sport = 'VirtualRide'
    name = Path(filename).stem.replace('_', ' ').strip()[:255] or 'Uploaded ride'

    return Activity.objects.create(
        athlete=athlete,
        name=name,
        started_at=started_at,
        duration_seconds=duration,
        distance_km=round(distance_m / 1000, 2),
        avg_power=avg_power,
        normalized_power=norm_power,
        avg_hr=_number(first.get('avg_heart_rate')),
        max_hr=_number(first.get('max_heart_rate')),
        avg_cadence=_number(first.get('avg_cadence')),
        elevation_m=_number(first.get('total_ascent')),
        training_load=calculate_training_load(duration, avg_power, norm_power, ftp=athlete.ftp),
        source='fit',
        sport_type=sport,
    )
