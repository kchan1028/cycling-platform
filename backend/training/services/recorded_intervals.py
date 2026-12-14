"""Summarize an elapsed window from the original recording."""
from itertools import pairwise

from .best_efforts import MAX_SAMPLE_GAP, pause_check, pause_intervals
from .interval_analysis import (
    MAX_INTERVAL_SAMPLES, METRICS, IntervalAnalysisError, _sensor_value, read_fit_samples, read_strava_samples,
)


def summarize_interval(ride, start, end, fit_data=None):
    samples, events = [], []
    elapsed = 0

    def add(second, record):
        nonlocal elapsed
        elapsed = max(elapsed, second)
        if 'moving' in record:
            events.append((second, record['moving'] is False))
        if start - MAX_SAMPLE_GAP <= second <= end + MAX_SAMPLE_GAP:
            if len(samples) >= MAX_INTERVAL_SAMPLES:
                raise IntervalAnalysisError('Choose a shorter interval with fewer samples.')
            samples.append((second, tuple(_sensor_value(metric, record.get(metric)) for metric in METRICS)))

    if fit_data is None:
        read_strava_samples(ride, add, extra_metrics={'moving': 'moving'})
    else:
        elapsed = read_fit_samples(
            ride, fit_data, add, timer_listener=lambda second, stopped: events.append((second, stopped)),
            end_listener=add,
        )
    if end > elapsed:
        raise IntervalAnalysisError('Choose an interval that ends before or at the end of the recording.')

    return summarize_samples(sorted(samples, key=lambda sample: sample[0]), pause_check(pause_intervals(events)), start, end)


def summarize_samples(samples, paused, start, end):
    """Summarize sensor columns in METRICS order from a decoded recording."""
    recorded, totals = dict.fromkeys(METRICS, 0.0), dict.fromkeys(METRICS, 0.0)
    for (left, values), (right, _) in pairwise(samples):
        if not 0 < right - left <= MAX_SAMPLE_GAP or paused(left, right):
            continue
        seconds = min(end, right) - max(start, left)
        if seconds <= 0:
            continue
        for metric, value in zip(METRICS, values):
            if value is not None:
                recorded[metric] += seconds
                totals[metric] += seconds * value

    return {
        metric: {'average': round(totals[metric] / seconds, 1) if seconds else None,
                 'recorded_seconds': round(seconds, 3)}
        for metric, seconds in recorded.items()
    }
