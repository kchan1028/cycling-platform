"""Where a planned workout began in a ride: the offset at which the workout's power targets line up best with
the recorded power. Used on Strava rides, whose recordings have no laps to start from. Only the shape of the
power is compared (correlation), so the rider's FTP doesn't have to be right for the start to be found."""
from math import sqrt

from .interval_analysis import _step_targets
from .ride_zones import ride_ftp

COARSE = 10            # seconds per bucket for the first pass over every offset
MIN_CONFIDENCE = 0.6   # correlation below this proposes nothing: the ride start stays
MIN_COVERAGE = 0.5     # of the workout's targeted time that must have recorded power at an offset
CANDIDATES = 5         # best coarse offsets refined second by second
TIE = 0.02             # another start this close to the best is just as likely: none is proposed
FLAT = 0.005           # offsets matching this close to the best are equally good, a plateau, not a peak
STAND_IN_FTP = 100     # when the rider has no FTP: zones and %FTP targets keep their relative levels


def _levels(steps, ftp):
    """Per second of the workout: its power target level, or None for a step without a power target."""
    levels = []
    for step in steps:
        band = _step_targets(step, ftp, []).get('power')
        level = None
        if band:
            low, high = band['low'], band.get('high')
            level = (low + high) / 2 if high is not None else low * 1.1
        levels.extend([level] * int(step['duration']['seconds']))
    return levels


def _bucketed(values, size):
    """Averages over buckets of `size`, ignoring missing values: None for a bucket less than half recorded, so a
    few scattered readings can't stand in for a whole bucket."""
    out = []
    for i in range(0, len(values), size):
        chunk = [v for v in values[i:i + size] if v is not None]
        out.append(sum(chunk) / len(chunk) if len(chunk) * 2 >= min(size, len(values) - i) else None)
    return out


def _correlation(target, recorded, offset):
    pairs = [(t, recorded[offset + i]) for i, t in enumerate(target)
             if t is not None and offset + i < len(recorded) and recorded[offset + i] is not None]
    targeted = sum(1 for t in target if t is not None)
    if len(pairs) < 3 or len(pairs) < MIN_COVERAGE * targeted:
        return None
    n = len(pairs)
    mean_t = sum(t for t, _ in pairs) / n
    mean_r = sum(r for _, r in pairs) / n
    cov = sum((t - mean_t) * (r - mean_r) for t, r in pairs)
    var_t = sum((t - mean_t) ** 2 for t, _ in pairs)
    var_r = sum((r - mean_r) ** 2 for _, r in pairs)
    if var_t <= 0 or var_r <= 0:
        return None
    return cov / sqrt(var_t * var_r)


def find_workout_start(ride, steps, power_samples, elapsed):
    """{'start_seconds', 'confidence'} where the workout lines up best with the recorded power, or None when
    no start matches clearly (a workout with one steady target, too little power, or a weak match).
    power_samples: (second, watts or None) pairs from the recording."""
    ftp = ride_ftp(ride.athlete, ride.started_at)[0] or STAND_IN_FTP
    levels = _levels(steps, ftp)
    if not levels or len(levels) > elapsed + 1:   # seconds 0 to elapsed hold elapsed + 1 readings
        return None
    # Offsets closer than the shortest targeted step are the same match seen from nearby, not another match.
    lengths = [int(step['duration']['seconds']) for step in steps if _step_targets(step, ftp, []).get('power')]
    spread = max(2 * COARSE, min(lengths, default=0))
    recorded = [None] * (int(elapsed) + 1)
    for second, watts in power_samples:
        if watts is not None and 0 <= second <= elapsed:
            recorded[int(second)] = watts
    # A first pass in 10-second buckets over every offset, then each second around the few best ones (a
    # bucket with one sample looks full in the first pass, so its winner is checked against real coverage).
    target, coarse = _bucketed(levels, COARSE), _bucketed(recorded, COARSE)
    scored = sorted(((r, offset) for offset in range(0, len(coarse) - len(target) + 1)
                     if (r := _correlation(target, coarse, offset)) is not None), reverse=True)
    picked = []
    for _, offset in scored:
        if all(abs(offset - other) * COARSE > spread for other in picked):
            picked.append(offset)
        if len(picked) == CANDIDATES:
            break
    refined = []
    for offset in picked:
        fine = [(r, start) for start in range(max(0, offset * COARSE - COARSE),
                                              min(len(recorded) - len(levels), offset * COARSE + COARSE) + 1)
                if (r := _correlation(levels, recorded, start)) is not None]
        if fine:
            refined.append(max(fine, key=lambda item: (item[0], -item[1])))
    if not refined:
        return None
    refined.sort(key=lambda item: (-item[0], item[1]))
    confidence, start = refined[0]
    # A flat run of equally good offsets (power missing across a step change, say) leaves the start unclear.
    by_offset = {offset: r for r, offset in scored}
    best_coarse = max(by_offset.values())
    centre, width = start // COARSE, 0
    for direction in (-1, 1):
        step = 1
        while by_offset.get(centre + direction * step, -2) >= best_coarse - FLAT:
            step += 1
        width += step - 1
    if width * COARSE > max(3 * COARSE, spread // 10):
        return None
    # A different start that matches about as well (a workout ridden twice, say) leaves the start unclear.
    if confidence < MIN_CONFIDENCE or any(r >= confidence - TIE and abs(other - start) > spread for r, other in refined[1:]):
        return None
    return {'start_seconds': start, 'confidence': round(confidence, 2)}
