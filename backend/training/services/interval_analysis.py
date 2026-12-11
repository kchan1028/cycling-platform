"""Compare a planned workout with FIT sensor samples by elapsed-time window."""
from bisect import bisect_right
from hashlib import sha256
from math import isfinite

from .fit_import import FitImportError, _decode, _same_ride, _sport_type, _summary
from .workout_structure import normalize_workout

MAX_INTERVALS = 500
METRICS = ('power', 'heart_rate', 'cadence')


def _timed_steps(workout):
    normalized = normalize_workout(workout)
    if normalized['status'] != 'ready':
        raise FitImportError('Add structured steps to the linked workout first.')
    structure = normalized['workout']
    if structure['estimated_duration_seconds'] is None:
        raise FitImportError('Interval comparison requires time-based workout steps.')
    steps = []
    for block in structure['steps']:
        if block['kind'] == 'repeat':
            steps.extend(block['steps'] * block['count'])
        else:
            steps.append(block)
        if len(steps) > MAX_INTERVALS:
            raise FitImportError(f'Analyze up to {MAX_INTERVALS} intervals at a time.')
    return steps


def compare_fit(ride, workout, data):
    steps = _timed_steps(workout)
    if ride.source_file_sha256 and sha256(data).hexdigest() != ride.source_file_sha256:
        raise FitImportError('Choose the original FIT file for this ride.')
    sessions = _summary(data)
    session = next((item for item in sessions if item.get('sport') == 'cycling'), None)
    start = session.get('start_time') if session else None
    if not start or not _same_ride(ride, start, _sport_type(session)):
        raise FitImportError('This FIT file does not match the selected cycling ride.')
    elapsed_seconds = session.get('total_elapsed_time')
    if not isinstance(elapsed_seconds, (int, float)) or not isfinite(elapsed_seconds) or elapsed_seconds <= 0:
        raise FitImportError('This FIT file does not report the elapsed time of the cycling session.')

    ends = []
    elapsed = 0
    for step in steps:
        elapsed += step['duration']['seconds']
        ends.append(elapsed)
    samples = [dict.fromkeys(METRICS, 0) for _ in steps]
    totals = [dict.fromkeys(METRICS, 0) for _ in steps]

    def collect(record):
        timestamp = record.get('timestamp')
        if timestamp is None:
            return
        second = (timestamp - start).total_seconds()
        if not 0 <= second < min(elapsed_seconds, ends[-1]):
            return
        index = bisect_right(ends, second)
        for metric in METRICS:
            value = record.get(metric)
            if isinstance(value, (int, float)) and isfinite(value):
                samples[index][metric] += 1
                totals[index][metric] += value

    # Read the validated bytes again so the session boundaries are known before
    # collecting records. Only the counters survive each decoder callback.
    try:
        _, errors = _decode(data, record_listener=collect)
    except Exception as exc:
        raise FitImportError('The FIT sensor records could not be read.') from exc
    if errors:
        raise FitImportError('The FIT sensor records are damaged or incomplete.')
    if not any(any(counts.values()) for counts in samples):
        raise FitImportError('There are no power, heart rate, or cadence samples in the planned workout windows.')

    return [
        {
            'step': step,
            'start_seconds': end - step['duration']['seconds'],
            'actual': {
                metric: {'average': round(total[metric] / counts[metric]), 'samples': counts[metric]}
                if counts[metric] else None
                for metric in METRICS
            },
        }
        for step, end, counts, total in zip(steps, ends, samples, totals)
    ]
