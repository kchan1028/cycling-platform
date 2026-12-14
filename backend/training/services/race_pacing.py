"""A pacing plan for a race course from the rider's own critical power (CP) and W′.

The course is split into sections by gradient. Each section's target is a share of one base power,
higher on climbs and lower on descents, and the speed it gives comes from the usual cycling power
model (air drag, rolling resistance, gravity, drivetrain loss). The base power is the highest that
keeps the modelled W′ balance above a reserve all race and the average power sustainable for the
race's expected length. Every input is returned with the plan, so the rider can see where it came from.
"""
from math import atan, cos, exp, log, sin

GRAVITY = 9.81
SEA_LEVEL_AIR = 1.225          # kg/m³
AIR_SCALE_HEIGHT_M = 8_400     # air density falls about e-fold every 8.4 km of altitude
DRIVETRAIN_EFFICIENCY = 0.975
MAX_SPEED = 70 / 3.6           # descents are capped at a speed riders hold safely (m/s)
MIN_SPEED = 0.5                # walking pace at the least, so a wall never takes forever (m/s)
MIN_SECTION_M = 500
# Gradient bands (percent) whose edges start a new section.
GRADE_BANDS = (-6, -3, -1, 2, 4, 6, 8, 10)
# Each 1% of gradient changes the target by this share of the base power, within the limits.
POWER_PER_GRADE = 0.035
LOWEST_SHARE, HIGHEST_SHARE = 0.55, 1.25
# From this gradient down the target is light: riders tuck and recover on descents.
DESCENT_GRADE = -3
DESCENT_SHARE = 0.45
W_PRIME_RESERVE = 0.25         # keep a quarter of W′ for the finale


def air_density(elevation_m):
    return SEA_LEVEL_AIR * exp(-max(0.0, elevation_m) / AIR_SCALE_HEIGHT_M)


def speed_for_power(power, grade, mass_kg, cda, crr, density):
    """Steady speed (m/s) a power holds on a gradient (a fraction, 0.05 = 5%), by bisection."""
    angle = atan(grade)
    wheel = power * DRIVETRAIN_EFFICIENCY

    def needed(v):
        return 0.5 * density * cda * v ** 3 + v * mass_kg * GRAVITY * (crr * cos(angle) + sin(angle))
    if needed(MAX_SPEED) <= wheel:
        return MAX_SPEED
    low, high = 0.0, MAX_SPEED
    for _ in range(60):
        middle = (low + high) / 2
        if needed(middle) < wheel:
            low = middle
        else:
            high = middle
    return max(low, MIN_SPEED)


def _band(grade):
    return sum(grade * 100 >= edge for edge in GRADE_BANDS)


def _join(a, b):
    # Elevation kept as a running sum and count, so joining is constant time on long courses.
    rise = a['rise'] + b['rise']
    return {'start': a['start'], 'end': b['end'], 'rise': rise, 'grade': rise / (b['end'] - a['start']),
            'elevation_sum': a['elevation_sum'] + b['elevation_sum'], 'samples': a['samples'] + b['samples']}


def sections(profile):
    """[(start_m, end_m, grade, mean_elevation_m), ...]: runs of the profile in one gradient band,
    at least MIN_SECTION_M long where a short run has a neighbour of similar gradient to join."""
    runs = []
    for (d0, e0), (d1, e1) in zip(profile, profile[1:]):
        if d1 <= d0:
            continue
        piece = {'start': d0, 'end': d1, 'rise': e1 - e0, 'grade': (e1 - e0) / (d1 - d0),
                 'elevation_sum': e0 + e1, 'samples': 2}
        if runs and _band(runs[-1]['grade']) == _band(piece['grade']):
            runs[-1] = _join(runs[-1], piece)
        else:
            runs.append(piece)
    # A short run joins its neighbour only when their gradients are alike (the same or the next band):
    # rolling 400 m climbs and descents stay apart rather than averaging out to a flat road.
    def alike(a, b):
        return abs(_band(a['grade']) - _band(b['grade'])) <= 1

    merged = []
    for run in runs:
        if merged and run['end'] - run['start'] < MIN_SECTION_M and alike(merged[-1], run):
            merged[-1] = _join(merged[-1], run)
        else:
            merged.append(run)
    if len(merged) > 1 and merged[0]['end'] - merged[0]['start'] < MIN_SECTION_M and alike(merged[0], merged[1]):
        merged[:2] = [_join(merged[0], merged[1])]
    return [(run['start'], run['end'], run['grade'], run['elevation_sum'] / run['samples']) for run in merged]


def share_for_grade(grade):
    if grade * 100 <= DESCENT_GRADE:
        return DESCENT_SHARE
    return min(HIGHEST_SHARE, max(LOWEST_SHARE, 1 + POWER_PER_GRADE * grade * 100))


def sustainable_share(hours):
    """The share of CP a rider can average for a race this long: about 95% for an hour, falling
    as it gets longer, never below 60%."""
    return max(0.6, min(1.0, 0.95 - 0.08 * log(max(hours, 0.25))))


def simulate(parts, base, cp, w_prime, mass_kg, cda, crr):
    """Each section's target, speed and time, and the W′ balance through the race (Skiba's
    differential model: spent above CP, recovered below it in proportion to what's missing)."""
    balance, lowest, plan, time, work = w_prime, w_prime, [], 0.0, 0.0
    for start, end, grade, elevation in parts:
        # The whole watts the plan prescribes, so its W′ balance is what riding those targets gives.
        power = round(base * share_for_grade(grade))
        speed = speed_for_power(power, grade, mass_kg, cda, crr, air_density(elevation))
        seconds = (end - start) / speed
        if power > cp:
            balance -= (power - cp) * seconds
        else:
            # The exact solution for a steady power below CP: what's missing decays exponentially,
            # so recovery never passes full W′ however long the section.
            balance = w_prime - (w_prime - balance) * exp(-(cp - power) * seconds / w_prime)
        lowest = min(lowest, balance)
        time += seconds
        work += power * seconds
        plan.append({'start_m': round(start), 'end_m': round(end), 'grade_pct': round(grade * 100, 1),
                     'target_w': round(power), 'speed_kmh': round(speed * 3.6, 1), 'time_s': round(seconds),
                     'w_prime_kj': round(balance / 1000, 1)})
    return plan, time, (work / time if time else 0.0), lowest


def pace_course(profile, cp, w_prime, rider_kg, bike_kg, cda, crr):
    """The plan: its sections, the expected time and average power, the base power, and how low
    W′ balance gets against the reserve it keeps."""
    parts = sections(profile)
    mass = rider_kg + bike_kg
    reserve = w_prime * W_PRIME_RESERVE

    def attempt(base):
        plan, time, average, lowest = simulate(parts, base, cp, w_prime, mass, cda, crr)
        ok = lowest >= reserve and average <= cp * sustainable_share(time / 3600)
        return ok, (plan, time, average, lowest)

    # The ceiling allows for the lowest share on the course: on an all-descent course every target
    # is DESCENT_SHARE of the base, so a base well above CP may still be within the rider's limits.
    lowest_share = min((share_for_grade(grade) for _, _, grade, _ in parts), default=1.0)
    low, high = 0.3 * cp, 1.5 * cp / lowest_share
    best = attempt(low)[1]
    for _ in range(40):
        middle = (low + high) / 2
        ok, result = attempt(middle)
        if ok:
            low, best = middle, result
        else:
            high = middle
    plan, time, average, lowest = best
    return {'sections': plan, 'time_s': round(time), 'average_w': round(average), 'base_w': round(low),
            'lowest_w_prime_kj': round(lowest / 1000, 1), 'reserve_kj': round(reserve / 1000, 1)}


TARGET_BAND = 0.03             # a device's target range: 3% either side of the planned watts...
MIN_TARGET_BAND_W = 5          # ...and never narrower than 5 W either side


def pacing_structure(plan):
    """The plan as a structured workout a head unit can follow: one distance step per stretch at
    the same target (neighbouring sections with equal watts become one step), each with a power
    range around its target. Uses the canonical shape in training.services.workout_structure."""
    stretches = []
    for section in plan['sections']:
        last = stretches[-1] if stretches else None
        if last and last['target_w'] == section['target_w']:
            last.update(end_m=section['end_m'], time_s=last['time_s'] + section['time_s'],
                        climb=last['climb'] + section['grade_pct'] * (section['end_m'] - section['start_m']))
        else:
            stretches.append({'start_m': section['start_m'], 'end_m': section['end_m'], 'target_w': section['target_w'],
                              'time_s': section['time_s'],
                              'climb': section['grade_pct'] * (section['end_m'] - section['start_m'])})
    steps = []
    for stretch in stretches:
        metres = stretch['end_m'] - stretch['start_m']
        if metres < 1:
            continue
        target = stretch['target_w']
        band = max(MIN_TARGET_BAND_W, round(target * TARGET_BAND))
        grade = stretch['climb'] / metres
        minutes = max(1, round(stretch['time_s'] / 60))
        steps.append({
            'kind': 'work',
            'label': f"km {stretch['start_m'] / 1000:.1f}–{stretch['end_m'] / 1000:.1f}",
            'instruction': f'{target} W on {grade:+.1f}% for {metres / 1000:.1f} km, about {minutes} min',
            'duration': {'type': 'distance', 'meters': round(metres)},
            'target': {'type': 'power_watts', 'low': max(0, target - band), 'high': max(1, target + band)},
            'cadence': None,
            'ramp': False,
        })
    return {'version': 1, 'steps': steps}
