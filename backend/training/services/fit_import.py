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
MIN_OVERLAP = 0.8   # share of the shorter recording the two must overlap
SPORT_TYPES = {'cycling': 'Ride', 'running': 'Run', 'walking': 'Walk', 'swimming': 'Swim', 'training': 'Workout'}


class FitImportError(ValueError):
    """A message safe to show the rider."""


class ConsentRequired(FitImportError):
    """Health-data consent was withdrawn before the ride could be saved."""


FILE_ID_MESG = 0
SESSION_MESG = 18


def _decode(data):
    """Decodes only what the import needs. The SDK stores every message it
    reads; record messages (one per second of riding) are dropped as they
    arrive, so a large file can't fill memory. Relies on Decoder._messages,
    which is why garmin-fit-sdk is pinned to one major version."""
    decoder = Decoder(Stream.from_byte_array(bytearray(data)))
    kept = {'file_id_mesgs': [], 'session_mesgs': []}

    def keep_summary_only(mesg_num, message):
        if mesg_num == FILE_ID_MESG:
            kept['file_id_mesgs'].append(message)
        elif mesg_num == SESSION_MESG:
            kept['session_mesgs'].append(message)
        for stored in decoder._messages.values():
            stored.clear()

    _, errors = decoder.read(merge_heart_rates=False, mesg_listener=keep_summary_only)
    return kept, errors


def _summary(data):
    try:
        messages, errors = _decode(data)
    except Exception:
        raise FitImportError('That file couldn’t be read as a FIT file.')
    if errors:
        # A truncated or corrupted file can still yield a partial summary; never import from it.
        raise FitImportError('That FIT file is damaged or incomplete, so it wasn’t imported. '
                             'Export the ride again from your device or app and retry.')
    file_type = (messages.get('file_id_mesgs') or [{}])[0].get('type')
    if file_type != 'activity':
        raise FitImportError('That’s a FIT workout or settings file, not a recorded ride. '
                             'Upload the .FIT file of a ride you’ve finished.')
    sessions = messages.get('session_mesgs') or []
    if not sessions:
        raise FitImportError('That ride file has no session summary to import.')
    return sessions


def _number(value):
    return float(value) if isinstance(value, (int, float)) else None


def _sport_type(session):
    sport = SPORT_TYPES.get(str(session.get('sport')), str(session.get('sport') or 'Ride').replace('_', ' ').title())
    if sport == 'Ride' and session.get('sub_sport') == 'virtual_activity':
        sport = 'VirtualRide'
    return sport


def _sport_family(sport_type):
    # Strava and FIT name bike rides several ways (Ride, VirtualRide, GravelRide,
    # EBikeRide...); they are one family. Anything else must match exactly.
    return 'ride' if 'ride' in (sport_type or '').lower() else (sport_type or '').lower()


def _same_ride(activity, started_at, duration, sport_type):
    if activity.source == 'fit':
        # A repeat upload of the same file has the same start second and moving
        # time; anything else is a different recording. The fuzzy rule below is for the
        # same ride arriving from another source, such as Strava.
        return (activity.started_at == started_at and activity.duration_seconds == duration
                and _sport_family(activity.sport_type) == _sport_family(sport_type))
    # The same ride from another source: the two recordings overlap in time for
    # most of the shorter one, start close together and have similar lengths.
    # Rides that merely start near each other but don't overlap are different.
    other_end = activity.started_at + timedelta(seconds=activity.duration_seconds)
    end = started_at + timedelta(seconds=duration)
    overlap = (min(end, other_end) - max(started_at, activity.started_at)).total_seconds()
    tolerance = max(MIN_DURATION_TOLERANCE_S, duration * DURATION_TOLERANCE)
    return (_sport_family(activity.sport_type) == _sport_family(sport_type)
            and overlap >= MIN_OVERLAP * min(duration, activity.duration_seconds)
            and abs((activity.started_at - started_at).total_seconds()) <= DUPLICATE_WINDOW.total_seconds()
            and abs(activity.duration_seconds - duration) <= tolerance)


def import_activity(athlete, data, filename):
    """Returns (activity, created). The same ride already on file (see
    _same_ride) is returned instead of being imported twice."""
    sessions = _summary(data)
    # A multisport file has one session per leg. Only the cycling leg is
    # imported (or the first leg if none is cycling), so its power, time and
    # distance always describe the same effort.
    first = next((s for s in sessions if s.get('sport') == 'cycling'), sessions[0])
    started_at = first.get('start_time')
    if not started_at:
        raise FitImportError('That ride file has no start time to import.')
    sport = _sport_type(first)
    duration = round(_number(first.get('total_timer_time')) or 0)
    distance_m = _number(first.get('total_distance')) or 0
    if duration <= 0:
        raise FitImportError('That ride file has no recorded time.')

    # The athlete row lock serializes concurrent uploads, so the same file sent
    # twice at once can't pass the duplicate check in both requests.
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        # Consent may have been withdrawn while the file was being decoded.
        if not locked.has_health_consent:
            raise ConsentRequired('Turn on consent for training and heart-rate data in Profile before importing rides.')
        nearby = athlete.activities.filter(started_at__range=(started_at - DUPLICATE_WINDOW,
                                                              started_at + DUPLICATE_WINDOW))
        existing = next((a for a in nearby if _same_ride(a, started_at, duration, sport)), None)
        if existing:
            return existing, False
        return _create(athlete, first, started_at, duration, distance_m, sport, filename), True


def _create(athlete, first, started_at, duration, distance_m, sport, filename):
    avg_power, norm_power = _number(first.get('avg_power')), _number(first.get('normalized_power'))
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
