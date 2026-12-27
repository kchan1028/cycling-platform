"""A rider's drag area (CdA) from an out-and-back test: the same stretch of road ridden both ways.

One pass can't tell drag from wind or a slight slope. Two passes in opposite directions can: the slope cancels, and a
steady wind along the road helps one pass as it holds back the other, so both the wind and the drag area can be solved.

Each pair of passes is found when the ride's own page is opened, and saved under best_efforts['drag_runs'] as sums that
don't depend on the rider's weight, tyres or bike, and without any position. The drag area is worked out from them later,
so correcting a weight never fetches the recording again. The values live in analysis_rules.py.
"""
from bisect import bisect_left, bisect_right
from math import cos, hypot, radians, sqrt

from . import analysis_rules as rules
from .best_efforts import MAX_SAMPLE_GAP, _number, pause_check
from .race_pacing import DRIVETRAIN_EFFICIENCY, GRAVITY, air_density
from .ride_conditions import TEMPERATURE_RANGE

STEP_M = 25                # the track is compared every this many metres
SAME_ROAD_M = 30           # the two directions of one road, GPS error included, lie within this distance
LOOK_M = 100               # how far each side of a turn the road is checked
REVERSED = -0.9            # cosine between the directions into and out of a turn: at most this
ENDS_SECONDS = 3           # speed and altitude at a pass's ends are averaged over this long
STANDARD_KELVIN = 288.15   # the temperature race_pacing.air_density assumes
FREEZING_KELVIN = 273.15
METRES_PER_DEGREE = 111_320


def _track(samples):
    """(distances, seconds, x, y) of the samples with a position and a distance that moves on, in metres from the first."""
    distances, seconds, xs, ys = [], [], [], []
    origin = None
    for second, metres, _, _, _, point, _ in samples:
        if point is None or not _number(metres) or distances and metres <= distances[-1]:
            continue
        if origin is None:
            origin = point, METRES_PER_DEGREE * cos(radians(point[0]))
        distances.append(metres)
        seconds.append(second)
        xs.append((point[1] - origin[0][1]) * origin[1])
        ys.append((point[0] - origin[0][0]) * METRES_PER_DEGREE)
    return distances, seconds, xs, ys


def _at(distances, values, metres):
    """`values` at a distance, read between the two samples around it."""
    index = min(max(bisect_left(distances, metres), 1), len(distances) - 1)
    before, after = distances[index - 1], distances[index]
    share = min(1.0, max(0.0, (metres - before) / (after - before)))
    return values[index - 1] + share * (values[index] - values[index - 1])


def _turns(points):
    """Indexes of `points` (one every STEP_M) where the rider turned round and rode back along the same road."""
    look = LOOK_M // STEP_M
    found, group = [], []

    def close():
        if group:
            found.append(min(group)[1])
            group.clear()

    for index in range(2 * look, len(points) - 2 * look):
        (ax, ay), (bx, by) = points[index - 2 * look], points[index - look]
        (cx, cy), (dx, dy) = points[index + look], points[index + 2 * look]
        lengths = hypot(bx - ax, by - ay) * hypot(dx - cx, dy - cy)
        apart = max(hypot(cx - bx, cy - by), hypot(dx - ax, dy - ay))
        if (lengths and apart <= SAME_ROAD_M
                and ((bx - ax) * (dx - cx) + (by - ay) * (dy - cy)) / lengths <= REVERSED):
            group.append((apart, index))
        else:
            close()
    close()
    return found


def _shared_road(points, turn, first, last):
    """[(index out, index back)] of the same places either side of a turn, nearest the turn first, for as long as the two
    ways stay on one road. The way back is matched by position, so the two ways may differ a little in recorded length."""
    pairs, back = [], turn
    for out in range(turn - 1, first - 1, -1):
        x, y = points[out]
        choices = range(back, min(back + 4, last + 1))
        if not choices:
            break
        apart, nearest = min((hypot(points[index][0] - x, points[index][1] - y), index) for index in choices)
        if apart > SAME_ROAD_M:
            break
        back = nearest
        pairs.append((out, back))
    return pairs


def _pass(samples, times, start, end, paused):
    """The sums one pass needs, or the reason it can't be used."""
    rows = samples[bisect_left(times, start):bisect_right(times, end)]
    if len(rows) < 2:
        return 'gaps'
    seconds = metres = joules = square = cube = coasting = 0.0
    slowest = None
    heights, temperatures = [], []
    for (since, _, watts, speed, altitude, _, temperature), row in zip(rows, rows[1:]):
        held = row[0] - since
        if held <= 0:
            continue
        if held > MAX_SAMPLE_GAP or paused(since, row[0]) or not (_number(watts) and _number(speed)):
            return 'gaps'
        seconds += held
        metres += speed * held
        square += speed ** 2 * held
        cube += speed ** 3 * held
        joules += watts * held
        coasting += held if watts == 0 else 0
        slowest = speed if slowest is None else min(slowest, speed)
        if type(altitude) in (int, float):
            heights.append((since, altitude))
        if type(temperature) in (int, float) and TEMPERATURE_RANGE[0] <= temperature <= TEMPERATURE_RANGE[1]:
            temperatures.append(temperature)
    if not metres:
        return 'gaps'
    average = metres / seconds
    if average * 3.6 < rules.DRAG_MIN_SPEED_KMH:
        return 'slow'
    if coasting > rules.DRAG_MAX_COASTING_SHARE * seconds or slowest < rules.DRAG_SLOWEST_SHARE * average:
        return 'uneven'

    def ends(values):
        first = [value for second, value in values if second <= values[0][0] + ENDS_SECONDS]
        last = [value for second, value in values if second >= values[-1][0] - ENDS_SECONDS]
        return sum(first) / len(first), sum(last) / len(last)

    entry, leaving = ends([(row[0], row[3]) for row in rows if _number(row[3])])
    low_high = ends(heights) if heights else None
    return {'seconds': round(seconds, 1), 'metres': round(metres, 1), 'joules': round(joules),
            'square': round(square, 1), 'cube': round(cube, 1), 'speed_change': round(leaving ** 2 - entry ** 2, 3),
            'rise': round(low_high[1] - low_high[0], 2) if low_high else None,
            'altitude': round(sum(height for _, height in heights) / len(heights), 1) if heights else None,
            'temperature': round(sum(temperatures) / len(temperatures), 1) if temperatures else None}


def drag_runs(samples, pauses=()):
    """The out-and-back pairs in a ride, in order, from (second, metres, watts, m/s, altitude, [lat, lng], °C) samples.

    Each is {'start_seconds', 'end_seconds', 'problem', 'out', 'back'}: 'problem' is None and the passes hold their sums, or
    it says why the pair can't be used and there are no passes. No pass belongs to two usable pairs."""
    distances, seconds, xs, ys = _track(samples)
    if len(distances) < 2:
        return []
    start = distances[0]
    points = [(_at(distances, xs, start + step * STEP_M), _at(distances, ys, start + step * STEP_M))
              for step in range(int((distances[-1] - start) // STEP_M) + 1)]
    turns = _turns(points)
    times = [sample[0] for sample in samples]
    paused = pause_check(pauses)
    clear = rules.DRAG_TURN_METRES // STEP_M
    runs, used = [], 0
    for number, turn in enumerate(turns):
        before = turns[number - 1] if number else 0
        after = turns[number + 1] if number + 1 < len(turns) else len(points) - 1
        shared = _shared_road(points, turn, max(before, used), after)
        # The rider changes speed at the turn, and where the shared road ends: at another turn, a stop or a junction.
        shared = [(out, back) for out, back in shared if turn - out >= clear and back - turn >= clear
                  and out - shared[-1][0] >= clear and shared[-1][1] - back >= clear]
        shared = [pair for pair in shared if (shared[0][0] - pair[0]) * STEP_M <= rules.DRAG_MAX_PASS_METRES]
        if len(shared) < 2 or (shared[0][0] - shared[-1][0]) * STEP_M < rules.DRAG_MIN_PASS_METRES:
            continue   # an ordinary turn, not a test
        (near_out, near_back), (far_out, far_back) = shared[0], shared[-1]
        out_from, out_to, back_from, back_to = (
            _at(distances, seconds, start + index * STEP_M) for index in (far_out, near_out, near_back, far_back))
        out, back = _pass(samples, times, out_from, out_to, paused), _pass(samples, times, back_from, back_to, paused)
        problem = next((result for result in (out, back) if isinstance(result, str)), None)
        if problem is None and back_from - out_to > rules.DRAG_MAX_TURN_SECONDS:
            problem = 'long_stop'
        if problem is None and (out['rise'] is None or back['rise'] is None):
            problem = 'no_altitude'
        if problem is None and abs(out['rise'] - back['rise']) / (out['metres'] + back['metres']) * 100 > rules.DRAG_MAX_GRADE_PCT:
            problem = 'hilly'
        runs.append({'start_seconds': round(out_from), 'end_seconds': round(back_to), 'problem': problem,
                     **({} if problem else {'out': out, 'back': back})})
        if problem is None:
            used = far_back
    return runs


def run_density(run):
    """Air density (kg/m³) on a pair of passes from its altitude and, when recorded, its temperature."""
    passes = run['out'], run['back']
    density = air_density(sum(item['altitude'] for item in passes) / 2)
    temperatures = [item['temperature'] for item in passes if item['temperature'] is not None]
    if not temperatures:
        return density
    return density * STANDARD_KELVIN / (FREEZING_KELVIN + sum(temperatures) / len(temperatures))


def drag_area(run, mass_kg, crr):
    """{'cda', 'wind_ms', 'problem'} for a usable pair: the drag area (m²) and the wind along the road (m/s, positive
    against the rider on the way out), or the problem that leaves no trustworthy answer."""
    out, back = run['out'], run['back']
    rise = (out['rise'] - back['rise']) / 2   # the same road both ways, so altimeter drift between the passes cancels

    def air_work(item, climbed):
        """The work done against the air: what's left of the pedalling after tyres, slope and change of speed."""
        return (item['joules'] * DRIVETRAIN_EFFICIENCY
                - mass_kg * (GRAVITY * (crr * item['metres'] + climbed) + item['speed_change'] / 2))

    first, second = air_work(out, rise), air_work(back, -rise)
    if first <= 0 or second <= 0:
        return {'cda': None, 'wind_ms': None, 'problem': 'impossible'}
    # Air work = k x (cube ± 2 x wind x square + wind² x metres) for each pass. Dividing one by the other removes k and
    # leaves a quadratic in the wind; the root nearer zero is the real one (the other has the wind outrunning the rider).
    a = first * back['metres'] - second * out['metres']
    b = -2 * (first * back['square'] + second * out['square'])
    c = first * back['cube'] - second * out['cube']
    inside = b * b - 4 * a * c
    if inside < 0:
        return {'cda': None, 'wind_ms': None, 'problem': 'impossible'}
    wind = 2 * c / (-b + sqrt(inside))   # b is always negative
    pushed = out['cube'] + 2 * wind * out['square'] + wind ** 2 * out['metres']
    cda = 2 * first / (run_density(run) * pushed)
    windy = abs(wind) > rules.DRAG_MAX_WIND_MS
    return {'cda': None if windy else cda, 'wind_ms': wind, 'problem': 'windy' if windy else None}
