"""A ride's average temperature and altitude, saved when it is analysed under best_efforts['ride_conditions'], so
comparing rides by heat or altitude never fetches recordings."""
from math import isfinite

from .best_efforts import MAX_SAMPLE_GAP, pause_check

# Readings outside these are sensor errors.
TEMPERATURE_RANGE = (-40, 60)    # °C
ALTITUDE_RANGE = (-500, 9000)    # metres


def ride_conditions(samples, pauses=()):
    """{'temperature_c', 'altitude_m'} averaged over riding time from (second, °C, metres) samples; None for one that was
    never recorded. Stops, pauses and recording gaps don't count."""
    paused = pause_check(pauses)
    sums = {'temperature_c': [0.0, 0.0], 'altitude_m': [0.0, 0.0]}   # [seconds, value x seconds]
    for (start, temperature, altitude), (end, _, _) in zip(samples, samples[1:]):
        if not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end):
            continue
        for key, value, (low, high) in (('temperature_c', temperature, TEMPERATURE_RANGE),
                                        ('altitude_m', altitude, ALTITUDE_RANGE)):
            if type(value) in (int, float) and isfinite(value) and low <= value <= high:
                sums[key][0] += end - start
                sums[key][1] += value * (end - start)
    return {key: round(total / seconds, 1) if seconds else None for key, (seconds, total) in sums.items()}
