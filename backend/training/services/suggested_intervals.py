"""Suggest sustained changes in measured power using continuous recording spans."""
from itertools import pairwise
from math import ceil, floor
from statistics import median

from .best_efforts import MAX_SAMPLE_GAP, pause_check

BLOCK_SECONDS = 5
MIN_INTERVAL_SECONDS = 20
MIN_SUSTAINED_SECONDS = 120
MAX_RECOVERY_SECONDS = 300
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


def _runs(blocks, enter, leave):
    runs = []
    for index, (start, end, watts) in enumerate(blocks):
        # A centered median ignores a short coast or acceleration while retaining
        # the boundaries of sustained efforts and the original watts for reporting.
        smoothed = median(block[2] for block in blocks[max(0, index - 3):index + 4])
        previous = runs[-1] if runs else None
        kind = 'work' if smoothed >= (leave if previous and previous['kind'] == 'work' else enter) else 'recovery'
        if previous and previous['kind'] == kind:
            previous['end'] = end
            previous['work'] += watts * BLOCK_SECONDS
        else:
            runs.append({'start': start, 'end': end, 'kind': kind, 'work': watts * BLOCK_SECONDS})
    return runs


def _duration(run):
    return run['end'] - run['start']


def _average(run):
    return run['work'] / _duration(run)


def _repeat_pairs(runs, works):
    """Identify short repeats with similar durations and clear, comparable recoveries."""
    for first, second in pairwise(works):
        if second != first + 2:
            continue
        left, rest, right = runs[first:second + 1]
        worked = [_duration(left), _duration(right)]
        recovered = _duration(rest)
        if not (MIN_INTERVAL_SECONDS <= min(worked) <= max(worked) < MIN_SUSTAINED_SECONDS
                and max(worked) <= 1.25 * min(worked)
                and 15 <= recovered <= 3 * min(worked)):
            continue
        power = min(_average(left), _average(right))
        easy = _average(rest)
        if power - easy >= max(50, 0.25 * power):
            yield first, second, recovered


def _selected_runs(runs):
    works = [index for index, run in enumerate(runs) if run['kind'] == 'work']
    selected = {index for index in works if _duration(runs[index]) >= MIN_SUSTAINED_SECONDS}
    for (first, middle, rest_a), (next_first, last, rest_b) in pairwise(_repeat_pairs(runs, works)):
        if middle == next_first and max(rest_a, rest_b) <= 1.3 * min(rest_a, rest_b):
            lengths = [_duration(runs[index]) for index in (first, middle, last)]
            if max(lengths) <= 1.25 * min(lengths):
                selected.update((first, middle, last))
    # Warm-up and cooldown are not recoveries. Keep only the short easy
    # stretch between two selected efforts within this uninterrupted span.
    selected.update(index + 1 for index in tuple(selected) if index + 2 in selected
                    and _duration(runs[index + 1]) <= MAX_RECOVERY_SECONDS)
    return [runs[index] for index in sorted(selected)]


def suggest_intervals(samples, pauses):
    blocks = _power_blocks(samples, pauses)
    ordered = sorted(watts for _, _, watts in blocks if watts > 0)
    if len(ordered) < MIN_INTERVAL_SECONDS // BLOCK_SECONDS:
        return []
    low, high = ordered[len(ordered) // 3], ordered[len(ordered) * 9 // 10]
    if high - low < max(25, 0.15 * low):
        # A short set can make up less than 10% of a long ride.
        high = ordered[len(ordered) * 99 // 100]
        if len(blocks) - len(ordered) >= 3 * (MIN_INTERVAL_SECONDS // BLOCK_SECONDS):
            # Recovery between measured efforts can be complete coasting.
            low *= 0.7
    if high - low < max(25, 0.15 * low):
        return []
    enter = low + 0.65 * (high - low)
    leave = min(enter - 8, low + 0.4 * (high - low))
    # Each pause, logging gap or excluded reading starts a new span.
    last_end = None
    spans = []
    for block in blocks:
        if block[0] != last_end:
            spans.append([])
        spans[-1].append(block)
        last_end = block[1]
    suggestions = []
    for span in spans:
        for run in _selected_runs(_runs(span, enter, leave)):
            start, end = ceil(run['start']), floor(run['end'])
            if end > start:
                suggestions.append({'start': start, 'end': end, 'kind': run['kind'],
                                    'average_w': round(_average(run))})
    return suggestions[:MAX_SUGGESTIONS]
