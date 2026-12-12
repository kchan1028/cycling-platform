"""Power-to-heart-rate drift on a continuous, steady aerobic ride segment."""
from bisect import bisect_right
from statistics import mean, pstdev

from .best_efforts import MAX_SAMPLE_GAP, pause_check

MIN_STEADY_SECONDS = 3600
WARMUP_SECONDS = 600


def aerobic_decoupling(samples, pauses, elapsed):
    # Disregard warm-up and require simultaneous power and heart rate across
    # both halves. Long gaps and pauses cannot count as easy riding or rest.
    if elapsed < WARMUP_SECONDS + MIN_STEADY_SECONDS:
        return None

    paused = pause_check(pauses)
    runs, current = [], []
    for (start, values), (end, _) in zip(samples, samples[1:]):
        power, hr = values[:2]
        valid = (end > WARMUP_SECONDS and 0 < end - start <= MAX_SAMPLE_GAP and
                 power is not None and hr is not None and not paused(start, end))
        if valid:
            current.append((max(start, WARMUP_SECONDS), end, power, hr))
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    eligible = [run for run in runs if run[-1][1] - run[0][0] >= MIN_STEADY_SECONDS]
    if not eligible:
        return None

    # Pick the longest steady stretch, where steadiness is evaluated on
    # one-minute mean power so small shifts in pedal pressure don't dominate.
    for run in sorted(eligible, key=lambda run: run[-1][1] - run[0][0], reverse=True):
        start, end = run[0][0], run[-1][1]
        blocks = int((end - start) // 60)
        if blocks % 2:
            blocks -= 1
        minute_power, minute_hr = [0.0] * blocks, [0.0] * blocks
        edges = [start + index * 60 for index in range(blocks + 1)]
        end = edges[-1]
        for left, right, power, hr in run:
            right = min(right, end)
            while left < right:
                index = bisect_right(edges, left) - 1
                boundary = min(right, edges[index + 1])
                seconds = boundary - left
                minute_power[index] += power * seconds / 60
                minute_hr[index] += hr * seconds / 60
                left = boundary

        average_power = mean(minute_power)
        half = blocks // 2
        first_power, second_power = mean(minute_power[:half]), mean(minute_power[half:])
        if (average_power <= 0 or pstdev(minute_power) > .15 * average_power or
                abs(first_power - second_power) > .10 * average_power):
            continue

        first_hr, second_hr = mean(minute_hr[:half]), mean(minute_hr[half:])
        if first_hr <= 0 or second_hr <= 0:
            continue
        first = first_power / first_hr
        second = second_power / second_hr
        if first <= 0:
            continue
        return {'percent': round((first - second) / first * 100, 1), 'start_seconds': start,
                'duration_seconds': blocks * 60, 'first_hr': round(first_hr), 'second_hr': round(second_hr)}

    return None
