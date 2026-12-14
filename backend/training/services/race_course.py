"""A race course's elevation profile from a GPX file, for pacing.

Only distance and elevation are kept: pacing needs the gradient, not where the course runs.
"""
from math import asin, cos, radians, sin, sqrt
from xml.etree import ElementTree

# The profile keeps one elevation every this many metres along the course.
COURSE_STEP_M = 50
# Elevation is averaged over this many neighbouring samples each side, so GPS noise doesn't
# read as short steep ramps.
SMOOTHING_SAMPLES = 2
MAX_GPX_BYTES = 10 * 1024 * 1024
MAX_POINTS = 200_000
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
    """(name, [(lat, lon, elevation_m), ...]) from GPX bytes: track points, else route points."""
    if len(data) > MAX_GPX_BYTES:
        raise CourseError('That file is larger than 10 MB.')
    head = data[:4096].upper()
    if b'<!DOCTYPE' in head or b'<!ENTITY' in head:
        # A GPX file never needs a document type; refusing it rules out entity tricks.
        raise CourseError('That file declares a document type, which GPX files don’t use.')
    try:
        root = ElementTree.fromstring(data)
    except ElementTree.ParseError as exc:
        raise CourseError('That file isn’t a readable GPX file.') from exc
    def local(element):
        return element.tag.rsplit('}', 1)[-1]

    if local(root) != 'gpx':
        raise CourseError('That file isn’t a GPX file.')

    name, points = '', []
    for kind in ('trkpt', 'rtept'):
        for element in root.iter():
            if local(element) == 'name' and not name and element.text:
                name = element.text.strip()[:120]
            if local(element) != kind:
                continue
            if len(points) >= MAX_POINTS:
                raise CourseError('That course has too many points to pace.')
            try:
                lat, lon = float(element.get('lat')), float(element.get('lon'))
            except (TypeError, ValueError):
                continue
            elevation = next((child.text for child in element if local(child) == 'ele'), None)
            try:
                points.append((lat, lon, float(elevation)))
            except (TypeError, ValueError):
                raise CourseError('Every point needs an elevation: export the course with elevation included.')
        if points:
            break
    if len(points) < 2:
        raise CourseError('That file has no track or route to pace.')
    return name, points


def course_profile(points):
    """{'profile': [[distance_m, elevation_m], ...] every COURSE_STEP_M, 'distance_m', 'climbing_m'}."""
    distances, total = [0.0], 0.0
    for previous, point in zip(points, points[1:]):
        total += _metres(previous[:2], point[:2])
        distances.append(total)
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
    if steps * COURSE_STEP_M < total:
        samples.append(points[-1][2])
    smoothed = []
    for i in range(len(samples)):
        window = samples[max(0, i - SMOOTHING_SAMPLES):i + SMOOTHING_SAMPLES + 1]
        smoothed.append(sum(window) / len(window))
    positions = [min(i * COURSE_STEP_M, total) for i in range(len(smoothed))]
    profile = [[round(at, 1), round(elevation, 1)] for at, elevation in zip(positions, smoothed)]
    climbing = sum(max(0.0, b[1] - a[1]) for a, b in zip(profile, profile[1:]))
    return {'profile': profile, 'distance_m': round(total, 1), 'climbing_m': round(climbing, 1)}
