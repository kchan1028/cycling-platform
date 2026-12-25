"""Average watts at the same heart rate, month by month, so progress reads in plain numbers.

Each ride's minutes and average watts at each heart rate are worked out when it is analysed and saved under
best_efforts['power_at_heart_rate'], so the chart never fetches recordings. Heart rate follows power late, so each
minute's heart rate is paired with the average power of the minutes leading up to it; minutes after much coasting or a
short surge, and the warm-up, don't count. The values live in analysis_rules.py.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta

from . import analysis_rules as rules
from .activity_matching import DUPLICATE_WINDOW, same_ride
from .best_efforts import (
    DENIED, MAX_SAMPLE_GAP, POWER_AT_HEART_RATE as KEY, UNAVAILABLE, _number, best_windows, pause_check,
)
from .trends import cycling_rides

SETTINGS = ('outdoor', 'indoor')
# Seconds of a minute that must be recorded for it to count.
MIN_RECORDED_SECONDS = 55
# Heart rates outside this range are sensor errors.
BPM_RANGE = (40, 230)


def _surged(pieces, average):
    """Whether power over any HR_POWER_SURGE_SECONDS in a row of these (start, end, watts) pieces averaged more than
    HR_POWER_SURGE_SHARE of `average`."""
    best, times, totals = {}, [], []
    for start, end, watts in pieces:
        if not times or start != times[-1]:   # a gap: a stretch never spans it
            best_windows(times, totals, 'power', best, (rules.HR_POWER_SURGE_SECONDS,))
            times, totals = [start], [0.0]
        times.append(end)
        totals.append(totals[-1] + watts * (end - start))
    best_windows(times, totals, 'power', best, (rules.HR_POWER_SURGE_SECONDS,))
    return bool(best) and best[rules.HR_POWER_SURGE_SECONDS][0] > rules.HR_POWER_SURGE_SHARE * average


def power_at_heart_rate(samples, pauses=()):
    """{bpm: [minutes, average watts]} from (second, watts, bpm) samples, with the bpm as text (a JSON key). {} when no
    minute counts, and None when the recording never has power and heart rate together."""
    paused = pause_check(pauses)
    # Kept apart, so a heart-rate dropout can't hide the coasting or surge it happened in. Power is needed in every minute
    # of a window, heart rate only in its last.
    power = defaultdict(lambda: [0.0, 0.0, 0.0, []])   # minute: [seconds, joules, coasting seconds, (start, end, watts)]
    heart = defaultdict(lambda: [0.0, 0.0])            # minute: [seconds, bpm x seconds]
    together = False
    for (start, watts, bpm), (end, _, _) in zip(samples, samples[1:]):
        if not 0 < end - start <= MAX_SAMPLE_GAP or paused(start, end):
            continue
        has_power, has_heart = _number(watts), _number(bpm) and BPM_RANGE[0] <= bpm <= BPM_RANGE[1]
        together = together or has_power and has_heart
        while start < end:
            minute = int(start // 60)
            stop = min(end, (minute + 1) * 60)
            seconds = stop - start
            if has_power:
                total = power[minute]
                total[0] += seconds
                total[1] += watts * seconds
                total[2] += seconds if watts == 0 else 0
                total[3].append((start, stop, watts))
            if has_heart:
                heart[minute][0] += seconds
                heart[minute][1] += bpm * seconds
            start = stop
    if not together:
        return None
    found = defaultdict(list)
    for minute, (seconds, beats) in heart.items():
        window = [power.get(minute - back) for back in range(rules.HR_POWER_WINDOW_MINUTES)]
        if (minute < rules.HR_POWER_WARMUP_MINUTES or seconds < MIN_RECORDED_SECONDS
                or any(not row or row[0] < MIN_RECORDED_SECONDS for row in window)
                or sum(row[2] for row in window) > rules.HR_POWER_MAX_COASTING_SECONDS):
            continue
        average = sum(row[1] for row in window) / sum(row[0] for row in window)
        if _surged([piece for row in reversed(window) for piece in row[3]], average):
            continue
        found[int(beats / seconds + 0.5)].append(average)
    # Unrounded: rounding here could tip a month's change over the threshold it is named by.
    return {str(bpm): [len(watts), sum(watts) / len(watts)] for bpm, watts in sorted(found.items())}


def first_day(today):
    """The first of the HR_POWER_MONTHS calendar months that end with today's."""
    months = today.year * 12 + today.month - rules.HR_POWER_MONTHS
    return date(months // 12, months % 12 + 1, 1)


def band_of(bpm):
    """The middle of the band a whole heart rate falls in: 135 to 144 bpm is the 140 band."""
    width = rules.HR_POWER_BAND_BPM
    return (bpm + width // 2) // width * width


def _change(averages):
    """How the first and latest months with a value compare, from {month: average watts} in order, unrounded."""
    known = [(month, watts) for month, watts in averages.items() if watts is not None]
    if len(known) < 2:
        return {'status': 'too_few', 'first': known[0][0] if known else None, 'latest': None, 'pct': None}
    (first, before), (latest, after) = known[0], known[-1]
    # Rounded only for display (and past float noise), so 4.98% isn't named as a 5% change.
    pct = round((after - before) / before * 100, 9) if before else 0.0
    status = 'up' if pct >= rules.HR_POWER_CHANGE_PCT else 'down' if pct <= -rules.HR_POWER_CHANGE_PCT else 'flat'
    return {'status': status, 'first': first, 'latest': latest, 'pct': round(pct, 1)}


def excludes_power_or_heart_rate(efforts):
    """Whether the rider excluded a sensor this needs, so only the corrected recording can be used. Excluding cadence
    changes nothing here."""
    return bool({'power', 'heart_rate'} & set(efforts.get('corrected_sensors') or ()))


def _efforts(ride):
    return ride.best_efforts if isinstance(ride.best_efforts, dict) else {}


def ride_setting(ride):
    return 'indoor' if ride.sport_type == 'VirtualRide' or ride.is_indoor else 'outdoor'


def why_missing(ride, unavailable):
    """Why a value worked out from a ride's recording isn't saved yet: 'waiting' only when opening the ride (or the
    backfill) can work it out, 'unavailable' once its recording is gone or was never kept (or was marked `unavailable`),
    and 'denied' when Strava refused it, so the rider needs to reconnect."""
    from .effort_backfill import ZONES_DENIED
    efforts = _efforts(ride)
    if efforts == DENIED or efforts.get(ZONES_DENIED):
        return 'denied'
    readable = ride.strava_id if ride.source == 'strava' else ride.saved_recording
    return 'unavailable' if not readable or efforts == UNAVAILABLE or efforts.get(unavailable) else 'waiting'


def ride_outcome(ride):
    """'counted', or why the ride is left out."""
    from .effort_backfill import POWER_AT_HEART_RATE_UNAVAILABLE
    efforts = _efforts(ride)
    record = efforts.get(KEY)
    # Worked out as None: the recording never has the two together.
    recorded = record is not None if KEY in efforts else ride.avg_power and ride.avg_hr
    if ride.avg_power_source == 'estimated' or not recorded:
        return 'no_power_or_heart_rate'
    if KEY in efforts:
        return 'counted' if record else 'no_minutes'
    missing = why_missing(ride, POWER_AT_HEART_RATE_UNAVAILABLE)
    if missing == 'waiting' and not efforts.get('sensor_refresh_pending'):
        # An excluded sensor left no power or heart rate to work it out from.
        if excludes_power_or_heart_rate(efforts):
            return 'unavailable'
        # Analysed, and its recording had no power (the ride's average came from the import), so fetching it again won't help.
        if efforts and 'power' not in efforts:
            return 'no_power_or_heart_rate'
    return missing


# Which copy of a ride speaks for it, best first: one that counts, then one that still could.
COPY_PREFERENCE = ('counted', 'waiting', 'denied', 'no_minutes', 'unavailable', 'no_power_or_heart_rate')


def copy_rank(ride):
    """Sorts the copies of one ride, the one that can tell most about power at the same heart rate first."""
    outcome = ride_outcome(ride)
    minutes = sum(minutes for minutes, _ in _efforts(ride)[KEY].values()) if outcome == 'counted' else 0
    return COPY_PREFERENCE.index(outcome), -minutes


def copies_of_each(rides, records):
    """[(the copies of one ride among `rides`, every record linked to it)], for a ride from Strava and a FIT file, say.
    `records` are all the rider's records around then, in start order, with the duplicates they confirmed: two are
    copies when they match as on import or the rider confirmed it, also through another copy."""
    parent = {}

    def root(pk):
        while parent.setdefault(pk, pk) != pk:
            pk = parent[pk]
        return pk

    everything = []
    recent = []   # earlier records that could still match the next one
    for record in records:
        everything.append(record)
        recent = [other for other in recent if record.started_at - other.started_at <= DUPLICATE_WINDOW]
        linked = [other.pk for other in recent if same_ride(other, record.started_at, record.sport_type)]
        if record.duplicate_of is not None:
            linked.append(record.duplicate_of)
        for pk in linked:
            parent[root(pk)] = root(record.pk)
        recent.append(record)
    copies = defaultdict(list)
    for ride in rides:
        copies[root(ride.pk)].append(ride)
    linked_records = defaultdict(list)
    for record in everything:
        linked_records[root(record.pk)].append(record)
    return [(group, linked_records[key]) for key, group in copies.items()]


def one_copy_of_each(rides, records):
    """Each of `rides` once: of the copies of one ride, the one that can tell most."""
    return [min(group, key=copy_rank) for group, _ in copies_of_each(rides, records)]


def power_at_heart_rate_months(athlete, now, zone, ride_type='all'):
    """Average watts in each heart-rate band for each of the last HR_POWER_MONTHS calendar months, indoor and outdoor
    apart, how the first and latest months compare, and how many rides were left out and why."""
    today = now.astimezone(zone).date()
    begin = first_day(today)
    names = [f'{(begin.year * 12 + begin.month - 1 + index) // 12}-{(begin.month - 1 + index) % 12 + 1:02d}'
             for index in range(rules.HR_POWER_MONTHS)]
    start = datetime.combine(begin, time.min, zone)
    # Every ride, so a copy recorded as the other setting can't stand in for the one chosen when `ride_type` narrows them.
    rows = cycling_rides(athlete, 'all').filter(
        started_at__gte=start, started_at__lte=now,
    ).order_by('started_at', 'pk').values_list(
        'pk', 'started_at', 'sport_type', 'is_indoor', 'avg_power', 'avg_hr', 'source', 'strava_id',
        'saved_recording', 'avg_power_source', 'best_efforts', named=True)
    # cycling_rides leaves out confirmed duplicates, but another copy may be linked to the ride through one.
    records = athlete.activities.filter(
        started_at__gte=start - timedelta(days=1), started_at__lte=now + timedelta(days=1),
    ).order_by('started_at', 'pk').values_list('pk', 'duplicate_of', 'started_at', 'sport_type', named=True)
    totals = defaultdict(lambda: [0, 0.0, 0])   # (setting, band, month): [minutes, watts x minutes, rides]
    left_out = {'no_power_or_heart_rate': 0, 'waiting': 0, 'denied': 0, 'unavailable': 0, 'no_minutes': 0}
    counted = 0
    for ride in one_copy_of_each(rows.iterator(), records.iterator()):
        setting = ride_setting(ride)
        if ride_type not in ('all', setting):
            continue
        outcome = ride_outcome(ride)
        if outcome != 'counted':
            left_out[outcome] += 1
            continue
        counted += 1
        month = ride.started_at.astimezone(zone).strftime('%Y-%m')
        bands = defaultdict(lambda: [0, 0.0])
        for bpm, (minutes, watts) in _efforts(ride)[KEY].items():
            band = bands[band_of(int(bpm))]
            band[0] += minutes
            band[1] += minutes * watts
        for bpm, (minutes, work) in bands.items():
            total = totals[setting, bpm, month]
            total[0] += minutes
            total[1] += work
            total[2] += 1

    def average(setting, bpm, month):
        minutes, work, ridden = totals.get((setting, bpm, month), (0, 0.0, 0))
        enough = minutes >= rules.HR_POWER_MIN_MINUTES and ridden >= rules.HR_POWER_MIN_RIDES
        return work / minutes if enough else None

    def month_value(setting, bpm, month, watts):
        minutes, _, ridden = totals.get((setting, bpm, month), (0, 0.0, 0))
        return {'month': month, 'watts': None if watts is None else round(watts), 'minutes': minutes, 'rides': ridden}

    series = []
    for setting in SETTINGS:
        for bpm in sorted({band for kept, band, _ in totals if kept == setting}):
            averages = {month: average(setting, bpm, month) for month in names}
            if any(watts is not None for watts in averages.values()):
                months = [month_value(setting, bpm, month, watts) for month, watts in averages.items()]
                series.append({'setting': setting, 'bpm': bpm, 'low': bpm - rules.HR_POWER_BAND_BPM // 2,
                               'high': bpm + (rules.HR_POWER_BAND_BPM - 1) // 2, 'months': months,
                               'change': _change(averages)})
    return {'today': today.isoformat(), 'months': names, 'series': series, 'rides': counted, 'left_out': left_out,
            'rule_confirmed': rules.confirmed('power_at_heart_rate'),
            'rule': {'warmup_minutes': rules.HR_POWER_WARMUP_MINUTES, 'window_minutes': rules.HR_POWER_WINDOW_MINUTES,
                     'max_coasting_seconds': rules.HR_POWER_MAX_COASTING_SECONDS,
                     'surge_share': rules.HR_POWER_SURGE_SHARE, 'surge_seconds': rules.HR_POWER_SURGE_SECONDS,
                     'min_minutes': rules.HR_POWER_MIN_MINUTES,
                     'min_rides': rules.HR_POWER_MIN_RIDES, 'change_pct': rules.HR_POWER_CHANGE_PCT}}
