"""A rider's drag area (CdA) from an out-and-back test: the same stretch of road ridden both ways.

One pass can't tell drag from wind or a slight slope. Two passes in opposite directions can: the slope cancels, and a
steady wind along the road helps one pass as it holds back the other, so both the wind and the drag area can be solved.

Each pair of passes is found when the ride's own page is opened, and saved under best_efforts['drag_runs'] as sums that
don't depend on the rider's weight, tyres or bike, and without any position. The drag area is worked out from them later,
so correcting a weight never fetches the recording again. The values live in analysis_rules.py.
"""
from bisect import bisect_left, bisect_right
from math import ceil, cos, hypot, radians, sqrt
from statistics import median

from . import analysis_rules as rules
from .best_efforts import MAX_SAMPLE_GAP, _number, pause_check
from .power_at_heart_rate import ride_setting
from .race_pacing import DRIVETRAIN_EFFICIENCY, GRAVITY, air_density
from .ride_conditions import ALTITUDE_RANGE, TEMPERATURE_RANGE

STEP_M = 25                # the track is compared every this many metres
SAME_ROAD_M = 30           # the two directions of one road, GPS error included, lie within this distance
LOOK_M = 100               # a stretch long enough to tell the rider's direction from GPS error, or a stray from leaving
TURN_LOOK_M = 50           # a turn compares two stretches this long each side: any leg _shared_road can't absorb is seen
BEND_M = 50                # how straight a road is, is measured in hops this long
REVERSED = -0.9            # cosine between the directions into and out of a turn: at most this
ENDS_SECONDS = 3           # speed and altitude at a pass's ends are read over this long each side of the end
STANDARD_KELVIN = 288.15   # the temperature race_pacing.air_density assumes
FREEZING_KELVIN = 273.15
METRES_PER_DEGREE = 111_320
MAX_SPEED_MS = 40          # a faster speed, or distance that grows faster, is a sensor error
MAX_WATTS = 2500           # so is more power than this
CDA_RANGE = (0.1, 1.0)     # no rider is outside this (m²), so an answer that is comes from wrong data
MAX_TRACK_METRES = 1_000_000   # no ride is longer: bounds the memory a corrupt recording can use
SAME_LENGTH_SHARE = 0.05   # the lengths of both passes, by speed, GPS and recorded distance, may differ by this much
ATTEMPT_SHARE = 0.5        # a short pass in a test is mentioned from this share of the shortest usable one
SPIKE = 3                  # an altitude (m) or speed (m/s) this far above or below both readings beside it is false
WATTS_SPIKE = 500          # so is power this far above both
STOPPED_MS = 1             # slower than this is standing at the turn, not riding through it


def can_test_drag(ride):
    """Whether the ride's power is what pushed it through the air: not indoors, not on an e-bike (its motor's share isn't
    recorded), and not estimated power, which was itself worked out from an assumed drag."""
    return (ride_setting(ride) == 'outdoor' and ride.avg_power_source != 'estimated'
            and ride.sport_type not in ('EBikeRide', 'EMountainBikeRide'))


def _track(samples):
    """((distances, seconds, x, y), placed): the samples with a position and a distance that moves on, in metres from the
    first, and the seconds the rider's place is known at, which are those and any standing still.
    A distance that jumps or goes back adds nothing, and the ride carries on from there."""
    distances, seconds, xs, ys, placed = [], [], [], [], []
    origin, last, travelled, place = None, None, 0.0, None
    for second, metres, _, speed, _, point, _ in samples:
        if point is None or not _number(metres):
            continue
        if _number(speed) and speed < STOPPED_MS:
            placed.append(second)
        if origin is None:
            origin = point, METRES_PER_DEGREE * cos(radians(point[0]))
        else:
            step, held = metres - last[1], second - last[0]
            if step == 0:   # standing still, or the distance has frozen: it catches up over all of that time
                continue
            last = second, metres
            if not 0 < step <= MAX_SPEED_MS * held:
                continue
            travelled += step
            if travelled > MAX_TRACK_METRES:
                break
        last = second, metres
        if point == place:   # the GPS has frozen: the rider moved on
            continue
        place = point
        distances.append(travelled)
        seconds.append(second)
        xs.append((point[1] - origin[0][1]) * origin[1])
        ys.append((point[0] - origin[0][0]) * METRES_PER_DEGREE)
    return _with_hidden_turns(distances, seconds, xs, ys), sorted({*placed, *seconds})


def _with_hidden_turns(distances, seconds, xs, ys):
    """The track with a point added where the rider must have turned round while no position was recorded: they came back
    along the road they left on, further than the gap is wide. Missing that turn would shift every later pair by a pass."""
    added = []
    for index in range(1, len(distances)):
        gone = distances[index] - distances[index - 1]
        if gone <= LOOK_M:
            continue
        before = max(0, bisect_right(distances, distances[index - 1] - LOOK_M) - 1)
        after = min(len(distances) - 1, bisect_left(distances, distances[index] + LOOK_M))
        inward = xs[index - 1] - xs[before], ys[index - 1] - ys[before]
        outward = xs[after] - xs[index], ys[after] - ys[index]
        lengths = hypot(*inward) * hypot(*outward)
        if not lengths or (inward[0] * outward[0] + inward[1] * outward[1]) / lengths > REVERSED:
            continue
        way = inward[0] / hypot(*inward), inward[1] / hypot(*inward)
        across = xs[index] - xs[index - 1], ys[index] - ys[index - 1]
        ahead = across[0] * way[0] + across[1] * way[1]
        beyond = (gone + ahead) / 2   # out this far, then back to where the position returns
        if abs(across[0] * way[1] - across[1] * way[0]) <= SAME_ROAD_M and 0 < beyond < gone:
            added.append((distances[index - 1] + beyond,
                          seconds[index - 1] + (seconds[index] - seconds[index - 1]) * beyond / gone,
                          xs[index - 1] + way[0] * beyond, ys[index - 1] + way[1] * beyond))
    if not added:
        return distances, seconds, xs, ys
    return tuple(list(column) for column in zip(*sorted([*zip(distances, seconds, xs, ys), *added])))


def _at(distances, values, metres):
    """`values` at a distance (or at a moment, given seconds), read between the two samples around it."""
    index = min(max(bisect_left(distances, metres), 1), len(distances) - 1)
    before, after = distances[index - 1], distances[index]
    if before == after:   # two samples in the same second
        return values[index]
    share = min(1.0, max(0.0, (metres - before) / (after - before)))
    return values[index - 1] + share * (values[index] - values[index - 1])


def _turns(points):
    """Indexes of `points` (one every STEP_M) where the rider turned round and rode back along the same road."""
    look = TURN_LOOK_M // STEP_M
    # Loose, as a missed turn would shift every later pair: GPS error adds to a wide road, and a turn half way between two
    # points puts the places compared further apart. _shared_road then checks that it is one road.
    limit = 2 * SAME_ROAD_M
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
        if (lengths and apart <= limit
                and ((bx - ax) * (dx - cx) + (by - ay) * (dy - cy)) / lengths <= REVERSED):
            group.append((apart, index))
        else:
            close()
    close()
    return found


def _shared_road(points, turn, first, last):
    """[(index out, index back)] of the same places either side of a turn, nearest the turn first, for as long as the two
    ways stay on one road: a stray of under LOOK_M is GPS error. The way back is matched by position, so the two ways may
    differ a little in recorded length."""
    limit = hypot(SAME_ROAD_M, STEP_M / 2)   # the nearest point may be half a step further along
    pairs, back, strays = [], turn, 0
    for out in range(turn - 1, first - 1, -1):
        x, y = points[out]
        choices = range(back, min(back + 4, last + 1))
        if not choices:
            break
        apart, nearest = min((hypot(points[index][0] - x, points[index][1] - y), index) for index in choices)
        strays = strays + 1 if apart > limit else 0
        back = nearest
        pairs.append((out, back))
        if strays * STEP_M >= LOOK_M:
            break
    return pairs[:len(pairs) - strays]


def _gps_metres(place, first, last, hop_metres=LOOK_M):
    """The length of the track between two points, in hops long enough for GPS error to add little."""
    hop = hop_metres / STEP_M
    stops = [place(first + hop * count) for count in range(ceil((last - first) / hop))] + [place(last)]
    return sum(hypot(bx - ax, by - ay) for (ax, ay), (bx, by) in zip(stops, stops[1:]))


def _over(value, limit):
    """Whether a value is past a limit by more than rounding adds, so one exactly at the limit is allowed."""
    return value > limit + 1e-6 * abs(limit)


def _straight(place, first, last):
    """Whether a pass runs straight enough for one wind along the road: where it bends, the wind changes with the heading.
    Shorter hops see a bend that swings out and back within 100 m, and are as short as GPS error allows. The recorded distance
    isn't used: a wheel sensor reading a little high would make every straight road look bent."""
    (ax, ay), (bx, by) = place(first), place(last)
    return not _over(rules.DRAG_MIN_STRAIGHT_SHARE * _gps_metres(place, first, last, BEND_M), hypot(bx - ax, by - ay))


def _same_length(*lengths):
    return not _over(max(lengths) - min(lengths), SAME_LENGTH_SHARE * max(lengths))


def _within(value, limits):
    return type(value) in (int, float) and limits[0] <= value <= limits[1]


def _reading(samples, times, moment, column, limits):
    """A reading at a moment: the median of the seconds evenly around it, so a steady climb isn't measured short and one
    false reading is ignored. None without a believable reading close by on both sides."""
    near = 3 * MAX_SAMPLE_GAP   # wide enough for a spike's neighbours in a slow recording
    rows = samples[bisect_left(times, moment - near):bisect_right(times, moment + near)]
    rows = [(row[0], row[column]) for row in rows if _within(row[column], limits)]
    rows = [row for before, row, after in zip([None, *rows], rows, [*rows[1:], None])
            if before is None or after is None
            or min(before[1], after[1]) - row[1] <= SPIKE and row[1] - max(before[1], after[1]) <= SPIKE]
    rows = [row for row in rows if abs(row[0] - moment) <= 2 * MAX_SAMPLE_GAP]
    if not rows or not rows[0][0] <= moment <= rows[-1][0]:
        return None
    if len(rows) == 1:
        return rows[0][1]
    seconds, values = zip(*rows)
    reach = min(ENDS_SECONDS, moment - seconds[0], seconds[-1] - moment)
    return median(_at(seconds, values, moment + reach * step / ENDS_SECONDS)
                  for step in range(-ENDS_SECONDS, ENDS_SECONDS + 1))


def _without_peaks(samples):
    """The samples with an isolated false peak in power or speed replaced by the readings beside it: speed counts cubed, so
    one would change the answer. A dip stays, as it may be real braking; the pass is then too uneven to use."""
    cleaned = [*samples]
    for index in range(1, len(samples) - 1):
        row = [*samples[index]]
        for column, limit, spike in ((2, MAX_WATTS, WATTS_SPIKE), (3, MAX_SPEED_MS, SPIKE)):
            before, value, after = (samples[place][column] for place in (index - 1, index, index + 1))
            if all(_within(item, (0, limit)) for item in (before, value, after)) and value - max(before, after) > spike:
                row[column] = (before + after) / 2
        if row != [*samples[index]]:
            cleaned[index] = tuple(row)
    return cleaned


def _pass(samples, times, start, end, paused):
    """The sums one pass needs, or the reason it can't be used."""
    # From the last sample before the pass to the first after it, so a gap across either end is seen.
    rows = samples[max(0, bisect_right(times, start) - 1):bisect_left(times, end) + 1]
    if len(rows) < 2:
        return 'gaps'
    seconds = metres = joules = square = cube = coasting = 0.0
    slowest = fastest = None
    heights, temperatures = [], []
    for (since, _, watts, speed, altitude, _, temperature), row in zip(rows, rows[1:]):
        held = row[0] - since
        if held <= 0:
            continue
        if held > MAX_SAMPLE_GAP or paused(since, row[0]):
            return 'gaps'
        if not (_within(watts, (0, MAX_WATTS)) and _within(speed, (0, MAX_SPEED_MS))):
            return 'gaps'
        held = min(row[0], end) - max(since, start)   # only the part of it inside the pass
        if held <= 0:
            continue
        seconds += held
        metres += speed * held
        square += speed ** 2 * held
        cube += speed ** 3 * held
        joules += watts * held
        coasting += held if watts == 0 else 0
        slowest = speed if slowest is None else min(slowest, speed)
        fastest = speed if fastest is None else max(fastest, speed)
        if _within(altitude, ALTITUDE_RANGE):
            heights.append(altitude)
        if _within(temperature, TEMPERATURE_RANGE):
            temperatures.append(temperature)
    if not metres:
        return 'gaps'
    average = metres / seconds
    if _over(rules.DRAG_MIN_SPEED_KMH, average * 3.6):
        return 'slow'
    if (_over(coasting, rules.DRAG_MAX_COASTING_SHARE * seconds) or _over(rules.DRAG_SLOWEST_SHARE * average, slowest)
            or _over(rules.DRAG_SLOWEST_SHARE * fastest, average)):
        return 'uneven'

    first_speed, last_speed = (_reading(samples, times, moment, 3, (0, MAX_SPEED_MS)) for moment in (start, end))
    if first_speed is None or last_speed is None:
        return 'gaps'
    bottom, top = (_reading(samples, times, moment, 4, ALTITUDE_RANGE) for moment in (start, end))
    rise = top - bottom if heights and None not in (bottom, top) else None
    return {'seconds': round(seconds, 1), 'metres': round(metres, 1), 'joules': round(joules),
            'square': round(square, 1), 'cube': round(cube, 1), 'speed_change': round(last_speed ** 2 - first_speed ** 2, 3),
            'rise': None if rise is None else round(rise, 2),
            'altitude': round(sum(heights) / len(heights), 1) if heights else None,
            'temperature': round(sum(temperatures) / len(temperatures), 1) if temperatures else None}


def _placed_throughout(placed, start, end):
    """Whether the rider's place was recorded all through a pass. `placed`: the seconds it is known at
    (_track); the ones just outside the pass count, so a dropout across either end is measured whole."""
    first, last = bisect_right(placed, start) - 1, bisect_left(placed, end)
    return first >= 0 and last < len(placed) and all(
        after - before <= MAX_SAMPLE_GAP for before, after in zip(placed[first:last], placed[first + 1:last + 1]))


def _stopped_seconds(samples, times, start, end, pauses, usual):
    """How long the rider stood still between two moments: paused, or not getting any further. A gap in the recording counts
    as standing too, less the time it took to ride how far they got, up to the `usual` seconds between two samples."""
    rows = samples[max(0, bisect_right(times, start) - 1):bisect_left(times, end) + 1]
    stood = 0
    for before, row in zip(rows, rows[1:]):
        since, until = max(before[0], start), min(row[0], end)
        held = until - since
        if held <= 0:
            continue
        # `pauses` are in order and never overlap, so the ones within reach are found without reading them all.
        near = pauses[bisect_right(pauses, since, key=lambda pause: pause[1]):bisect_left(pauses, until, key=lambda pause: pause[0])]
        paused = sum(min(restart, until) - max(stop, since) for stop, restart in near)
        moved = row[1] - before[1] if _number(before[1]) and _number(row[1]) else 0
        speed = before[3] if _number(before[3]) else 0
        if row[0] - before[0] > MAX_SAMPLE_GAP:
            still = held - min(usual, max(0, moved) / max(speed, STOPPED_MS))
        else:
            # Some devices hold the last speed through a stop, so the distance has to move on as well.
            still = held if speed < STOPPED_MS or moved < STOPPED_MS * (row[0] - before[0]) / 2 else 0
        stood += max(paused, still)
    return stood


def _exact_turn(track, points, turn):
    """Where a turn is between two points: the recorded place near it that is farthest from the road leading there and back,
    as an index of `points` with a fraction."""
    distances, _, xs, ys = track
    look = LOOK_M // STEP_M
    (ax, ay), (bx, by) = points[max(0, turn - look)], points[min(len(points) - 1, turn + look)]
    x, y = (ax + bx) / 2, (ay + by) / 2
    near = range(bisect_left(distances, (turn - 2) * STEP_M), bisect_right(distances, (turn + 2) * STEP_M))
    farthest = max(near, key=lambda index: hypot(xs[index] - x, ys[index] - y), default=None)
    return float(turn) if farthest is None else distances[farthest] / STEP_M


def _test_road(points, place, turn, first, last):
    """The road ridden both ways at a turn, as ((far, near) of the way out, (near, far) of the way back, (where the shared
    road starts, where it ends)) in indexes of `points`, with fractions so that no road is lost to their spacing; None
    without one. `place` gives the position at an index. It may be too short to use (_too_short)."""
    if first >= turn:
        return None
    shared = _shared_road(points, round(turn), ceil(first), int(last))
    if not shared:
        return None

    def apart(one, other):
        (ax, ay), (bx, by) = place(one), place(other)
        return hypot(ax - bx, ay - by)

    def closest(index, low, high, other):
        """The index near this one, between the limits, where the track comes closest to another place."""
        return min((min(high, max(low, index + tenth / 10)) for tenth in range(-20, 21)), key=lambda choice: apart(choice, other))

    # Either way may be the one that ends the shared road, and where the track itself ends is known exactly.
    start, end = shared[-1]
    ends = [(start, closest(end, turn, last, start))]
    if start - first < 2:
        ends.append((first, closest(end, turn, last, first)))
    if last - end < 2:
        ends.append((closest(start, first, turn, last), last))
    nearest = min(apart(*pair) for pair in ends)
    road_start, road_end = max((pair for pair in ends if apart(*pair) <= nearest + STEP_M / 10), key=lambda pair: pair[1] - pair[0])
    # The rider changes speed at the turn, and where the shared road ends: at another turn, a stop or a junction.
    clear, longest = rules.DRAG_TURN_METRES / STEP_M, rules.DRAG_MAX_PASS_METRES / STEP_M
    out, back = turn - road_start - 2 * clear, road_end - turn - 2 * clear
    if min(out, back) <= 0:   # nothing is left between the ends
        return (road_start, turn), (turn, road_end), (road_start, road_end)
    # Both ways are measured: the way back can be recorded shorter or longer than the way out. The limits choose the road
    # by its recorded distance. The length ridden at the recorded speeds is only checked to agree with it (SAME_LENGTH_SHARE):
    # held to the limits as well, it would refuse every long road whose speeds add up to a metre more.
    kept = min(1, longest / max(out, back))
    return ((turn - clear - out * kept, turn - clear), (turn + clear, turn + clear + back * kept), (road_start, road_end))


def _too_short(road):
    return round(min(end - start for start, end in road[:2]) * STEP_M, 1) < rules.DRAG_MIN_PASS_METRES


def drag_runs(samples, pauses=()):
    """The out-and-back pairs in a ride, in order, from (second, metres, watts, m/s, altitude, [lat, lng], °C) samples.

    Each is {'start_seconds', 'end_seconds', 'problem', 'out', 'back'}: 'problem' is None and the passes hold their sums, or
    it says why the pair can't be used and there are no passes. Passes are paired in the order they were ridden."""
    track, placed = _track(samples)
    distances, seconds, xs, ys = track
    if len(distances) < 2:
        return []

    def place(index):
        """The position at an index of `points`, which may have a fraction."""
        return _at(distances, xs, index * STEP_M), _at(distances, ys, index * STEP_M)

    points = [place(step) for step in range(int(distances[-1] // STEP_M) + 1)]
    turns = sorted({_exact_turn(track, points, turn) for turn in _turns(points)})
    samples = _without_peaks(samples)
    times = [sample[0] for sample in samples]
    usual = median(after - before for before, after in zip(times, times[1:]))
    pauses = sorted(pauses)
    paused = pause_check(pauses)

    def between(number):
        """The points a turn's road can use: from the turn before it to the turn after it."""
        return turns[number - 1] if number else 0, turns[number + 1] if number + 1 < len(turns) else distances[-1] / STEP_M

    def measured(road):
        """When a pass (its two indexes of `points`) was ridden, and its sums or problem."""
        start, end = (_at(distances, seconds, index * STEP_M) for index in road)
        return start, end, _pass(samples, times, start, end, paused)

    whole = [_test_road(points, place, turn, *between(number)) for number, turn in enumerate(turns)]

    def joined(number):
        """Whether the whole way back from a turn is retraced after the next one, so both turns belong to one test."""
        return bool(0 <= number < len(turns) - 1 and whole[number] and whole[number + 1]
                    and whole[number + 1][2][0] <= whole[number][2][1])

    def chain(number):
        """The roads of this turn and those joined to it one after another: each has the next pass as its way back."""
        yield whole[number]
        while joined(number):
            number += 1
            yield whole[number]

    def rode_to_the_start(number):
        """Whether a slow or short first pass was the ride to the start of a test, not a failed first pass of one. The passes
        after it tell: they pair up on their own after a ride to the start. The ride home, a last one like it, isn't
        counted."""
        after = [*chain(number)]
        home = _too_short(after[-1]) or measured(after[-1][1])[2] == 'slow'
        return (len(after) - home) % 2 == 0

    # Whether each turn, or one it is joined to, has a road long enough for a test.
    in_a_test = []
    while len(in_a_test) < len(turns):
        if whole[len(in_a_test)] is None:
            in_a_test.append(False)
        else:
            roads = [*chain(len(in_a_test))]
            in_a_test += [not all(map(_too_short, roads))] * len(roads)

    runs, used = [], 0
    for number, turn in enumerate(turns):
        before, after = between(number)
        road = _test_road(points, place, turn, max(before, used), after)
        if road is None or not in_a_test[number]:
            continue   # an ordinary turn, or a short stretch that isn't part of a test
        (far_out, near_out), (near_back, far_back), (road_start, road_end) = road
        out_from, out_to, out = measured((far_out, near_out))
        back_from, back_to, back = measured((near_back, far_back))
        short = _too_short(road)
        problem = 'short' if short else next((result for result in (out, back) if isinstance(result, str)), None)
        if problem is None and not (_placed_throughout(placed, out_from, out_to) and _placed_throughout(placed, back_from, back_to)):
            problem = 'gaps'
        # Both passes, each by its speeds, its GPS track and its recorded distance, all against each other: a wheel sensor set
        # to the wrong size is as wrong both ways, and the limits on a pass go by the recorded distance.
        if problem is None and not _same_length(*(
                length for item, start, end in ((out, far_out, near_out), (back, near_back, far_back))
                for length in (item['metres'], _gps_metres(place, start, end), (end - start) * STEP_M))):
            problem = 'lengths'
        if problem is None and not (_straight(place, far_out, near_out) and _straight(place, near_back, far_back)):
            problem = 'bends'
        if problem is None and _over(_stopped_seconds(samples, times, out_to, back_from, pauses, usual), rules.DRAG_MAX_TURN_SECONDS):
            problem = 'long_stop'
        if problem is None and (out['rise'] is None or back['rise'] is None):
            problem = 'no_altitude'
        if problem is None and _over(abs(out['rise'] - back['rise']) / (out['metres'] + back['metres']) * 100, rules.DRAG_MAX_GRADE_PCT):
            problem = 'hilly'
        # A turn after a few metres is only used up, not mentioned.
        if not short or min(turn - road_start, road_end - turn) * STEP_M >= ATTEMPT_SHARE * rules.DRAG_MIN_PASS_METRES:
            runs.append({'start_seconds': round(out_from), 'end_seconds': round(back_to), 'problem': problem,
                         **({} if problem else {'out': out, 'back': back})})
        # Both passes are spent even when they can't be used, or every later pair would join the back of one test to the
        # out of the next: all of the road, and the rest of the way back when the rider retraces it, as after overrunning
        # the start. A way back that leads elsewhere may be the first pass of another test. Only the ride to the start
        # of each test leaves its way back to be the first pass of a test.
        if joined(number - 1) or not (short or out == 'slow') or not rode_to_the_start(number):
            used = turns[number + 1] if joined(number) else road_end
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
    cda = 2 * first / (run_density(run) * pushed) if pushed > 0 else 0
    if _over(abs(wind), rules.DRAG_MAX_WIND_MS):
        return {'cda': None, 'wind_ms': wind, 'problem': 'windy'}
    if not CDA_RANGE[0] <= cda <= CDA_RANGE[1]:
        return {'cda': None, 'wind_ms': None, 'problem': 'impossible'}
    return {'cda': cda, 'wind_ms': wind, 'problem': None}
