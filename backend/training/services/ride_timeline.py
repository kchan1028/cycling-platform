"""Build bounded chart series without persisting raw ride samples."""
from math import ceil

from .aerobic_decoupling import aerobic_decoupling
from .best_efforts import MAX_SAMPLE_GAP, best_windows, calculate_efforts, pause_check, pause_intervals
from .drag_test import drag_runs
from .fit_import import MAX_LAP_STARTS, FitImportError
from .interval_analysis import (
    IntervalAnalysisError, _sample_number, _timed_steps, read_fit_samples, read_strava_samples,
)
from .interval_results import compare as compare_intervals

from .race_pacing_review import review_pacing
from .recorded_intervals import summarize_samples
from .ride_conditions import ride_conditions
from .ride_distance import distance_trace
from .ride_highlights import ride_highlights
from .ride_route import RideRoute, route_position
from .ride_zones import ride_ftp, time_in_zones
from .pedalling import pedalling
from .power_at_heart_rate import power_at_heart_rate, ride_setting
from .repeatability import repeatability_record
from .season_analysis import modeled_balance, power_spans, ride_power_model
from .sensor_corrections import MAX_ELAPSED, canonical_recording, correction_recording_token, correction_revision, recording_key
from .suggested_intervals import suggest_intervals

METRICS = ('power', 'heart_rate', 'cadence', 'speed', 'elevation')
MAX_BUCKETS = 600
MAX_SAMPLES = 200_000
EFFORT_METRICS = ('power', 'cadence', 'speed')


def build_timeline(ride, workout, data=None, workout_start=None):
    """workout_start: the second the rider says the workout began; None lets a Strava ride find it from the
    power (see workout_start.find_workout_start), and a FIT ride start at its beginning."""
    key = recording_key(ride, data)
    revision = correction_revision(ride, key)
    steps = None
    pacing_workout = workout and (workout.plan or {}).get('race_pacing_event')
    pacing_snapshot = workout.race_pacing_snapshot if pacing_workout else None
    interval_note = None
    if workout:
        try:
            steps = _timed_steps(workout)
        except FitImportError as exc:
            interval_note = str(exc)

    if workout_start and steps is None:
        raise IntervalAnalysisError('Link a timed workout before adjusting its start.')

    samples = []
    distance_samples = []
    condition_samples = []  # (second, temperature, altitude)
    drag_samples = []  # (second, metres, watts, m/s, altitude, [lat, lng], temperature)
    lap_ends = {}
    route = RideRoute()
    pacing_samples = []
    timer_events = []  # (second, stopped): Strava's moving flag or the FIT timer.
    session_end = []  # A FIT reading exactly at the session end: closes the last effort only.

    def metric_values(record):
        if data is not None:
            speed = record.get('enhanced_speed')
            elevation = record.get('enhanced_altitude')
            record = {
                **record, 'speed': speed if _sample_number(speed) else record.get('speed'),
                'elevation': elevation if _sample_number(elevation) else record.get('altitude'),
            }
        return tuple(_metric_value(metric, record.get(metric)) for metric in METRICS)

    def add(second, record):
        if not 0 <= second <= MAX_ELAPSED:
            return
        if len(samples) >= MAX_SAMPLES:
            raise IntervalAnalysisError('This recording has too many samples to display on one timeline.')
        point = route_position(record, from_fit=data is not None)
        route.add(second, point, split_on_missing=data is None)
        values = metric_values(record)
        if pacing_snapshot:
            pacing_samples.append((second, point, values[0]))
        samples.append((second, values))
        condition_samples.append((second, record.get('temperature'), values[METRICS.index('elevation')]))
        distance = _metric_value('distance', record.get('distance'))
        distance_samples.append((second, distance, values))
        drag_samples.append((second, distance, values[METRICS.index('power')], values[METRICS.index('speed')],
                             values[METRICS.index('elevation')], point, record.get('temperature')))
        if data is None and 'moving' in record:
            timer_events.append((second, record['moving'] is False))

    def add_session_end(second, record):
        values = metric_values(record)
        session_end.append((second, values))
        condition_samples.append((second, record.get('temperature'), values[METRICS.index('elevation')]))
        if second <= MAX_ELAPSED:
            distance_samples.append((second, _metric_value('distance', record.get('distance')), values))
            if pacing_snapshot:
                pacing_samples.append((second, route_position(record, from_fit=True), values[0]))

    def add_lap(second, end):
        if len(lap_ends) < MAX_LAP_STARTS or second in lap_ends:
            if second not in lap_ends or lap_ends[second] is None:
                lap_ends[second] = end

    if data is None:
        read_strava_samples(ride, add, extra_metrics={
            'speed': 'velocity_smooth', 'elevation': 'altitude', 'position': 'latlng', 'moving': 'moving', 'distance': 'distance',
            'temperature': 'temp',
        })
        elapsed = max(1, max((second for second, _ in samples), default=0))
    else:
        elapsed = min(read_fit_samples(
            ride, data, add, lambda second, stopped: timer_events.append((second, stopped)),
            add_session_end, lap_listener=add_lap,
        ), MAX_ELAPSED)
    pauses = pause_intervals(timer_events)
    complete_samples = samples + session_end
    analysis = compare_intervals(ride, steps, samples, complete_samples, pauses, elapsed, workout_start,
                                 strava=data is None)
    interval_seconds = max(1, ceil(elapsed / MAX_BUCKETS))
    count = min(MAX_BUCKETS, max(1, ceil(elapsed / interval_seconds)))

    series = {}
    for index, metric in enumerate(METRICS):
        accumulators = [[0, 0.0, None, None] for _ in range(count)]
        for second, values in samples:
            value = values[index]
            if value is None:
                continue
            bucket = accumulators[min(count - 1, int(second // interval_seconds))]
            bucket[0] += 1
            bucket[1] += value
            bucket[2] = min(value, bucket[2]) if bucket[2] is not None else value
            bucket[3] = max(value, bucket[3]) if bucket[3] is not None else value

        if any(bucket[0] for bucket in accumulators):
            series[metric] = [
                {'average': round(total / n, 2), 'low': round(low, 2), 'high': round(high, 2)}
                if n else None
                for n, total, low, high in accumulators
            ]

    route_segments = route.result()
    if not series and not route_segments and not (revision and samples):
        raise IntervalAnalysisError('This recording has no GPS or sensor samples to display.')

    efforts = best_efforts(complete_samples, pauses)
    corrections = ride.sensor_corrections.get(key, {}).get('exclusions', [])
    corrected_sensors = {entry['sensor'] for entry in corrections}
    snapshot = None
    corrected_averages = None
    if revision:
        corrected = calculate_efforts([
            (second, values[0], values[2], distance, values[1])
            for second, distance, values in distance_samples
        ], pauses) if canonical_recording(ride, key) else {}
        sensor_samples = [(second, values[:3]) for second, values in complete_samples]
        snapshot = key, revision, sensor_samples, pauses, corrected
        if corrections:
            corrected_averages = summarize_samples(sensor_samples, pause_check(pauses), 0, elapsed)
    balance, balance_reason, repeatability = None, None, None
    if not series.get('power'):
        balance_reason = 'no_power'
    else:
        model = ride_power_model(ride.athlete, ride.started_at)
        if ride.is_race or workout:
            balance, balance_reason = modeled_balance(ride, complete_samples, pauses, interval_seconds, count, model)
        # Saved with the ride's records (popped by the view), for the repeatability chart.
        repeatability = repeatability_record(power_spans(complete_samples, pauses),
                                             ride_ftp(ride.athlete, ride.started_at)[0], model)
    lap_starts = sorted(second for second in lap_ends if second < elapsed)
    lap_ranges = []
    for index, start in enumerate(lap_starts):
        next_start = lap_starts[index + 1] if index + 1 < len(lap_starts) else int(elapsed)
        end = min(lap_ends[start] or next_start, next_start)
        if end > start:
            lap_ranges.append({'start': start, 'end': end})
    measured_power = data is not None or (ride.source == 'strava' and ride.avg_power_source == 'measured')
    suggestions = (suggest_intervals(complete_samples, pauses)
                   if measured_power and 'power' in series else [])
    pacing_review = None
    if pacing_workout:
        pacing_review = (review_pacing(pacing_snapshot, pacing_samples, pauses, measured_power=measured_power)
                         if pacing_snapshot else {'status': 'no_saved_plan'})
    return {
        'race_pacing_review': pacing_review,
        'suggested_intervals': suggestions,
        'elapsed_seconds': elapsed,
        'bucket_seconds': interval_seconds,
        'series': series,
        'distance': distance_trace(distance_samples, pauses, METRICS, MAX_BUCKETS),
        'route': route_segments,
        'interval_note': interval_note,
        # workout_start_source: 'manual' (the rider's), 'found' (matched to the power, with its confidence),
        # 'not_found' (matching was tried, nothing clear: the ride start) or 'ride_start' (no matching: a FIT ride
        # or no timed workout).
        **analysis,
        'lap_starts': lap_starts,
        'lap_ranges': lap_ranges,
        'workout_name': workout.name if workout else None,
        'best_efforts': efforts,
        'highlights': ride_highlights(ride, efforts, live_only=corrected_sensors),
        'sensor_correction': {'recording_key': key, 'revision': revision, 'exclusions': corrections,
                              'recording_token': correction_recording_token(ride, key, elapsed), 'averages': corrected_averages},
        '_correction_analysis': snapshot,
        'time_in_zones': time_in_zones(ride.athlete, complete_samples, pauses, started_at=ride.started_at,
                                      power_index=METRICS.index('power'), heart_rate_index=METRICS.index('heart_rate')),
        'w_prime_balance': balance,
        'w_prime_balance_reason': balance_reason,
        '_repeatability': repeatability,
        # Saved the same way, for the power at the same heart rate chart.
        '_power_at_heart_rate': power_at_heart_rate(
            [(second, values[METRICS.index('power')], values[METRICS.index('heart_rate')])
             for second, values in complete_samples], pauses),
        # And the ride's average temperature and altitude, and its seconds at each torque and cadence.
        '_ride_conditions': ride_conditions(condition_samples, pauses),
        '_pedalling': pedalling([(second, values[METRICS.index('power')], values[METRICS.index('cadence')])
                                 for second, values in complete_samples], pauses),
        # And its out-and-back passes, for a drag test. Indoors there is no air to push through, and estimated power was
        # itself worked out from an assumed drag.
        '_drag_runs': [] if ride_setting(ride) == 'indoor' or ride.avg_power_source == 'estimated'
                      else drag_runs(drag_samples, pauses),
        'aerobic_decoupling': aerobic_decoupling(complete_samples, pauses, elapsed),
    }


def best_efforts(samples, pauses=()):
    """Highest average power, cadence and speed over each duration in this ride.

    Uses the same time-weighted windows as stored best efforts: each reading
    counts until the next timestamp, and missing readings, gaps longer than
    MAX_SAMPLE_GAP seconds and (stop, restart) pauses split the recording, so an
    effort is always one continuous stretch of riding within the recorded data.
    """
    paused = pause_check(pauses)
    results = {}
    for metric in EFFORT_METRICS:
        index = METRICS.index(metric)
        best, times, totals = {}, [], []
        for (start, left), (end, _) in zip(samples, samples[1:]):
            value = left[index]
            valid = value is not None and 0 < end - start <= MAX_SAMPLE_GAP and not paused(start, end)
            if not valid or (times and start != times[-1]):
                best_windows(times, totals, metric, best)
                times, totals = [], []
            if not valid:
                continue
            if not times:
                times, totals = [start], [0.0]
            times.append(end)
            totals.append(totals[-1] + value * (end - start))
        best_windows(times, totals, metric, best)
        if best:
            results[metric] = {
                str(duration): {'value': round(average, 2), 'start_seconds': round(offset, 2)}
                for duration, (average, offset) in sorted(best.items())
            }
    return results

def _metric_value(metric, value):
    if not _sample_number(value):
        return None
    if metric != 'elevation' and value < 0:
        return None
    if metric == 'heart_rate' and value == 0:
        return None
    return value
