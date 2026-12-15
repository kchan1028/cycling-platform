"""Compare a saved pacing plan with time and power along its GPX course."""
from bisect import bisect_right
from itertools import pairwise, product
from math import cos, dist, floor, radians, sin

from .best_efforts import MAX_SAMPLE_GAP, pause_check
from .race_course import EARTH_RADIUS_M

MATCH_METRES = 50
GPS_GAP_SECONDS = 15
MAX_SPEED_MPS = 32
CELL_METRES = 100
NEARBY_CELLS = tuple(product((-1, 0, 1), repeat=3))


def _xyz(lat, lon):
    lat, lon = radians(lat), radians(lon)
    r = EARTH_RADIUS_M * cos(lat)
    return r * cos(lon), r * sin(lon), EARTH_RADIUS_M * sin(lat)


def _cell(point):
    return tuple(floor(value / CELL_METRES) for value in point)


class CourseMatcher:
    def __init__(self, route):
        self.cells = {}
        for chain_id, chain in enumerate(route):
            for (start, *first), (end, *last) in pairwise(chain):
                a, b = _xyz(*first), _xyz(*last)
                if a == b:
                    continue
                direction = tuple(y - x for x, y in zip(a, b))
                length_squared = sum(value * value for value in direction)
                midpoint = tuple((x + y) / 2 for x, y in zip(a, b))
                cell = _cell(midpoint)
                self.cells.setdefault(cell, []).append((start, end, a, direction, length_squared, chain_id))

    def match(self, point, progress, advance):
        xyz = _xyz(*point)
        x, y, z = _cell(xyz)
        best = None
        for dx, dy, dz in NEARBY_CELLS:
            for start, end, origin, direction, length_squared, chain_id in self.cells.get((x + dx, y + dy, z + dz), ()):
                if progress is not None and (end < progress - MATCH_METRES or start > progress + advance):
                    continue
                offset = tuple(value - base for value, base in zip(xyz, origin))
                fraction = sum(delta * axis for delta, axis in zip(offset, direction)) / length_squared
                fraction = max(0.0, min(1.0, fraction))
                at = start + fraction * (end - start)
                if progress is not None and not progress - MATCH_METRES <= at <= progress + advance:
                    continue
                error = dist(offset, tuple(axis * fraction for axis in direction))
                if error <= MATCH_METRES:
                    # At overlapping laps and crossings, prefer the projection nearest the last
                    # position when the GPS errors are similar.
                    score = error + (0.12 * abs(at - progress) if progress is not None else 0)
                    candidate = (score, at, chain_id)
                    if best is None or candidate < best:
                        best = candidate
        return best[1:] if best else None


def review_pacing(snapshot, samples, pauses, *, measured_power):
    """Take (time, GPS position, watts) readings. Keep missed coverage separate from time and power."""
    rows = [{**section, 'route_coverage_pct': 0, 'time_recorded_s': 0.0,
             'power_recorded_s': 0.0, 'work': 0.0, 'timeline_start_s': None,
             'timeline_end_s': None} for section in snapshot['sections']]
    ends = [row['end_m'] for row in rows]
    status = 'no_course_route' if not snapshot['route'] else 'no_gps'
    off_course = False
    if ends and snapshot['route'] and any(point for _, point, _ in samples):
        status = 'no_match'
        matcher = CourseMatcher(snapshot['route'])
        paused = pause_check(pauses)
        progress, last_match, previous = None, None, None
        covered_end = 0.0
        for second, point, watts in samples:
            advance = (second - last_match) * MAX_SPEED_MPS + MATCH_METRES if last_match is not None else 0
            match = matcher.match(point, progress, advance) if point is not None else None
            if match is None:
                off_course |= point is not None and progress is not None and 0 < progress < ends[-1] - 1
                previous = None
                continue
            at, chain_id = match
            progress = at if progress is None else max(progress, at)
            last_match = second
            if previous is not None:
                left_time, left_at, left_chain, left_watts = previous
                span = second - left_time
                if (chain_id == left_chain and 0 < span <= GPS_GAP_SECONDS and
                        -5 <= at - left_at <= MAX_SPEED_MPS * span):
                    covered_end = _add_span(rows, ends, covered_end, left_time, second, left_at, at,
                                            left_watts if measured_power and span <= MAX_SAMPLE_GAP and
                                            not paused(left_time, second) else None)
            previous = second, at, chain_id, watts
        if covered_end:
            status = 'matched'

    for row in rows:
        row['route_coverage_pct'] = min(100, round(100 * row['route_coverage_pct'] /
                                                  max(1, row['end_m'] - row['start_m'])))
        power_seconds = row['power_recorded_s']
        row['power_recorded_s'] = round(power_seconds, 1)
        row['power_recorded_w'] = round(row.pop('work') / power_seconds) if power_seconds else None
        row['time_recorded_s'] = round(row['time_recorded_s'], 1) if row['time_recorded_s'] else None
    return {'status': status, 'off_course': off_course, 'sections': rows}


def _add_span(rows, ends, covered_end, start_time, end_time, start, end, watts):
    first = max(start, covered_end)
    if end <= first:
        # Keep stops on course in the recorded time, without counting the same distance twice.
        if 0 < covered_end < ends[-1] and abs(start - covered_end) <= 5 and abs(end - covered_end) <= 5:
            index = bisect_right(ends, covered_end)
            _add_recording(rows[index], start_time, end_time, 0, watts)
        return covered_end

    for index in range(bisect_right(ends, first), len(rows)):
        row = rows[index]
        left, right = max(first, row['start_m']), min(end, row['end_m'])
        if left >= right:
            break
        span = (end_time - start_time) / (end - start)
        _add_recording(row, start_time + (left - start) * span, start_time + (right - start) * span,
                       right - left, watts)
    return max(covered_end, min(end, ends[-1]))


def _add_recording(row, start, end, distance, watts):
    seconds = end - start
    row['route_coverage_pct'] += distance
    row['time_recorded_s'] += seconds
    if watts is not None:
        row['power_recorded_s'] += seconds
        row['work'] += watts * seconds
    if row['timeline_start_s'] is None:
        row['timeline_start_s'] = round(start, 2)
    row['timeline_end_s'] = round(end, 2)
