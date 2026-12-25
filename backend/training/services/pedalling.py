"""How a ride's power was produced: seconds at each pedal torque and cadence, saved when the ride is analysed under
best_efforts['pedalling'], so a torque against cadence chart never fetches recordings.

Saved as a grid rather than as shares of four quadrants, because the quadrants depend on the rider's threshold power and
usual cadence, which can change (or be corrected) after the ride was analysed.
"""
from collections import defaultdict
from math import pi

from .best_efforts import MAX_SAMPLE_GAP, _number, pause_check

CADENCE_STEP = 5    # rpm in each row of the grid
TORQUE_STEP = 2     # N·m in each cell of a row
# Readings above these are sensor errors.
MAX_CADENCE = 200
MAX_TORQUE = 400


def torque(watts, cadence):
    """Pedal torque (N·m) from power and cadence (rpm)."""
    return watts * 60 / (2 * pi * cadence)


def pedalling(samples, pauses=()):
    """{cadence: [first cell, seconds, seconds, ...]} from (second, watts, rpm) samples. The cadence (as text, a JSON key)
    is the lowest of its CADENCE_STEP rpm row; the first cell is how many TORQUE_STEP cells were skipped before the first
    one with time, so cell n covers n x TORQUE_STEP N·m and up. Coasting, stops, pauses and gaps don't count. {} when the
    rider never pedalled, and None when the recording never has power and cadence together."""
    paused = pause_check(pauses)
    grid = defaultdict(lambda: defaultdict(float))
    together = False
    for (start, watts, rpm), (end, _, _) in zip(samples, samples[1:]):
        if not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end) or not (_number(watts) and _number(rpm)):
            continue
        together = True
        if not watts or not 1 <= rpm <= MAX_CADENCE:
            continue
        newton_metres = torque(watts, rpm)
        if newton_metres <= MAX_TORQUE:
            grid[int(rpm // CADENCE_STEP) * CADENCE_STEP][int(newton_metres // TORQUE_STEP)] += end - start
    if not together:
        return None
    result = {}
    for cadence, cells in sorted(grid.items()):
        first, last = min(cells), max(cells)
        result[str(cadence)] = [first, *(round(cells.get(cell, 0)) for cell in range(first, last + 1))]
    return result
