"""Best continuous efforts from timestamped cycling records. Only winners are retained."""
from bisect import bisect_left, bisect_right
from math import isfinite

DURATIONS = (1, 5, 15, 30, 60, 180, 300, 600, 1200, 1800, 3600, 7200)
MAX_SAMPLE_GAP = 5
MAX_POINTS = 200_000
METRICS = ('power', 'cadence', 'distance')
# Stored for a ride the provider no longer has: it leaves the queue but was never analyzed.
UNAVAILABLE = {'unavailable': True}
# Stored for a ride Strava refused to share. Cleared when the rider reconnects Strava.
DENIED = {'denied': True}
# Durability: best power once this much work (kJ) is already done in the ride, saved under 'after_kj'.
DURABILITY_KJ = (1000, 2000, 3000)
DURABILITY_DURATIONS = (300, 1200, 3600)
# The ride's aerobic decoupling, saved with its efforts: a dict, or None when worked out with no steady hour.
DECOUPLING = 'aerobic_decoupling'
# The ride's hard efforts and time to exhaustion (services/repeatability.py), saved with its efforts.
REPEATABILITY = 'repeatability'
# The ride's minutes and average watts at each heart rate (services/power_at_heart_rate.py), saved with its efforts:
# {} when it was worked out and no minute counts.
POWER_AT_HEART_RATE = 'power_at_heart_rate'
# The ride's average temperature and altitude (services/ride_conditions.py) and its seconds at each torque and cadence
# (services/pedalling.py; None when worked out without the two sensors together), saved with its efforts.
RIDE_CONDITIONS = 'ride_conditions'
PEDALLING = 'pedalling'


# Set on efforts saved before durability when a new analysis can never add it
# (the ride's samples are gone or have no power), so it isn't queued again.
NO_DURABILITY = 'after_kj_unavailable'
# Set on efforts saved before durability when Strava refused the new analysis.
# Cleared when the rider reconnects Strava, so the ride is queued again.
DURABILITY_DENIED = 'after_kj_denied'


def lacks_durability(cached):
    """Power efforts saved before durability ('after_kj') was calculated."""
    return (isinstance(cached, dict) and bool(cached.get('power'))
            and 'after_kj' not in cached and not cached.get(NO_DURABILITY)
            and not cached.get(DURABILITY_DENIED))


def merge_efforts(previous, new):
    """Adds a new analysis to efforts saved earlier, keeping the better record for
    every metric and duration, so a shorter response never loses a saved record."""
    merged = {key: value for key, value in previous.items() if key not in (NO_DURABILITY, DURABILITY_DENIED)}
    for metric in METRICS:
        winners = dict(previous.get(metric) or {})
        for duration, effort in (new.get(metric) or {}).items():
            if duration not in winners or effort['value'] > winners[duration]['value']:
                winners[duration] = effort
        if winners:
            merged[metric] = winners
    for key in ('after_kj', DECOUPLING, POWER_AT_HEART_RATE, RIDE_CONDITIONS, PEDALLING):
        if key in new:
            merged[key] = new[key]
    if REPEATABILITY in new:
        from .repeatability import kept_result
        merged[REPEATABILITY] = kept_result(previous.get(REPEATABILITY), new[REPEATABILITY])
    for key in ('power_zones', 'heart_rate_zones'):
        if key in new:
            merged[key] = new[key]
    return merged


def has_efforts(cached):
    return any(cached.get(metric) for metric in METRICS) if cached else False


def _number(value):
    return type(value) in (int, float) and isfinite(value) and value >= 0


# Window edges within this many seconds of a run's ends count as inside it, so
# floating-point timestamps can't hide an effort that fills its whole duration.
EDGE_TOLERANCE = 1e-6


def recorded_effort(cached, legacy, metric, duration):
    """Read one measured effort, including a better provider-supplied power best."""
    recorded = cached.get(metric) if isinstance(cached, dict) else None
    candidate = recorded.get(str(duration)) if isinstance(recorded, dict) else None
    if not isinstance(candidate, dict) or not _number(candidate.get('value')):
        candidate = None
    corrected = isinstance(cached, dict) and metric in cached.get('corrected_sensors', [])
    if metric == 'power' and isinstance(legacy, dict) and not corrected:
        seconds = int(duration)
        label = f'{seconds // 60}min' if seconds % 60 == 0 else f'{seconds}s'
        watts = legacy.get(label)
        if _number(watts) and watts > 0 and (candidate is None or watts > candidate['value']):
            return {'value': watts, 'offset_seconds': None}
    return candidate


def pause_intervals(timer_events):
    """(stop, restart) elapsed seconds from (second, stopped) timer events, in any order."""
    pauses, stopped_at = [], None
    for second, stopped in sorted(timer_events):
        if stopped and stopped_at is None:
            stopped_at = second
        elif not stopped and stopped_at is not None:
            pauses.append((stopped_at, second))
            stopped_at = None
    if stopped_at is not None:
        pauses.append((stopped_at, float('inf')))
    return pauses


def pause_check(pauses):
    """Returns paused(start, end): whether that interval overlaps a (stop, restart) pause."""
    pauses = sorted(pauses)
    stops = [stop for stop, _ in pauses]

    def paused(start, end):
        # Pauses never overlap, so only the last one stopping before `end` can reach `start`.
        index = bisect_left(stops, end) - 1
        return index >= 0 and pauses[index][1] > start

    return paused


def calculate_efforts(samples, pauses=(), zone_ftp=None, hr_zones=None, power_model=None):
    """Samples contain elapsed seconds, power (W), cadence (rpm), and distance (m).

    Rates are held through the next timestamp. Distance is interpolated between
    cumulative readings. Missing metrics, distance resets, and recording gaps
    split the affected series. Pauses are (stop, restart) elapsed seconds: any
    interval overlapping one is left out, while the reading at the stop is kept
    as an endpoint. A winner must cover the entire requested duration.
    With `zone_ftp` (the FTP in force on the ride's day), seconds in each power zone are saved
    under 'power_zones' with that FTP, so the ride can be compared with later ones. With `hr_zones`
    (the rider's saved heart-rate zones) and a fifth sample column of heart rate (bpm), seconds in each
    heart-rate zone are saved under 'heart_rate_zones' the same way. With power and heart rate recorded, the
    ride's aerobic decoupling is saved under 'aerobic_decoupling' (None when it has no steady hour to measure) and its
    watts at each heart rate under 'power_at_heart_rate'. With power, the ride's hard efforts and time to exhaustion are
    saved under 'repeatability', against `zone_ftp` and `power_model` (the CP and W′ in force), and its seconds at each
    torque and cadence under 'pedalling'. With sixth and seventh sample columns of temperature (°C) and altitude (m), a
    ride with power saves their averages under 'ride_conditions'.
    """
    paused = pause_check(pauses)
    results = {}
    power_runs = []
    power_spans = []  # (start, end, watts) for every valid power interval
    for index, metric in enumerate(METRICS, start=1):
        best = {}
        times, totals = [], []

        def finish(times, totals):
            best_windows(times, totals, metric, best)
            if metric == 'power' and len(times) >= 2:
                power_runs.append((times, totals))
        for left, right in zip(samples, samples[1:]):
            start, end = left[0], right[0]
            value = left[index]
            valid = 0 < end - start <= MAX_SAMPLE_GAP and _number(value) and not paused(start, end)
            if metric == 'distance':
                valid = valid and _number(right[index]) and right[index] >= value
            if not valid or times and start != times[-1]:
                finish(times, totals)
                times, totals = [], []
            if not valid:
                continue
            if not times:
                times, totals = [start], [0.0]
            amount = right[index] - value if metric == 'distance' else value * (end - start)
            if metric == 'power':
                power_spans.append((start, end, value))
            times.append(end)
            totals.append(totals[-1] + amount)
        finish(times, totals)
        if best:
            results[metric] = {
                str(duration): {'value': round(value, 2), 'offset_seconds': round(offset, 2)}
                for duration, (value, offset) in best.items()
            }
    if hr_zones:
        pieces = [(right[0] - left[0], left[4]) for left, right in zip(samples, samples[1:])
                  if len(left) > 4 and _number(left[4]) and left[4] > 0
                  and 0 < right[0] - left[0] <= MAX_SAMPLE_GAP and not paused(left[0], right[0])]
        if pieces:
            from .ride_zones import heart_rate_zone_record
            record = heart_rate_zone_record(pieces, hr_zones)
            # Only a record with zoned time: an all-outside one would replace a useful saved record.
            if sum(record['seconds']) > 0:
                results['heart_rate_zones'] = record
    if 'power' in results:
        results['after_kj'] = efforts_after_work(power_runs)
        if any(len(row) > 4 and _number(row[4]) and row[4] > 0 for row in samples):
            # Worked out once here, with the efforts, so the aerobic progress chart never fetches streams.
            # A row may come without the heart-rate column.
            full = [row if len(row) > 4 else (*row, None) for row in samples]
            results[DECOUPLING] = ride_decoupling(full, pauses)
            from .power_at_heart_rate import power_at_heart_rate
            results[POWER_AT_HEART_RATE] = power_at_heart_rate([(row[0], row[1], row[4]) for row in full], pauses)
        from .pedalling import pedalling
        results[PEDALLING] = pedalling([row[:3] for row in samples], pauses)
        if any(len(row) > 6 for row in samples):
            from .ride_conditions import ride_conditions
            results[RIDE_CONDITIONS] = ride_conditions(
                [(row[0], *row[5:7]) if len(row) > 6 else (row[0], None, None) for row in samples], pauses)
        from .repeatability import repeatability_record
        results[REPEATABILITY] = repeatability_record(power_spans, zone_ftp, power_model)
        if zone_ftp:
            from .ride_zones import zone_record
            results['power_zones'] = zone_record([(end - start, watts) for start, end, watts in power_spans], zone_ftp)
    return results


def ride_decoupling(samples, pauses=()):
    """Aerobic decoupling (see aerobic_decoupling.py) from (second, power, cadence, distance, heart rate) samples."""
    from .aerobic_decoupling import aerobic_decoupling
    pairs = [(row[0], (row[1] if _number(row[1]) else None, row[4] if _number(row[4]) and row[4] > 0 else None))
             for row in samples]
    return aerobic_decoupling(pairs, pauses, pairs[-1][0]) if pairs else None


def efforts_after_work(power_runs):
    """Best power over DURABILITY_DURATIONS that starts after each DURABILITY_KJ of work.

    `power_runs` are the ride's continuous power runs in order, each as elapsed
    seconds and cumulative joules from zero. Work is counted across runs, and the
    run where a threshold is crossed is cut at the interpolated crossing time.
    """
    results = {}
    for kilojoules in DURABILITY_KJ:
        target = kilojoules * 1000
        done = 0.0
        best = {}
        for times, totals in power_runs:
            work = totals[-1]
            if done >= target:
                best_windows(times, totals, 'power', best, DURABILITY_DURATIONS)
            elif done + work >= target:
                needed = target - done
                # The earliest moment the threshold is reached, so coasting right after it still counts.
                index = bisect_left(totals, needed)
                if totals[index] == needed:
                    start, after = times[index], index + 1
                else:
                    fraction = (needed - totals[index - 1]) / (totals[index] - totals[index - 1])
                    start, after = times[index - 1] + fraction * (times[index] - times[index - 1]), index
                best_windows([start] + times[after:], [0.0] + [total - needed for total in totals[after:]],
                             'power', best, DURABILITY_DURATIONS)
            done += work
        if best:
            results[str(kilojoules)] = {
                str(duration): {'value': round(value, 2), 'offset_seconds': round(offset, 2)}
                for duration, (value, offset) in best.items()
            }
    return results


def best_windows(times, totals, metric, best, durations=DURATIONS):
    """Updates `best` with the highest average (or, for distance, total) over each
    duration within one continuous run, from cumulative totals at each timestamp."""
    if len(times) < 2:
        return

    def integral(second):
        if second <= times[0]:
            return totals[0]
        index = bisect_right(times, second) - 1
        if times[index] == second or index == len(times) - 1:
            return totals[index]
        fraction = (second - times[index]) / (times[index + 1] - times[index])
        return totals[index] + fraction * (totals[index + 1] - totals[index])

    for duration in durations:
        if metric == 'distance' and duration < 15:
            continue
        if duration > times[-1] - times[0] + EDGE_TOLERANCE:
            break
        # A rolling maximum occurs when either window edge meets a breakpoint.
        for second, total in zip(times, totals):
            if second + duration <= times[-1] + EDGE_TOLERANCE:
                amount = integral(second + duration) - total
                value = amount if metric == 'distance' else amount / duration
                if duration not in best or value > best[duration][0]:
                    best[duration] = (value, second)
            if second - duration >= times[0] - EDGE_TOLERANCE:
                amount = total - integral(second - duration)
                value = amount if metric == 'distance' else amount / duration
                if duration not in best or value > best[duration][0]:
                    best[duration] = (value, second - duration)


def strava_efforts(streams, zone_ftp=None, hr_zones=None, power_model=None):
    if isinstance(streams, list):
        streams = {item['type']: item for item in streams if isinstance(item, dict) and isinstance(item.get('type'), str)}
    if not isinstance(streams, dict):
        raise ValueError('Strava returned unreadable ride streams.')

    def read(key):
        stream = streams.get(key)
        return stream.get('data') if isinstance(stream, dict) else None

    times = read('time')
    if not isinstance(times, list) or len(times) > MAX_POINTS:
        raise ValueError('Strava did not provide a usable time stream for this ride.')
    keys = ('watts', 'cadence', 'distance', 'moving', 'heartrate', 'temp', 'altitude')
    columns = []
    for key in keys:
        values = read(key)
        columns.append(values if isinstance(values, list) and len(values) == len(times) else [None] * len(times))
    samples = []
    for time, power, cadence, distance, moving, *others in zip(times, *columns):
        if not _number(time) or samples and time <= samples[-1][0]:
            raise ValueError('Strava returned invalid ride timestamps.')
        samples.append((time, power, cadence, distance, *others) if moving is not False
                       else (time, *[None] * 6))
    return calculate_efforts(samples, zone_ftp=zone_ftp, hr_zones=hr_zones, power_model=power_model)
