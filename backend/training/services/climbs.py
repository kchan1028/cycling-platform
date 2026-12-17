"""Find climbs on outdoor rides and keep each ride's effort on them.

A climb is a continuous rise of at least MIN_DISTANCE_M, MIN_GAIN_M and MIN_GRADE percent, found from
distance and smoothed altitude. Efforts on different rides count for the same climb when the climbs start
and end within MATCH_RADIUS_M of each other and their lengths agree within MATCH_LENGTH_SHARE.
"""
from bisect import bisect_left, bisect_right
from math import asin, cos, isfinite, radians, sin, sqrt

from django.db import transaction

from training.models import Activity, Athlete, Climb, ClimbEffort
from training.models.climbs import sync_climb

from .ride_route import route_position
from .sensor_corrections import masked_listener, recording_key
from .trends import cycling_rides

MIN_DISTANCE_M = 500
MIN_GAIN_M = 30
MIN_GRADE = 3.0           # percent
MAX_DIP_M = 10            # a fall of more than this from the highest point so far ends the climb
MAX_FLAT_M = 500          # so does this much distance without rising above it
MAX_GAP_SECONDS = 30      # a longer gap between samples splits the recording
SMOOTHING_M = 100         # altitude is averaged over this much distance, centred on each sample
START_TOLERANCE_M = 1     # a climb starts where it last left its lowest altitude
MIN_POWER_SHARE = 0.8     # average power (or heart rate) only when it was recorded for this share of the climb
TRIM_M = 100            # a too-gentle rise is shortened this much at a time
MATCH_RADIUS_M = 100
MATCH_LENGTH_SHARE = 0.1
EARTH_RADIUS_M = 6_371_000


def _number(value):
    return type(value) in (int, float) and isfinite(value)


def _segments(samples):
    """Runs of complete samples (second, distance, altitude, lat, lng, watts, heart rate), split at a missing distance,
    altitude or position, a time gap over MAX_GAP_SECONDS, or distance going backwards."""
    segment = []
    for sample in samples:
        second, distance, altitude, lat, lng = sample[:5]
        complete = all(_number(value) for value in (second, distance, altitude, lat, lng))
        if segment and (not complete or not 0 <= second - segment[-1][0] <= MAX_GAP_SECONDS
                        or distance < segment[-1][1]):
            yield segment
            segment = []
        if complete:
            segment.append(sample)
    if segment:
        yield segment


def _smoothed(distances, altitudes):
    """Each altitude averaged over the samples within SMOOTHING_M / 2 of it by distance."""
    half = SMOOTHING_M / 2
    totals = [0.0]
    for altitude in altitudes:
        totals.append(totals[-1] + altitude)
    smoothed, low, high = [], 0, 0
    for index, distance in enumerate(distances):
        while distances[low] < distance - half:
            low += 1
        while high < len(distances) and distances[high] <= distance + half:
            high += 1
        smoothed.append((totals[high] - totals[low]) / (high - low))
    return smoothed


def _steepest_part(distances, altitudes, start, end):
    """(start, end) of the stretch that qualifies as a climb, or None. A rise too gentle overall loses
    TRIM_M at a time from its gentler end, so a steep climb after (or before) a long gentle drag is kept."""
    while True:
        distance = distances[end] - distances[start]
        gain = altitudes[end] - altitudes[start]
        if distance < MIN_DISTANCE_M or gain < MIN_GAIN_M:
            return None
        if gain / distance * 100 >= MIN_GRADE:
            return start, end
        head = bisect_left(distances, distances[start] + TRIM_M, start, end)
        tail = bisect_right(distances, distances[end] - TRIM_M, start, end) - 1
        head_grade = (altitudes[head] - altitudes[start]) / max(distances[head] - distances[start], 1)
        tail_grade = (altitudes[end] - altitudes[tail]) / max(distances[end] - distances[tail], 1)
        if head_grade <= tail_grade:
            start = head
        else:
            end = tail


def _climb(segment, distances, altitudes, start, end):
    """The climb from sample start to end, or None if it is too short, too small or too gentle."""
    base = altitudes[start]
    # Start where the road last left its lowest altitude, not at the beginning of a flat run-up.
    start = max(index for index in range(start, end + 1) if altitudes[index] <= base + START_TOLERANCE_M)
    part = _steepest_part(distances, altitudes, start, end)
    if part is None:
        return None
    start, end = part
    distance = distances[end] - distances[start]
    gain = altitudes[end] - altitudes[start]
    seconds = segment[end][0] - segment[start][0]
    if seconds <= 0:
        return None
    return {
        'start_seconds': segment[start][0], 'end_seconds': segment[end][0], 'seconds': seconds,
        'start': (round(segment[start][3], 5), round(segment[start][4], 5)),
        'end': (round(segment[end][3], 5), round(segment[end][4], 5)),
        'distance_m': round(distance, 1), 'gain_m': round(gain, 1), 'avg_grade': round(gain / distance * 100, 1),
        'avg_power': _average(segment, start, end, 5, minimum=0),
        'avg_hr': _average(segment, start, end, 6, minimum=1),
    }


def _average(segment, start, end, column, minimum):
    """The time-weighted average of a sample column from sample start to end, or None when it was recorded for
    less than MIN_POWER_SHARE of the time."""
    total = recorded = 0.0
    for index in range(start + 1, end + 1):
        value = segment[index][column]
        if _number(value) and value >= minimum:
            step = segment[index][0] - segment[index - 1][0]
            total += value * step
            recorded += step
    seconds = segment[end][0] - segment[start][0]
    return round(total / recorded) if recorded and recorded >= MIN_POWER_SHARE * seconds else None


def find_climbs(samples):
    """Climbs in a recording, in ride order. samples are (second, distance_m, altitude_m, lat, lng, watts,
    heart_rate) tuples in time order; any value but the second may be None."""
    climbs = []
    for segment in _segments(samples):
        distances = [sample[1] for sample in segment]
        altitudes = _smoothed(distances, [sample[2] for sample in segment])
        start = peak = 0
        for index in range(1, len(segment)):
            if altitudes[index] > altitudes[peak]:
                peak = index
            elif (altitudes[peak] - altitudes[index] > MAX_DIP_M
                  or distances[index] - distances[peak] > MAX_FLAT_M):
                climbs.append(_climb(segment, distances, altitudes, start, peak))
                start = peak = index
            if altitudes[index] < altitudes[start]:
                start = peak = index   # still going down: the climb hasn't begun
        climbs.append(_climb(segment, distances, altitudes, start, peak))
    return [climb for climb in climbs if climb]


def _metres_between(a, b):
    lat1, lng1, lat2, lng2 = map(radians, (*a, *b))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_M * asin(sqrt(h))


def match_or_create(athlete, found):
    """The rider's climb that starts and ends where `found` does, or a new one. Call under the athlete lock."""
    # About MATCH_RADIUS_M around the start in degrees, wide enough in longitude away from the equator.
    reach = MATCH_RADIUS_M / 111_000 * 1.5
    lng_reach = reach / max(cos(radians(found['start'][0])), 0.01)
    nearby = athlete.climbs.filter(
        start_lat__range=(found['start'][0] - reach, found['start'][0] + reach),
        start_lng__range=(found['start'][1] - lng_reach, found['start'][1] + lng_reach),
    )
    best = None
    for climb in nearby:
        start_off = _metres_between((climb.start_lat, climb.start_lng), found['start'])
        end_off = _metres_between((climb.end_lat, climb.end_lng), found['end'])
        if (start_off <= MATCH_RADIUS_M and end_off <= MATCH_RADIUS_M
                and abs(climb.distance_m - found['distance_m']) <= MATCH_LENGTH_SHARE * climb.distance_m):
            if best is None or start_off + end_off < best[0]:
                best = (start_off + end_off, climb)
    if best:
        return best[1]
    return Climb.objects.create(
        athlete=athlete, start_lat=found['start'][0], start_lng=found['start'][1], end_lat=found['end'][0],
        end_lng=found['end'][1], distance_m=found['distance_m'], gain_m=found['gain_m'], avg_grade=found['avg_grade'])


def is_outdoor_ride(ride):
    return cycling_rides(ride.athlete, 'outdoor').filter(pk=ride.pk).exists()


def save_ride_climbs(ride, samples, consent_at):
    """Replace the ride's climb efforts with those found in samples and mark it checked. Indoor rides, other
    sports and rides confirmed as duplicates are marked with no efforts. `ride` must be loaded before the
    samples were read: its sensor corrections are what the samples applied. Returns the number of efforts
    saved, or None when training data consent changed from consent_at (the samples were read under other
    consent), the ride's corrections changed meanwhile (it stays queued) or the ride is gone."""
    found = find_climbs(samples) if is_outdoor_ride(ride) else []
    with transaction.atomic():
        # The same athlete lock as the other ride analyses, so climbs are matched one ride at a time.
        athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
        if athlete is None or consent_at is None or athlete.health_data_consent_at != consent_at:
            return None
        rows = Activity.objects.select_for_update().filter(pk=ride.pk, athlete=athlete)
        if rows.values_list('sensor_corrections', flat=True).first() != ride.sensor_corrections:
            return None   # gone, or corrected while the samples were read
        rows.update(climbs_checked=True)
        weight = athlete.setting_lookup('weight_kg')(ride.started_at)[0] if athlete.performance_data_confirmed else None
        # Efforts found again are updated in place, so a climb ridden only on this ride keeps its id.
        previous = {(effort.climb_id, effort.start_seconds): effort for effort in ClimbEffort.objects.filter(activity_id=ride.pk)}
        kept = []
        for climb in found:
            matched = match_or_create(athlete, climb)
            power = climb['avg_power']
            values = {
                'start_lat': climb['start'][0], 'start_lng': climb['start'][1], 'end_lat': climb['end'][0],
                'end_lng': climb['end'][1], 'distance_m': climb['distance_m'], 'gain_m': climb['gain_m'],
                'end_seconds': climb['end_seconds'], 'seconds': climb['seconds'], 'avg_power': power, 'avg_hr': climb['avg_hr'],
                'heart_rate_read': True,
                'watts_per_kg': round(power / weight, 2) if power is not None and weight and weight > 0 else None,
                'vam': round(climb['gain_m'] / climb['seconds'] * 3600),
            }
            effort = previous.pop((matched.id, climb['start_seconds']), None)
            if effort is None:
                effort = ClimbEffort.objects.create(climb=matched, activity_id=ride.pk, start_seconds=climb['start_seconds'], **values)
            else:
                ClimbEffort.objects.filter(pk=effort.pk).update(**values)
            kept.append(effort.pk)
        ClimbEffort.objects.filter(activity_id=ride.pk).exclude(pk__in=kept).delete()
        for climb_id in {effort.climb_id for effort in ClimbEffort.objects.filter(pk__in=kept)}:
            sync_climb(climb_id)   # an updated effort may be the one the climb takes its geometry from
    return len(found)


def _sample(second, record, *, from_fit):
    position = route_position(record, from_fit=from_fit)
    altitude = record.get('enhanced_altitude') if from_fit else record.get('altitude')
    if from_fit and not _number(altitude):
        altitude = record.get('altitude')
    return (second, record.get('distance'), altitude, *(position or (None, None)), record.get('power'),
            record.get('heart_rate'))


def strava_samples(ride, streams):
    """Climb samples from Strava streams (keys time, distance, altitude, latlng, watts, heartrate), with the
    rider's power and heart-rate corrections applied. Raises ValueError when there is no time stream."""
    if isinstance(streams, list):
        streams = {item['type']: item for item in streams if isinstance(item, dict) and isinstance(item.get('type'), str)}
    if not isinstance(streams, dict):
        raise ValueError('Strava returned unreadable ride streams.')

    def data(name):
        stream = streams.get(name)
        values = stream.get('data') if isinstance(stream, dict) else None
        return values if isinstance(values, list) else None

    times = data('time')
    if not times:
        raise ValueError('Strava did not provide elapsed time samples for this ride.')
    aligned = {key: values for key, name in (('distance', 'distance'), ('altitude', 'altitude'),
                                             ('position', 'latlng'), ('power', 'watts'),
                                             ('heart_rate', 'heartrate'))
               if (values := data(name)) is not None and len(values) == len(times)}
    samples = []
    masked, flush = masked_listener(ride, recording_key(ride), lambda second, record: samples.append(
        _sample(second, record, from_fit=False)))
    for index, second in enumerate(times):
        if _number(second):
            masked(second, {key: values[index] for key, values in aligned.items()})
    flush()
    return samples


def fit_samples(ride, data):
    """Climb samples from the ride's FIT file, with the rider's power and heart-rate corrections applied.
    Raises FitImportError when the file can't be read as this ride."""
    from .interval_analysis import read_fit_samples
    samples = []
    read_fit_samples(ride, data, lambda second, record: samples.append(_sample(second, record, from_fit=True)))
    return samples

