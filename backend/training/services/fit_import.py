"""FIT *Activity* import: a ride recorded on a bike computer or trainer app,
uploaded as a .FIT file, becomes one Activity (source 'fit'). Only the session
summary is kept, the same fields a Strava import stores; no GPS track or
second-by-second records are read or saved.

Decoded with Garmin's FIT SDK (`garmin-fit-sdk`), the same package that writes
our FIT Workout files.
"""
import hashlib
from datetime import timedelta
from pathlib import Path

from django.db import transaction
from garmin_fit_sdk import Decoder, Stream

from ..models import Activity, Athlete
from .strava import calculate_training_load

# A probable duplicate from another source (e.g. Strava): same sport and a start
# within two minutes. Durations aren't compared: Strava reports moving time and
# a FIT file timer time, which differ for the same ride. Because this is a
# guess, the rider can import anyway (force=True) when it's wrong.
DUPLICATE_WINDOW = timedelta(minutes=2)
SPORT_TYPES = {'cycling': 'Ride', 'running': 'Run', 'walking': 'Walk', 'swimming': 'Swim', 'training': 'Workout'}


class FitImportError(ValueError):
    """A message safe to show the rider."""


class ConsentRequired(FitImportError):
    """Health-data consent was withdrawn before the ride could be saved."""


FILE_ID_MESG = 0
SESSION_MESG = 18
RECORD_MESG = 20


def _decode(data, record_listener=None):
    """Decodes only what the import needs: the first file ID, the first session
    and the first cycling session (at most three messages). The SDK stores
    every message it reads, so everything is dropped as it arrives and a large
    or hostile file can't fill memory. A record listener can aggregate sensor
    values before each record is discarded. Relies on Decoder._messages, which is
    why garmin-fit-sdk is pinned to one major version."""
    decoder = Decoder(Stream.from_byte_array(bytearray(data)))
    kept = {'file_id_mesgs': [], 'session_mesgs': []}

    def handle_message(mesg_num, message):
        sessions = kept['session_mesgs']
        if mesg_num == FILE_ID_MESG and not kept['file_id_mesgs']:
            kept['file_id_mesgs'].append(message)
        elif mesg_num == SESSION_MESG and (
                not sessions or (message.get('sport') == 'cycling'
                                 and not any(s.get('sport') == 'cycling' for s in sessions))):
            sessions.append(message)
        elif mesg_num == RECORD_MESG and record_listener is not None:
            record_listener(message)
        for stored in decoder._messages.values():
            stored.clear()

    _, errors = decoder.read(merge_heart_rates=False, mesg_listener=handle_message)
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


def _same_ride(activity, started_at, sport_type):
    return (_sport_family(activity.sport_type) == _sport_family(sport_type)
            and abs((activity.started_at - started_at).total_seconds()) <= DUPLICATE_WINDOW.total_seconds())


def import_activity(athlete, data, filename, force=False):
    """Returns (activity, outcome): 'imported', 'same_file' (this exact file is
    already imported; never overridable) or 'probable' (see below). A probable duplicate already on file (see
    _same_ride) is returned instead, unless force: the rider has seen which ride
    it matched and chose to import anyway. The exact same file (same SHA-256)
    is never imported twice, forced or not."""
    digest = hashlib.sha256(data).hexdigest()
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
        same_file = athlete.activities.filter(source_file_sha256=digest).first()
        if same_file:
            return same_file, 'same_file'
        if not force:
            nearby = athlete.activities.filter(started_at__range=(started_at - DUPLICATE_WINDOW,
                                                                  started_at + DUPLICATE_WINDOW))
            existing = next((a for a in nearby if _same_ride(a, started_at, sport)), None)
            if existing:
                return existing, 'probable'
        return _create(athlete, first, started_at, duration, distance_m, sport, filename, digest), 'imported'


def _create(athlete, first, started_at, duration, distance_m, sport, filename, digest):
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
        source_file_sha256=digest,
    )
