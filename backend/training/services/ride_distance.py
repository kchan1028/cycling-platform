"""Build bounded traces from a recording's cumulative distance."""
from math import ceil

from .best_efforts import MAX_SAMPLE_GAP, pause_check

DISTANCE_METRICS = ('power', 'heart_rate', 'speed')


def distance_trace(samples, pauses, metrics, max_buckets):
    """Average readings over recorded metres, leaving incomplete bins empty.

    Each pair of distance readings covers only the metres between them. Missing
    readings, stops and backwards counters break coverage. Ignore metres already
    counted if a counter goes backwards and later recovers.
    """
    end_metres = max((metres for _, metres, _ in samples if metres is not None), default=0)
    if not end_metres:
        return None

    width = ceil(end_metres / max_buckets)
    count = ceil(end_metres / width)
    coverage = [0.0] * count
    indexes = [metrics.index(metric) for metric in DISTANCE_METRICS]
    totals = {metric: [[0.0, 0.0, None, None] for _ in range(count)] for metric in DISTANCE_METRICS}
    paused = pause_check(pauses)
    furthest = 0.0
    for (start, left, readings), (end, right, _) in zip(samples, samples[1:]):
        if left is None:
            continue
        regressed = left < furthest
        furthest = max(furthest, left)
        if regressed or right is None or right <= left or not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end):
            continue
        furthest = right
        for index in range(int(left // width), min(count, ceil(right / width))):
            metres = min(right, (index + 1) * width) - max(left, index * width)
            if metres <= 0:
                continue
            coverage[index] += metres
            for metric, reading in zip(DISTANCE_METRICS, indexes):
                value = readings[reading]
                if value is None:
                    continue
                bucket = totals[metric][index]
                bucket[0] += metres
                bucket[1] += metres * value
                bucket[2] = value if bucket[2] is None else min(bucket[2], value)
                bucket[3] = value if bucket[3] is None else max(bucket[3], value)

    spans = [min(width, end_metres - index * width) for index in range(count)]
    covered = [metres >= span - 1e-6 for metres, span in zip(coverage, spans)]
    if not any(covered):
        return None
    series = {}
    for metric, bins in totals.items():
        points = [
            {'average': round(total / metres, 2), 'low': round(low, 2), 'high': round(high, 2)}
            if metres > 0 and metres >= span - 1e-6 else None
            for (metres, total, low, high), span in zip(bins, spans)
        ]
        if any(points):
            series[metric] = points
    return {'end_metres': end_metres, 'bucket_metres': width, 'coverage': covered, 'series': series}
