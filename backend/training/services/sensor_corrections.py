"""Reversible masks for individual sensors on an original recording."""
from bisect import bisect_left
from hashlib import sha256
from itertools import groupby

from django.core import signing

from .best_efforts import MAX_SAMPLE_GAP

SENSORS = ('power', 'heart_rate', 'cadence')
MAX_EDITS = 50
MAX_ELAPSED = 7 * 24 * 3600


def recording_key(ride, data=None):
    return f'strava:{ride.strava_id}' if data is None else f'fit:{sha256(data).hexdigest()}'


def correction_recording_token(ride, key, elapsed):
    return signing.dumps([ride.pk, key, int(elapsed)], salt='ride-sensor-corrections')


def verified_recording_duration(ride, key, token):
    try:
        activity_id, signed_key, elapsed = signing.loads(token, salt='ride-sensor-corrections')
    except signing.BadSignature:
        return None
    return elapsed if activity_id == ride.pk and key == signed_key else None


def correction_revision(ride, key):
    return ride.sensor_corrections.get(key, {}).get('revision', 0)


def correction_status(ride):
    return [
        {'recording_key': key, 'revision': state['revision'],
         'needs_refresh': state['revision'] != state.get('analysed_revision', 0), 'exclusions': state['exclusions']}
        for key, state in ride.sensor_corrections.items()
    ]


def masked_listener(ride, key, listener):
    """Mask a whole sample when its held window overlaps an exclusion.

    Readers, charts and analyses agree on what was removed. Keeping the same
    timestamps avoids interpolating a new reading or joining a broken effort.
    """
    exclusions = ride.sensor_corrections.get(key, {}).get('exclusions', [])
    ranges = {}
    for sensor, entries in groupby(sorted(exclusions, key=lambda item: (item['sensor'], item['start'])),
                                   key=lambda item: item['sensor']):
        starts, ends = [], []
        for entry in entries:
            start, end = entry['start'], entry['end'] if entry['end'] is not None else float('inf')
            if starts and start <= ends[-1]:
                ends[-1] = max(ends[-1], end)
            else:
                starts.append(start)
                ends.append(end)
        ranges[sensor] = starts, ends

    if not ranges:
        return listener, lambda *_: None

    pending = None

    def emit(second_after=None):
        if pending is None:
            return
        second, record = pending
        # A held reading spans up to the next valid sample. Do not extend it
        # through a logging gap. The epsilon also covers a last point sample.
        stop = second_after if second_after is not None and 0 < second_after - second <= MAX_SAMPLE_GAP else second + 1e-6
        for sensor, (starts, ends) in ranges.items():
            index = bisect_left(starts, stop) - 1
            if index >= 0 and ends[index] > second and sensor in record:
                record = {**record, sensor: None}
        listener(second, record)

    def add(second, record):
        nonlocal pending
        emit(second)
        pending = second, record

    def flush(second_after=None):
        nonlocal pending
        emit(second_after)
        pending = None

    return add, flush


CACHE_KEYS = {
    'power': ('power', 'power_zones', 'after_kj', 'w_prime_low', 'repeatability', 'power_at_heart_rate',
              'pedalling', 'drag_runs'),
    'heart_rate': ('heart_rate_zones', 'power_at_heart_rate'),
    'cadence': ('cadence', 'pedalling'),
}


def canonical_recording(ride, key):
    if ride.source == 'strava':
        return key == recording_key(ride)
    return bool(ride.source_file_sha256) and key == f'fit:{ride.source_file_sha256}'


def invalidate_efforts(ride, key, sensor):
    if not canonical_recording(ride, key):
        return
    cached = ride.best_efforts or {}
    ride.best_efforts = {name: value for name, value in cached.items()
                         if name not in (*CACHE_KEYS[sensor], 'denied', 'unavailable')}
    sensors = set(ride.best_efforts.get('corrected_sensors', []))
    ride.best_efforts.update(corrected_sensors=sorted(sensors | {sensor}), sensor_refresh_pending=True,
                             zones_refreshed=True, after_kj_unavailable=True)
