"""Build an elevation profile and a bounded course route from a GPX file."""
from math import asin, cos, isfinite, radians, sin, sqrt

from .safe_xml import parse_untrusted_xml

# The profile keeps one elevation every this many metres along the course.
COURSE_STEP_M = 50
# Elevation is averaged over this many neighbouring samples each side, so GPS noise doesn't
# read as short steep ramps.
SMOOTHING_SAMPLES = 2
MAX_GPX_BYTES = 10 * 1024 * 1024
MAX_POINTS = 200_000
# Elements in the whole file, counted while streaming, before any tree is built: a small file of
# millions of tiny elements would otherwise exhaust memory.
MAX_ELEMENTS = 1_000_000
MAX_COURSE_M = 400_000
EARTH_RADIUS_M = 6_371_000


class CourseError(ValueError):
    """A file that can't be read as a course; the message says why, for the rider."""


def _metres(a, b):
    """Great-circle distance between two (lat, lon) points in metres (haversine)."""
    lat1, lon1, lat2, lon2 = map(radians, (*a, *b))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(sqrt(h))


def read_gpx(data):
    """(name, [(lat, lon, elevation_m, segment), ...]) from GPX bytes: track points, else route points.
    `segment` numbers each track segment (or route) in order, so a gap between them isn't counted as
    ridden distance."""
    if len(data) > MAX_GPX_BYTES:
        raise CourseError('That file is larger than 10 MB.')
    root = parse_untrusted_xml(data, MAX_ELEMENTS, CourseError, 'GPX',
                               too_many='That course has too many points to pace.')

    def local(element):
        return element.tag.rsplit('}', 1)[-1]

    if local(root) != 'gpx':
        raise CourseError('That file isn’t a GPX file.')

    name, points = '', []
    for kind, container in (('trkpt', 'trkseg'), ('rtept', 'rte')):
        for segment, group in enumerate(element for element in root.iter() if local(element) == container):
            for element in group:
                if local(element) != kind:
                    continue
                if len(points) >= MAX_POINTS:
                    raise CourseError('That course has too many points to pace.')
                try:
                    lat, lon = float(element.get('lat')), float(element.get('lon'))
                except (TypeError, ValueError):
                    continue
                if not (isfinite(lat) and isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
                    continue
                text = next((child.text for child in element if local(child) == 'ele'), None)
                try:
                    elevation = float(text)
                except (TypeError, ValueError):
                    elevation = None
                if elevation is None or not isfinite(elevation) or not -500 <= elevation <= 9000:
                    raise CourseError('Every point needs an elevation: export the course with elevation included.')
                points.append((lat, lon, elevation, segment))
        if points:
            break
    for element in root.iter():
        if local(element) == 'name' and element.text:
            name = element.text.strip()[:120]
            break
    if len(points) < 2:
        raise CourseError('That file has no track or route to pace.')
    return name, points


def course_profile(points):
    """{'profile': [[distance_m, elevation_m], ...] every COURSE_STEP_M, 'distance_m', 'climbing_m'}."""
    distances, total = [0.0], 0.0
    # Elevation carried across a gap between track segments: each later segment is shifted to start
    # where the one before ended, so the gap adds neither distance nor a false climb.
    shift, levels = 0.0, [points[0][2]]
    for previous, point in zip(points, points[1:]):
        if point[3] == previous[3]:
            total += _metres(previous[:2], point[:2])
        else:
            shift += previous[2] - point[2]
        distances.append(total)
        levels.append(point[2] + shift)
    points = [(lat, lon, level, segment) for (lat, lon, _, segment), level in zip(points, levels)]
    if total < COURSE_STEP_M:
        raise CourseError('That course is too short to pace.')
    if total > MAX_COURSE_M:
        raise CourseError('That course is longer than 400 km.')
    # Elevation at every step, interpolated between the recorded points.
    samples, index = [], 0
    steps = int(total // COURSE_STEP_M)
    for step in range(steps + 1):
        at = min(step * COURSE_STEP_M, total)
        while index < len(distances) - 2 and distances[index + 1] < at:
            index += 1
        start, end = distances[index], distances[index + 1]
        share = (at - start) / (end - start) if end > start else 0
        samples.append(points[index][2] + share * (points[index + 1][2] - points[index][2]))
    if total - steps * COURSE_STEP_M >= COURSE_STEP_M / 2:
        samples.append(points[-1][2])
    else:
        # The finish is under half a step past the last sample: it replaces that sample, so no step
        # is short enough for smoothing to turn into a false ramp.
        samples[-1] = points[-1][2]
    smoothed = []
    for i in range(len(samples)):
        window = samples[max(0, i - SMOOTHING_SAMPLES):i + SMOOTHING_SAMPLES + 1]
        smoothed.append(sum(window) / len(window))
    positions = [min(i * COURSE_STEP_M, total) for i in range(len(smoothed))]
    positions[-1] = total
    profile = [[round(at, 1), round(elevation, 1)] for at, elevation in zip(positions, smoothed)]
    climbing = sum(max(0.0, b[1] - a[1]) for a, b in zip(profile, profile[1:]))
    return {'profile': profile, 'distance_m': round(total, 1), 'climbing_m': round(climbing, 1)}


def course_route(points):
    """A bounded series of [course metres, latitude, longitude] for each GPX segment."""
    route, current = [], []
    distance = 0.0
    previous = None
    for index, point in enumerate(points):
        lat, lon, _, segment = point
        if previous is None or segment != previous[3]:
            current = [[distance, lat, lon]]
        else:
            start = distance
            distance += _metres(previous[:2], point[:2])
            next_sample = current[-1][0] + COURSE_STEP_M
            while next_sample < distance:
                share = (next_sample - start) / (distance - start)
                longitude_delta = (lon - previous[1] + 180) % 360 - 180
                current.append([next_sample, previous[0] + (lat - previous[0]) * share,
                                (previous[1] + longitude_delta * share + 180) % 360 - 180])
                next_sample += COURSE_STEP_M
        if index == len(points) - 1 or points[index + 1][3] != segment:
            if distance > current[-1][0]:
                current.append([distance, lat, lon])
                route.append(current)
        previous = point
    # Course distances already have a maximum of 400 km. This also bounds files
    # with unusually many disconnected GPX segments.
    return route if sum(map(len, route)) <= 20_000 else []
