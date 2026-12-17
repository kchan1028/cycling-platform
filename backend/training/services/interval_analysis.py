"""Compare a planned workout with ride sensor samples by elapsed-time window."""
from bisect import bisect_right
from math import isfinite
from itertools import pairwise

from .activity_matching import same_ride
from .best_efforts import MAX_SAMPLE_GAP, pause_check, pause_intervals
from .fit_import import TIMER_STOPS, FitImportError, _decode, _sport_type, _summary, lap_start_seconds
from .ride_zones import heart_rate_zones, power_zone_limits, ride_ftp
from .sensor_corrections import masked_listener, recording_key
from .workout_structure import normalize_workout
from .strava import get_activity_streams

MAX_INTERVALS = 500
MAX_INTERVAL_SAMPLES = 200_000
MIN_TARGET_COVERAGE = .5
POWER_TARGET_TOLERANCE = .05
SENSOR_TARGET_TOLERANCE = 3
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


def _append_sample(samples, second, record):
    if len(samples) >= MAX_INTERVAL_SAMPLES:
        raise IntervalAnalysisError('This recording has too many samples for interval analysis.')
    samples.append((second, tuple(_sensor_value(metric, record.get(metric)) for metric in METRICS)))


def compare_fit(ride, workout, data):
    comparison = _Comparison(_timed_steps(workout))
    samples, timer_events = [], []

    def add(second, record):
        comparison.add(second, record)
        _append_sample(samples, second, record)

    elapsed = read_fit_samples(
        ride, data, add,
        timer_listener=lambda second, stopped: timer_events.append((second, stopped)),
        end_listener=lambda second, record: _append_sample(samples, second, record),
    )
    return comparison.with_target_time(ride, samples, pause_intervals(timer_events), elapsed)


def read_fit_samples(ride, data, listener, timer_listener=None, end_listener=None, lap_listener=None):
    """Calls listener(second, record) for each record in the cycling session,
    timer_listener(second, stopped) for each timer stop or start, and
    end_listener(second, record) for a record exactly at the session end, which
    closes the final interval but belongs to no interval itself.
    lap_listener(start, end) receives lap starts and optional ends within the cycling session."""
    key = recording_key(ride, data)
    if ride.source_file_sha256 and key != f"fit:{ride.source_file_sha256}":
        raise FitImportError('Choose the original FIT file for this ride.')
    sessions, _, _ = _summary(data)
    session = next((item for item in sessions if item.get('sport') == 'cycling'), None)
    start = session.get('start_time') if session else None
    if not start or not same_ride(ride, start, _sport_type(session)):
        raise FitImportError('This FIT file does not match the selected cycling ride.')
    elapsed_seconds = session.get('total_elapsed_time')
    if not isinstance(elapsed_seconds, (int, float)) or not isfinite(elapsed_seconds) or elapsed_seconds <= 0:
        raise FitImportError('This FIT file does not report the elapsed time of the cycling session.')

    masked, flush = masked_listener(ride, key, listener)

    def collect(record):
        timestamp = record.get('timestamp')
        if timestamp is not None:
            second = (timestamp - start).total_seconds()
            if 0 <= second < elapsed_seconds:
                masked(second, record)
            elif second == elapsed_seconds and end_listener:
                flush(second)
                end_listener(second, record)

    def timer(event):
        timestamp = event.get('timestamp')
        if timer_listener and event.get('event') == 'timer' and timestamp is not None:
            timer_listener((timestamp - start).total_seconds(), event.get('event_type') in TIMER_STOPS)

    def lap(message):
        if lap_listener is not None:
            second = lap_start_seconds(message.get('start_time'), start, elapsed_seconds)
            if second is not None:
                duration = message.get('total_elapsed_time')
                timestamp = message.get('timestamp')
                if _sample_number(duration) and duration > 0:
                    end = round((message['start_time'] - start).total_seconds() + duration)
                elif timestamp is not None:
                    end = round((timestamp - start).total_seconds())
                else:
                    end = None
                lap_listener(second, end if end is not None and end > second else None)

    # Read the validated bytes again so the session boundaries are known before
    # collecting records. Only the counters survive each decoder callback.
    try:
        _, errors = _decode(data, record_listener=collect, event_listener=timer, lap_listener=lap)
    except Exception as exc:
        raise FitImportError('The FIT sensor records could not be read.') from exc
    if errors:
        raise FitImportError('The FIT sensor records are damaged or incomplete.')
    flush()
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

    def with_target_time(self, ride, samples, pauses, elapsed, *, require_samples=True, visible_metrics=METRICS):
        intervals = self.results(require_samples=require_samples)
        ftp, _ = ride_ftp(ride.athlete, ride.started_at)
        hr_zones = heart_rate_zones(ride.athlete, ride.started_at)
        targets = [_step_targets(step, ftp, hr_zones) for step in self.steps]
        covered = [dict.fromkeys(METRICS, 0.0) for _ in self.steps]
        buckets = [{metric: [0.0, 0.0, 0.0] for metric, band in row.items() if band is not None}
                   for row in targets]
        paused = pause_check(pauses)
        for (start, values), (end, _) in pairwise(sorted(samples, key=lambda sample: sample[0])):
            if not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end):
                continue
            position = max(self.start, start)
            stop = min(end, self.ends[-1], elapsed)
            index = bisect_right(self.ends, position)
            while position < stop:
                boundary = min(stop, self.ends[index])
                duration = self.steps[index]['duration']['seconds']
                step_start = self.ends[index] - duration
                for metric, value in zip(METRICS, values):
                    if value is None:
                        continue
                    seconds = boundary - position
                    covered[index][metric] += seconds
                    band = targets[index].get(metric)
                    if band is not None:
                        _add_target_time(buckets[index][metric], band, value,
                                         position - step_start, boundary - step_start, duration)
                index += 1
                position = boundary

        for interval, targets_for_step, recorded, times in zip(intervals, targets, covered, buckets):
            duration = interval['step']['duration']['seconds']
            interval['recorded_seconds'] = {metric: round(seconds, 3) for metric, seconds in recorded.items()}
            interval['target_bands'] = {metric: {key: value for key, value in band.items() if key != 'exclusive_high'}
                                        for metric, band in targets_for_step.items()
                                        if band is not None and metric in visible_metrics}
            interval['target_time'] = {
                metric: _target_result(band, recorded[metric], duration, times.get(metric))
                for metric, band in targets_for_step.items()
            }
            if interval['start_seconds'] + duration > elapsed:
                interval['recording_end'] = 'before_step' if interval['start_seconds'] >= elapsed else 'during_step'
        return intervals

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


def _sensor_value(metric, value):
    if not _sample_number(value) or value < 0 or (metric == 'heart_rate' and value == 0):
        return None
    return value


def _fixed_target(low, high, tolerance):
    if low == high:
        return {'low': max(0, low - tolerance), 'high': high + tolerance}
    return {'low': low, 'high': high}


def _step_targets(step, ftp, hr_zones):
    target = step['target']
    kind = target['type']
    bands = {}
    if kind in ('power_ftp', 'power_watts'):
        bands['power'] = None
        if kind == 'power_watts' or ftp:
            scale = ftp / 100 if kind == 'power_ftp' else 1
            low, high = target['low'] * scale, target['high'] * scale
            band = {'low': low, 'high': high} if step['ramp'] else _fixed_target(low, high, low * POWER_TARGET_TOLERANCE)
            bands['power'] = {**band, 'ramp': step['ramp']}
    elif kind in ('power_zone', 'hr_zone'):
        metric = 'power' if kind == 'power_zone' else 'heart_rate'
        zones = power_zone_limits(ftp) if kind == 'power_zone' and ftp else hr_zones if kind == 'hr_zone' else []
        bands[metric] = None
        if 0 < target['zone'] <= len(zones):
            index = target['zone'] - 1
            zone = zones[index]
            high = zone['max']
            if kind == 'hr_zone' and index + 1 < len(zones):
                # When HR bands touch or overlap, a reading belongs to the zone
                # with the higher lower bound, as in the ride's zone summary.
                high = min(high, zones[index + 1]['min'])
            bands[metric] = {'low': zone['min'], 'high': high, 'exclusive_high': True}
    elif kind == 'hr_bpm':
        bands['heart_rate'] = _fixed_target(target['low'], target['high'], SENSOR_TARGET_TOLERANCE)
    elif kind == 'hr_max_pct':
        # A ride's peak HR is not the rider's maximum HR setting.
        bands['heart_rate'] = None
    if step['cadence']:
        cadence = step['cadence']
        bands['cadence'] = _fixed_target(cadence['low'], cadence['high'], SENSOR_TARGET_TOLERANCE)
    return bands


def _add_target_time(totals, band, value, start, end, duration):
    low, high = band['low'], band['high']
    seconds = end - start
    if band.get('ramp'):
        if low == high:
            low *= 1 - POWER_TARGET_TOLERANCE
            high *= 1 + POWER_TARGET_TOLERANCE
        else:
            # The sample is held until the next reading. Split that time at
            # the crossings of the two moving bounds instead of grading the
            # whole span against the target at its first timestamp.
            slope = (high - low) / duration
            leaves_above = (value / (1 + POWER_TARGET_TOLERANCE) - low) / slope
            enters_below = (value / (1 - POWER_TARGET_TOLERANCE) - low) / slope
            above = max(0, min(end, leaves_above) - start)
            below = max(0, end - max(start, enters_below))
            totals[0] += below
            totals[1] += max(0, seconds - below - above)
            totals[2] += above
            return
    if value < low:
        totals[0] += seconds
    elif high is not None and (value > high or (value == high and band.get('exclusive_high'))):
        totals[2] += seconds
    else:
        totals[1] += seconds


def _target_result(band, recorded, duration, totals):
    if band is None:
        return {'status': 'missing_settings'}
    if recorded == 0:
        return {'status': 'no_usable_time'}
    return {
        'status': 'low_coverage' if recorded < duration * MIN_TARGET_COVERAGE else 'recorded',
        **dict(zip(('below_seconds', 'within_seconds', 'above_seconds'), (round(seconds, 3) for seconds in totals))),
    }


def compare_strava(ride, workout):
    comparison = _Comparison(_timed_steps(workout))
    samples, timer_events = [], []

    def add(second, record):
        if second < 0:
            return
        comparison.add(second, record)
        _append_sample(samples, second, record)
        if 'moving' in record:
            timer_events.append((second, record['moving'] is False))

    read_strava_samples(ride, add, extra_metrics={'moving': 'moving'})
    elapsed = max((second for second, _ in samples), default=0)
    return comparison.with_target_time(ride, samples, pause_intervals(timer_events), elapsed)


def read_strava_samples(ride, listener, extra_metrics=None, streams=None):
    """Pass each Strava sample, with the rider's sensor exclusions masked, to `listener`. `streams`: ones already
    fetched (with every stream this reads), else they're fetched here."""
    metric_names = {**STRAVA_METRICS, **(extra_metrics or {})}
    if streams is None and extra_metrics:
        keys = ','.join(('time', *metric_names.values()))
        streams = get_activity_streams(ride.athlete, ride.strava_id, keys=keys)
    elif streams is None:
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
    masked, flush = masked_listener(ride, recording_key(ride), listener)
    for index, second in enumerate(times):
        if _sample_number(second):
            masked(second, {metric: values[index] for metric, values in aligned.items()})
    flush()
