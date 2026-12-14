"""Compare a planned workout with ride sensor samples by elapsed-time window."""
from bisect import bisect_right
from hashlib import sha256
from math import isfinite
from itertools import pairwise

from .activity_matching import same_ride
from .best_efforts import MAX_SAMPLE_GAP, pause_check
from .fit_import import TIMER_STOPS, FitImportError, _decode, _sport_type, _summary
from .workout_structure import normalize_workout
from .strava import get_activity_streams

MAX_INTERVALS = 500
METRICS = ('power', 'heart_rate', 'cadence')
STRAVA_METRICS = {'power': 'watts', 'heart_rate': 'heartrate', 'cadence': 'cadence'}


class IntervalAnalysisError(ValueError):
    pass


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
    comparison = _Comparison(_timed_steps(workout))
    read_fit_samples(ride, data, comparison.add)
    return comparison.results()


def read_fit_samples(ride, data, listener, timer_listener=None, end_listener=None, lap_listener=None):
    """Calls listener(second, record) for each record in the cycling session,
    timer_listener(second, stopped) for each timer stop or start, and
    end_listener(second, record) for a record exactly at the session end, which
    closes the final interval but belongs to no interval itself.
    lap_listener(second) receives lap starts within the cycling session."""
    if ride.source_file_sha256 and sha256(data).hexdigest() != ride.source_file_sha256:
        raise FitImportError('Choose the original FIT file for this ride.')
    sessions = _summary(data)
    session = next((item for item in sessions if item.get('sport') == 'cycling'), None)
    start = session.get('start_time') if session else None
    if not start or not same_ride(ride, start, _sport_type(session)):
        raise FitImportError('This FIT file does not match the selected cycling ride.')
    elapsed_seconds = session.get('total_elapsed_time')
    if not isinstance(elapsed_seconds, (int, float)) or not isfinite(elapsed_seconds) or elapsed_seconds <= 0:
        raise FitImportError('This FIT file does not report the elapsed time of the cycling session.')

    def collect(record):
        timestamp = record.get('timestamp')
        if timestamp is not None:
            second = (timestamp - start).total_seconds()
            if 0 <= second < elapsed_seconds:
                listener(second, record)
            elif second == elapsed_seconds and end_listener:
                end_listener(second, record)

    def timer(event):
        timestamp = event.get('timestamp')
        if timer_listener and event.get('event') == 'timer' and timestamp is not None:
            timer_listener((timestamp - start).total_seconds(), event.get('event_type') in TIMER_STOPS)

    def lap(message):
        timestamp = message.get('start_time')
        if lap_listener is not None and timestamp is not None:
            second = (timestamp - start).total_seconds()
            if 0 <= second < elapsed_seconds:
                lap_listener(second)

    # Read the validated bytes again so the session boundaries are known before
    # collecting records. Only the counters survive each decoder callback.
    try:
        _, errors = _decode(data, record_listener=collect, event_listener=timer, lap_listener=lap)
    except Exception as exc:
        raise FitImportError('The FIT sensor records could not be read.') from exc
    if errors:
        raise FitImportError('The FIT sensor records are damaged or incomplete.')
    return elapsed_seconds


class _Comparison:
    def __init__(self, steps, start=0):
        self.steps = steps
        self.start = start
        self.ends = []
        elapsed = start
        for step in steps:
            elapsed += step['duration']['seconds']
            self.ends.append(elapsed)
        self.samples = [dict.fromkeys(METRICS, 0) for _ in steps]
        self.totals = [dict.fromkeys(METRICS, 0) for _ in steps]

    def add(self, second, record):
        if not self.start <= second < self.ends[-1]:
            return
        index = bisect_right(self.ends, second)
        for metric in METRICS:
            value = record.get(metric)
            if _sample_number(value):
                self.samples[index][metric] += 1
                self.totals[index][metric] += value

    def coverage(self, samples, pauses):
        """Count usable recorded time within each window, including split sample spans."""
        covered = [dict.fromkeys(METRICS, 0.0) for _ in self.steps]
        paused = pause_check(pauses)
        for (start, values), (end, _) in pairwise(samples):
            if not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end):
                continue
            position = max(self.start, start)
            stop = min(end, self.ends[-1])
            index = bisect_right(self.ends, position)
            while position < stop:
                boundary = min(stop, self.ends[index])
                for metric, value in zip(METRICS, values):
                    if value is not None:
                        covered[index][metric] += boundary - position
                index += 1
                position = boundary
        return [{metric: round(seconds, 3) for metric, seconds in row.items()} for row in covered]

    def results(self, *, require_samples=True):
        if require_samples and not any(any(counts.values()) for counts in self.samples):
            raise IntervalAnalysisError('There are no power, heart rate, or cadence samples in the planned workout windows.')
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
            for step, end, counts, total in zip(self.steps, self.ends, self.samples, self.totals)
        ]


def _sample_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and isfinite(value)


def compare_strava(ride, workout):
    comparison = _Comparison(_timed_steps(workout))
    read_strava_samples(ride, comparison.add)
    return comparison.results()


def read_strava_samples(ride, listener, extra_metrics=None):
    metric_names = {**STRAVA_METRICS, **(extra_metrics or {})}
    if extra_metrics:
        keys = ','.join(('time', *metric_names.values()))
        streams = get_activity_streams(ride.athlete, ride.strava_id, keys=keys)
    else:
        streams = get_activity_streams(ride.athlete, ride.strava_id)
    if isinstance(streams, list):
        streams = {
            stream['type']: stream for stream in streams
            if isinstance(stream, dict) and isinstance(stream.get('type'), str)
        }
    if not isinstance(streams, dict):
        raise IntervalAnalysisError('Strava returned unreadable ride streams.')

    def stream_data(name):
        stream = streams.get(name)
        return stream.get('data') if isinstance(stream, dict) else None

    times = stream_data('time')
    if not isinstance(times, list) or not times:
        raise IntervalAnalysisError('Strava did not provide elapsed time samples for this ride.')
    aligned = {}
    for metric, name in metric_names.items():
        values = stream_data(name)
        if isinstance(values, list) and len(values) == len(times):
            aligned[metric] = values
    for index, second in enumerate(times):
        if _sample_number(second):
            listener(second, {metric: values[index] for metric, values in aligned.items()})
