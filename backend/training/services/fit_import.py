"""FIT *Activity* import: a ride recorded on a bike computer or trainer app,
uploaded as a .FIT file, becomes one Activity (source 'fit'). The session
summary, best efforts, recorder details and lap starts can be kept.
GPS tracks and sensor records are not saved.

Decoded with Garmin's FIT SDK (`garmin-fit-sdk`), the same package that writes
our FIT Workout files.
"""
import hashlib
from datetime import datetime
from math import isfinite
from pathlib import Path

from django.db import transaction
from garmin_fit_sdk import Decoder, Stream

from ..models import Activity, Athlete
from .activity_matching import nearby_ride
from .best_efforts import (
    DECOUPLING, MAX_POINTS, PEDALLING, POWER_AT_HEART_RATE, REPEATABILITY, RIDE_CONDITIONS, calculate_efforts,
    pause_intervals,
)
from .strava import calculate_training_load

SPORT_TYPES = {'cycling': 'Ride', 'running': 'Run', 'walking': 'Walk', 'swimming': 'Swim', 'training': 'Workout'}


class FitImportError(ValueError):
    """A message safe to show the rider."""


class ConsentRequired(FitImportError):
    """Health-data consent was withdrawn before the ride could be saved."""


FILE_ID_MESG = 0
SESSION_MESG = 18
LAP_MESG = 19
RECORD_MESG = 20
EVENT_MESG = 21
DEVICE_INFO_MESG = 23
MAX_LAP_STARTS = 500
TIMER_STOPS = {'stop', 'stop_all', 'stop_disable', 'stop_disable_all'}


def _decode(data, record_listener=None, event_listener=None, lap_listener=None, *, import_metadata=False):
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
        elif (mesg_num == DEVICE_INFO_MESG and import_metadata and 'creator' not in kept
              and message.get('device_index') in (0, 'creator')):
            kept['creator'] = message
        elif mesg_num == LAP_MESG and lap_listener is not None:
            lap_listener(message)
        elif mesg_num == RECORD_MESG and record_listener is not None:
            record_listener(message)
        elif mesg_num == EVENT_MESG and event_listener is not None:
            event_listener(message)
        for stored in decoder._messages.values():
            stored.clear()

    _, errors = decoder.read(merge_heart_rates=False, mesg_listener=handle_message)
    return kept, errors


def _summary(data, **decode_options):
    try:
        messages, errors = _decode(data, **decode_options)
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
    return sessions, (messages.get('file_id_mesgs') or [{}])[0], messages.get('creator', {})


def _number(value):
    return float(value) if isinstance(value, (int, float)) else None


def _sport_type(session):
    sport = SPORT_TYPES.get(str(session.get('sport')), str(session.get('sport') or 'Ride').replace('_', ' ').title())
    if sport == 'Ride' and session.get('sub_sport') == 'virtual_activity':
        sport = 'VirtualRide'
    return sport


def lap_start_seconds(timestamp, start, elapsed):
    if not isinstance(timestamp, datetime) or not isinstance(start, datetime):
        return None
    second = (timestamp - start).total_seconds()
    rounded = round(second)
    return rounded if 0 <= second < elapsed and rounded < elapsed else None


def _reported_label(value):
    if not isinstance(value, str):
        return None
    printable = ''.join(char for char in value if char.isprintable() or char.isspace())
    label = ' '.join(printable.split())[:80]
    return label if label and label.lower() not in ('development', 'unknown') else None


def _fit_context(file_id, creator, laps, started_at, elapsed):
    context = {}
    manufacturer = _reported_label(creator.get('manufacturer')) or _reported_label(file_id.get('manufacturer'))
    if manufacturer:
        context['manufacturer'] = manufacturer

    for message in (creator, file_id):
        brand = _reported_label(message.get('manufacturer'))
        if brand and manufacturer and brand != manufacturer:
            continue
        device = _reported_label(message.get('product_name'))
        if device:
            context.setdefault('device_name', device)
        product = message.get('product')
        if type(product) is int and 0 < product < 65535:
            context.setdefault('product_id', product)
        if 'device_name' not in context:
            product_label = _reported_label(message.get('garmin_product') or message.get('favero_product'))
            if product_label:
                context['device_name'] = product_label.replace('_', ' ').title()

    if elapsed and isfinite(elapsed) and elapsed > 0:
        starts = {lap_start_seconds(timestamp, started_at, elapsed) for timestamp in laps}
        starts.discard(None)
        if starts:
            context['lap_starts'] = sorted(starts)[:MAX_LAP_STARTS]
    return context


def import_activity(athlete, data, filename, force=False):
    """Returns (activity, outcome): 'imported', 'same_file' (this exact file is
    already imported; never overridable) or 'probable' (see below). A probable duplicate already on file (see
    nearby_ride) is returned instead, unless force: the rider has seen which ride
    it matched and chose to import anyway. The exact same file (same SHA-256)
    is never imported twice, forced or not."""
    digest = hashlib.sha256(data).hexdigest()
    records = []
    positions = []   # one entry once a record carries a GPS position

    def collect(record):
        timestamp = record.get('timestamp')
        if not positions and record.get('position_lat') is not None and record.get('position_long') is not None:
            positions.append(True)
        if timestamp is not None and len(records) < MAX_POINTS:
            altitude = record.get('enhanced_altitude')
            records.append((timestamp, record.get('power'), record.get('cadence'), record.get('distance'),
                            record.get('heart_rate'), record.get('temperature'),
                            altitude if altitude is not None else record.get('altitude')))

    timer_events = []

    def timer(event):
        timestamp = event.get('timestamp')
        if event.get('event') == 'timer' and timestamp is not None:
            timer_events.append((timestamp, event.get('event_type') in TIMER_STOPS))

    laps = set()

    def lap(message):
        timestamp = message.get('start_time')
        if timestamp is not None and len(laps) < MAX_POINTS:
            laps.add(timestamp)

    sessions, file_id, creator = _summary(data, record_listener=collect, event_listener=timer,
                                          lap_listener=lap, import_metadata=True)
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

    efforts = None
    elapsed = _number(first.get('total_elapsed_time'))
    context = _fit_context(file_id, creator, laps, started_at, elapsed)
    if records:
        # Whether the ride has a route, for the Activities analysis filter (services/ride_data_status.py).
        context['gps'] = bool(positions)
    if first.get('sport') == 'cycling' and elapsed and len(records) < MAX_POINTS:
        samples = []
        for timestamp, *metrics in records:
            second = (timestamp - started_at).total_seconds()
            if 0 <= second <= elapsed and (not samples or second > samples[-1][0]):
                samples.append((second, *metrics))
        # Records a device keeps writing while the timer is stopped are not riding.
        pauses = pause_intervals([((timestamp - started_at).total_seconds(), stopped)
                                  for timestamp, stopped in timer_events])
        from training.services.repeatability import ride_thresholds
        from training.services.ride_zones import heart_rate_zones
        ftp, model = ride_thresholds(athlete, started_at)
        efforts = calculate_efforts(samples, pauses, zone_ftp=ftp, hr_zones=heart_rate_zones(athlete, started_at),
                                    power_model=model)

    # The athlete row lock serializes concurrent uploads, so the same file sent
    # twice at once can't pass the duplicate check in both requests.
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        # Consent may have been withdrawn while the file was being decoded.
        if not locked.has_health_consent:
            raise ConsentRequired('Turn on consent for training and heart-rate data in Profile before importing rides.')
        # The heart-rate zones may have changed (or gone with a Strava disconnect) meanwhile too.
        if isinstance(efforts, dict) and 'heart_rate_zones' in efforts:
            from training.services.ride_zones import heart_rate_record_current
            if not heart_rate_record_current(locked, started_at, efforts['heart_rate_zones']):
                efforts = {key: value for key, value in efforts.items() if key != 'heart_rate_zones'}
        same_file = athlete.activities.filter(source_file_sha256=digest).first()
        if same_file:
            changes = {}
            merged_context = {**same_file.import_context, **context}
            if merged_context != same_file.import_context:
                changes['import_context'] = merged_context
            if same_file.best_efforts is None and efforts is not None:
                changes['best_efforts'] = efforts
            elif isinstance(same_file.best_efforts, dict) and efforts and not same_file.best_efforts.get('corrected_sensors'):
                # The same verified file again: add (or refresh) its zone seconds and repeatability, keeping the
                # saved efforts.
                if efforts.get(REPEATABILITY):
                    from training.services.repeatability import kept_result
                    efforts[REPEATABILITY] = kept_result(same_file.best_efforts.get(REPEATABILITY), efforts[REPEATABILITY])
                zones = {key: efforts[key] for key in ('power_zones', 'heart_rate_zones', REPEATABILITY)
                         if efforts.get(key) and same_file.best_efforts.get(key) != efforts[key]}
                # Its aerobic decoupling, watts at each heart rate, conditions and pedalling too (none is a result),
                # for a ride saved before those were.
                for key in (DECOUPLING, POWER_AT_HEART_RATE, RIDE_CONDITIONS, PEDALLING):
                    if key in efforts and same_file.best_efforts.get(key, False) != efforts[key]:
                        zones[key] = efforts[key]
                if zones:
                    changes['best_efforts'] = {**same_file.best_efforts, **zones}
            if changes:
                for field, value in changes.items():
                    setattr(same_file, field, value)
                same_file.save(update_fields=changes)
            return same_file, 'same_file'
        if not force:
            existing = nearby_ride(athlete.activities, started_at, sport)
            if existing:
                return existing, 'probable'
        return _create(athlete, first, started_at, duration, distance_m, sport, filename, digest, efforts, context), 'imported'


def _create(athlete, first, started_at, duration, distance_m, sport, filename, digest, efforts, context):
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
        import_context=context,
        sport_type=sport,
        is_indoor=True if first.get('sub_sport') in ('indoor_cycling', 'spin', 'virtual_activity') else None,
        source_file_sha256=digest,
        best_efforts=efforts,
    )
