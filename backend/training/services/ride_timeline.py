"""Build bounded chart series without persisting raw ride samples."""
from math import ceil

from .aerobic_decoupling import aerobic_decoupling
from .best_efforts import MAX_SAMPLE_GAP, best_windows, pause_check, pause_intervals
from .fit_import import MAX_LAP_STARTS, FitImportError
from .interval_analysis import (
    IntervalAnalysisError, _Comparison, _sample_number, _timed_steps, read_fit_samples,
    read_strava_samples,
)

from .ride_highlights import ride_highlights
from .ride_route import RideRoute, route_position
from .ride_zones import heart_rate_zones, power_zone_limits, ride_ftp, time_in_zones
from .season_analysis import modeled_balance

METRICS = ('power', 'heart_rate', 'cadence', 'speed', 'elevation')
MAX_BUCKETS = 600
MAX_SAMPLES = 200_000
MAX_ELAPSED = 7 * 24 * 3600
EFFORT_METRICS = ('power', 'cadence', 'speed')


def _target_bands(step, ftp, hr_zones, can_show):
    target = step['target']
    kind = target['type']
    bands = {}
    if kind in ('power_ftp', 'power_watts') and (kind == 'power_watts' or ftp):
        scale = ftp / 100 if kind == 'power_ftp' else 1
        bands['power'] = {'low': target['low'] * scale, 'high': target['high'] * scale, 'ramp': step['ramp']}
    elif kind in ('power_zone', 'hr_zone'):
        zones = power_zone_limits(ftp) if kind == 'power_zone' and ftp else hr_zones if kind == 'hr_zone' else []
        if 0 < target['zone'] <= len(zones):
            zone = zones[target['zone'] - 1]
            bands['power' if kind == 'power_zone' else 'heart_rate'] = {'low': zone['min'], 'high': zone['max']}
    elif kind == 'hr_bpm':
        bands['heart_rate'] = {'low': target['low'], 'high': target['high']}
    if step['cadence']:
        bands['cadence'] = step['cadence']
    return {metric: band for metric, band in bands.items() if metric in can_show}


def build_timeline(ride, workout, data=None, workout_start=0):
    comparison = None
    interval_note = None
    if workout:
        try:
            comparison = _Comparison(_timed_steps(workout), workout_start)
        except FitImportError as exc:
            interval_note = str(exc)

    if workout_start and comparison is None:
        raise IntervalAnalysisError('Link a timed workout before adjusting its start.')

    samples = []
    lap_starts = set()
    route = RideRoute()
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
        route.add(second, route_position(record, from_fit=data is not None), split_on_missing=data is None)
        values = metric_values(record)
        samples.append((second, values))
        if data is None and 'moving' in record:
            timer_events.append((second, record['moving'] is False))

    def add_lap(second):
        if len(lap_starts) < MAX_LAP_STARTS:
            lap_starts.add(second)

    if data is None:
        read_strava_samples(ride, add, extra_metrics={
            'speed': 'velocity_smooth', 'elevation': 'altitude', 'position': 'latlng', 'moving': 'moving',
        })
        elapsed = max(1, max((second for second, _ in samples), default=0))
    else:
        elapsed = min(read_fit_samples(
            ride, data, add, lambda second, stopped: timer_events.append((second, stopped)),
            lambda second, record: session_end.append((second, metric_values(record))), lap_listener=add_lap,
        ), MAX_ELAPSED)
    if workout_start >= elapsed:
        raise IntervalAnalysisError('Choose a workout start before the recording ends.')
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
    if not series and not route_segments:
        raise IntervalAnalysisError('This recording has no GPS or sensor samples to display.')

    pauses = pause_intervals(timer_events)
    complete_samples = samples + session_end
    intervals = []
    if comparison:
        for second, values in samples:
            comparison.add(second, dict(zip(METRICS, values)))
        intervals = comparison.results(require_samples=False)
        coverage = comparison.coverage(sorted(complete_samples, key=lambda sample: sample[0]), pauses)
        ftp, _ = ride_ftp(ride.athlete, ride.started_at)
        hr_zones = heart_rate_zones(ride.athlete, ride.started_at)
        for interval, recorded in zip(intervals, coverage):
            interval['recorded_seconds'] = recorded
            interval['target_bands'] = _target_bands(interval['step'], ftp, hr_zones, series)
    efforts = best_efforts(complete_samples, pauses)
    balance, balance_reason = None, None
    if not series.get('power'):
        balance_reason = 'no_power'
    elif ride.is_race or workout:
        balance, balance_reason = modeled_balance(ride, complete_samples, pauses, interval_seconds, count)
    return {
        'elapsed_seconds': elapsed,
        'bucket_seconds': interval_seconds,
        'series': series,
        'route': route_segments,
        'intervals': intervals,
        'interval_note': interval_note,
        'workout_start_seconds': workout_start,
        'lap_starts': [second for second in sorted(lap_starts) if second < elapsed],
        'workout_name': workout.name if workout else None,
        'best_efforts': efforts,
        'highlights': ride_highlights(ride, efforts),
        'time_in_zones': time_in_zones(ride.athlete, complete_samples, pauses, started_at=ride.started_at,
                                      power_index=METRICS.index('power'), heart_rate_index=METRICS.index('heart_rate')),
        'w_prime_balance': balance,
        'w_prime_balance_reason': balance_reason,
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
