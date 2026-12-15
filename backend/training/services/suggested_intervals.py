"""Suggest sustained changes in measured power using continuous recording spans."""
from math import ceil, floor

from .best_efforts import MAX_SAMPLE_GAP, pause_check

BLOCK_SECONDS = 5
MIN_INTERVAL_SECONDS = 20
MAX_SUGGESTIONS = 60


def _power_blocks(samples, pauses):
    """Average short blocks by elapsed time. Start fresh after any break in coverage."""
    paused = pause_check(pauses)
    blocks = []
    start = end = None
    work = 0.0
    for (left, values), (right, _) in zip(samples, samples[1:]):
        watts = values[0]
        if watts is None or not 0 < right - left <= MAX_SAMPLE_GAP or paused(left, right):
            start = end = None
            continue
        if end != left:
            start, end, work = left, left, 0.0
        while end < right:
            next_end = min(right, start + BLOCK_SECONDS)
            work += watts * (next_end - end)
            end = next_end
            if end == start + BLOCK_SECONDS:
                blocks.append((start, end, work / BLOCK_SECONDS))
                start, work = end, 0.0
    return blocks


def suggest_intervals(samples, pauses):
    blocks = _power_blocks(samples, pauses)
    window = MIN_INTERVAL_SECONDS // BLOCK_SECONDS
    if len(blocks) < 2 * window:
        return []
    ordered = sorted(watts for _, _, watts in blocks)
    low = ordered[len(ordered) // 5]
    high = ordered[min(len(ordered) - 1, len(ordered) * 19 // 20)]
    if high - low < max(25, 0.2 * low):
        # A few short efforts can occupy less than 5% of a long ride.
        high = max((min(watts for _, _, watts in blocks[i - window + 1:i + 1])
                    for i in range(window - 1, len(blocks))
                    if blocks[i][1] - blocks[i - window + 1][0] == MIN_INTERVAL_SECONDS), default=high)
    if high - low < max(25, 0.2 * low):
        return []
    enter = low + 0.6 * (high - low)
    leave = min(enter - 10, low + 0.4 * (high - low))
    runs = []
    for start, end, watts in blocks:
        previous = runs[-1] if runs and runs[-1]['end'] == start else None
        working = watts >= (leave if previous and previous['kind'] == 'work' else enter)
        kind = 'work' if working else 'recovery'
        if previous and previous['kind'] == kind:
            previous['end'] = end
            previous['work'] += watts * BLOCK_SECONDS
        else:
            runs.append({'start': start, 'end': end, 'kind': kind, 'work': watts * BLOCK_SECONDS})

    def sustained(run):
        return floor(run['end']) - ceil(run['start']) >= MIN_INTERVAL_SECONDS

    suggestions = []
    for index, run in enumerate(runs):
        start, end = run['start'], run['end']
        if not sustained(run):
            continue
        if run['kind'] == 'recovery':
            neighbours = runs[max(0, index - 1):index] + runs[index + 1:index + 2]
            if not any(other['kind'] == 'work' and sustained(other) and
                       (other['end'] == start or other['start'] == end) for other in neighbours):
                continue
        suggestions.append({'start': ceil(start), 'end': floor(end), 'kind': run['kind'],
                            'average_w': round(run['work'] / (end - start))})
    return suggestions[:MAX_SUGGESTIONS]
