"""Time-weighted training zones from usable power and HR intervals."""
from bisect import bisect_right
from collections import defaultdict
from itertools import pairwise
from math import floor

from .best_efforts import MAX_SAMPLE_GAP, _number, pause_check

POWER_LEVELS = (
    ('Z1 Recovery', 0, '#758092'),
    ('Z2 Endurance', 55, '#8ecbff'),
    ('Z3 Tempo', 75, '#9cff78'),
    ('Z4 Threshold', 90, '#ffb84d'),
    ('Z5 VO2max', 105, '#ff7070'),
    ('Z6 Anaerobic', 120, '#d170ff'),
)


def power_zone_limits(ftp):
    limits = [(label, ftp * percent // 100, color) for label, percent, color in POWER_LEVELS]
    return [
        {'zone': label, 'min': lower, 'max': limits[index + 1][1] if index < len(limits) - 1 else None,
         'color': color}
        for index, (label, lower, color) in enumerate(limits)
    ]


def heart_rate_zones(athlete, moment=None):
    """The rider's heart-rate zones, parsed: those in force at `moment` (a ride's start) when given,
    from the dated history, else the current ones. [] when none are saved or they can't be used."""
    if moment is not None:
        return parse_heart_rate_zones(athlete.heart_rate_zones_lookup()(moment))
    settings = athlete.training_zones if isinstance(athlete.training_zones, dict) else {}
    return parse_heart_rate_zones(settings.get('hr_zones'))


def heart_rate_record_current(athlete, started_at, record):
    """Whether a heart-rate zone record was zoned with the zones now in force for that ride's day.
    Checked under the athlete lock before saving, so a record worked out just before a Strava disconnect
    (which removes those zones) or a zone change is never written back."""
    if not isinstance(record, dict) or not started_at:
        return False
    zones = heart_rate_zones(athlete, started_at)
    return bool(zones) and record.get('bounds') == [[zone['min'], zone['max']] for zone in zones]


def parse_heart_rate_zones(zones):
    """Strava's hr_zones list ([[min, max], ...], -1 for an open top) as zone dicts, or [] if unusable."""
    if not isinstance(zones, list) or not 2 <= len(zones) <= 10:
        return []
    result = []
    for index, pair in enumerate(zones):
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            return []
        lower, upper = pair
        if not _number(lower) or (result and lower <= result[-1]['min']):
            return []
        if upper == -1 and index == len(zones) - 1:
            upper = None
        if upper is None and index != len(zones) - 1:
            return []
        if upper is not None and (not _number(upper) or upper < lower):
            return []
        # Saved HR bands have inclusive maxima. Classify by integer bpm with
        # lower bounds taking priority when adjacent ranges touch.
        result.append({'zone': f'Z{index + 1}', 'min': lower, 'max': None if upper is None else upper + 1})
    return result


def heart_rate_zone_index(zones, minimums, bpm):
    """The zone a whole-bpm reading falls in, or None outside every zone."""
    index = bisect_right(minimums, bpm) - 1
    if index >= 0 and (zones[index]['max'] is None or bpm < zones[index]['max']):
        return index
    return None


def heart_rate_zone_record(pieces, zones):
    """{'bounds', 'seconds'}: seconds in each heart-rate zone from (seconds, bpm) pieces, classified as on
    the ride chart. The bounds say which zones were used, so only rides zoned alike are compared."""
    minimums = [zone['min'] for zone in zones]
    totals = [0.0] * len(zones)
    for seconds, bpm in pieces:
        index = heart_rate_zone_index(zones, minimums, floor(bpm))
        if index is not None:
            totals[index] += seconds
    return {'bounds': [[zone['min'], zone['max']] for zone in zones], 'seconds': [round(total, 1) for total in totals]}


def ride_ftp(athlete, started_at):
    """(ftp, basis) for power zones on a ride: the FTP in force when it started, and which value that
    was. (None, basis) when no FTP is recorded for then; (None, None) without a confirmed FTP."""
    if not athlete.performance_data_confirmed:
        return None, None
    ftp, since = athlete.setting_on('ftp', started_at) if started_at else (athlete.ftp, None)
    if ftp is None:
        return None, 'No FTP is recorded for the date of this ride.'
    if ftp < 10:
        return None, None
    if since:
        from .challenges import athlete_zone
        return ftp, f'FTP of {ftp:g} W, in use from {since.astimezone(athlete_zone(athlete)):%-d %b %Y}'
    return ftp, f'FTP of {ftp:g} W (when it was set isn’t known)'


def time_in_zones(athlete, samples, pauses, *, power_index, heart_rate_index, started_at=None):
    ftp, power_basis = ride_ftp(athlete, started_at)
    power = power_zone_limits(int(ftp)) if ftp else []
    # The zones in force when the ride started, as power uses that day's FTP.
    hr = heart_rate_zones(athlete, started_at) if started_at else heart_rate_zones(athlete)
    paused = pause_check(pauses)
    power_totals, hr_totals = [0.0] * len(power), [0.0] * len(hr)
    power_minimums = [zone['min'] for zone in power]
    hr_minimums = [zone['min'] for zone in hr]
    heart_rate_bins = defaultdict(float)
    power_seconds = heart_rate_seconds = 0.0
    heart_rate_pieces = []
    for (start, values), (end, _) in pairwise(samples):
        seconds = end - start
        if not 0 < seconds <= MAX_SAMPLE_GAP or paused(start, end):
            continue
        watts, bpm = values[power_index], values[heart_rate_index]
        if watts is not None:
            power_seconds += seconds
            if power:
                power_totals[bisect_right(power_minimums, watts) - 1] += seconds
        if bpm is not None:
            heart_rate_seconds += seconds
            heart_rate_pieces.append((seconds, bpm))
            bpm = floor(bpm)
            if hr:
                index = heart_rate_zone_index(hr, hr_minimums, bpm)
                if index is not None:
                    hr_totals[index] += seconds
            elif 0 < bpm <= 300:
                heart_rate_bins[bpm] += seconds

    def summary(zones, totals, recorded, basis):
        return {'zones': [{**zone, 'seconds': round(total, 3)} for zone, total in zip(zones, totals)],
                'recorded_seconds': round(recorded, 3),
                'outside_seconds': round(max(0, recorded - sum(totals)), 3), 'basis': basis}

    return {
        # 'record' is saved on the ride for later comparisons; the view takes it out of the response.
        'power': {**summary(power, power_totals, power_seconds, power_basis),
                  'record': {'ftp': ftp, 'seconds': [round(total, 1) for total in power_totals]} if power else None},
        'heart_rate': {**summary(hr, hr_totals, heart_rate_seconds, 'Saved heart-rate zones' if hr else None),
                       # Saved on the ride for later comparisons; the view takes it out of the response.
                       'record': heart_rate_zone_record(heart_rate_pieces, hr) if hr else None,
                       'bpm_seconds': {bpm: round(secs, 3) for bpm, secs in heart_rate_bins.items()}},
    }


# Past rides compared with a ride: those in this many days before it.
PAST_ZONE_DAYS = 90


def _past_rides(ride):
    """The rider's cycling rides in the PAST_ZONE_DAYS before this one. Callers read only the saved
    record they compare (a JSON key), not each ride's whole analysis, and filter to rides where that
    record is an object with its expected key: a key lookup on SQLite would otherwise decode a stored
    string of JSON text as if it were a record."""
    from datetime import timedelta
    from .trends import cycling_rides
    return (cycling_rides(ride.athlete, 'all').exclude(pk=ride.pk)
            .filter(started_at__lt=ride.started_at, started_at__gte=ride.started_at - timedelta(days=PAST_ZONE_DAYS)))


def zone_record(pieces, ftp):
    """{'ftp', 'seconds'}: seconds in each power zone for that FTP from (seconds, watts) pieces."""
    minimums = [zone['min'] for zone in power_zone_limits(int(ftp))]
    totals = [0.0] * len(minimums)
    for seconds, watts in pieces:
        totals[max(0, bisect_right(minimums, watts) - 1)] += seconds
    return {'ftp': ftp, 'seconds': [round(total, 1) for total in totals]}


def _shares(record, ftp):
    """Share of zoned time per zone from a saved record, or None when it was zoned with another FTP."""
    if not isinstance(record, dict) or record.get('ftp') != ftp:
        return None
    seconds = record.get('seconds')
    if not isinstance(seconds, list) or len(seconds) != len(POWER_LEVELS) or not all(_number(v) for v in seconds):
        return None
    total = sum(seconds)
    return [value / total for value in seconds] if total else None


def past_zone_shares(ride, record):
    """The rider's usual share of time in each power zone, averaged over their rides in the PAST_ZONE_DAYS
    before this one, beside this ride's share from `record`. Every ride counts with the zones of the FTP
    in force on its day; a ride saved under an FTP since replaced for that day is left out until reopened.
    None without a confirmed FTP."""
    athlete = ride.athlete
    if not athlete.performance_data_confirmed or not ride.started_at:
        return None
    ftp_at = athlete.setting_lookup('ftp')
    rows = _past_rides(ride).filter(best_efforts__power_zones__has_key='seconds').values_list(
        'started_at', 'best_efforts__power_zones')
    sums, rides = None, 0
    for started, saved in rows.iterator():
        ftp, _ = ftp_at(started)
        shares = _shares(saved, ftp) if ftp else None
        if shares is None:
            continue
        sums = shares if sums is None else [a + b for a, b in zip(sums, shares)]
        rides += 1
    own = _shares(record, ftp_at(ride.started_at)[0])
    labels = [label for label, _, _ in POWER_LEVELS]
    return {'days': PAST_ZONE_DAYS, 'rides': rides,
            'zones': [{'zone': label, 'pct': round(100 * total / rides, 1),
                       'this_ride_pct': round(100 * own[index], 1) if own else None}
                      for index, (label, total) in enumerate(zip(labels, sums))] if rides else []}


def w_prime_record(balance):
    """{'low_pct', 'cp_watts', 'capacity_kj'}: the lowest modeled W′ balance as a share of capacity."""
    if not balance or not balance.get('capacity_kj'):
        return None
    return {'low_pct': round(100 * balance['minimum_kj'] / balance['capacity_kj'], 1),
            'cp_watts': balance['cp_watts'], 'capacity_kj': balance['capacity_kj']}


def w_prime_past(ride, record):
    """How deep this ride's W′ balance went against the rider's modeled rides in the PAST_ZONE_DAYS
    before it: {'days', 'rides', 'deeper_than', 'shallower_than', 'lowest_pct'}. Only races and rides with a planned
    workout are modeled, once their timeline is opened. None when this ride has no estimate."""
    if not record or not ride.started_at:
        return None
    rows = _past_rides(ride).filter(best_efforts__w_prime_low__has_key='low_pct').values_list(
        'best_efforts__w_prime_low', flat=True)
    lows = [saved['low_pct'] for saved in rows.iterator()
            if isinstance(saved, dict) and _number(saved.get('low_pct'))]
    return {'days': PAST_ZONE_DAYS, 'rides': len(lows), 'low_pct': record['low_pct'],
            'deeper_than': sum(low > record['low_pct'] for low in lows),
            # Earlier rides that went deeper still; the rest tie this ride's low point.
            'shallower_than': sum(low < record['low_pct'] for low in lows),
            'lowest_pct': min(lows) if lows else None}


# Records a fresh calculation can withdraw: a missing W′ estimate clears the saved low point, so later
# rides never rank against an estimate the ride's own recording no longer gives. A missing power-zone
# record is only skipped, since a recording without zoned power says nothing new about the zones.
# The same for out-and-back passes the recording no longer gives.
CLEARED_WHEN_MISSING = ('w_prime_low', 'drag_runs')
# Records saved even when empty: no aerobic decoupling (no steady hour) is itself the result, so the ride isn't
# fetched again to work it out. The same for watts at each heart rate when no minute counts, and for pedalling when the
# rider never pedalled.
SAVED_WHEN_EMPTY = ('aerobic_decoupling', 'power_at_heart_rate', 'pedalling')


def save_timeline_records(ride, records, consent_at):
    """Keeps records worked out from a ride's own samples (power and heart-rate zone seconds, lowest W′
    balance, aerobic decoupling, repeatability, watts at each heart rate, conditions, pedalling, out-and-back passes) for comparisons with later rides. Only rides already analysed are touched (not a provider's
    unavailable or denied marker), so an unanalysed ride stays queued. Empty records are skipped, a zone
    record without zoned time too, and nothing is saved when health-data consent changed since
    `consent_at` (the consent the samples were fetched under). Returns whether the ride now holds them."""
    from django.db import transaction
    from training.models import Activity, Athlete
    # A zone record without zoned time says nothing new, so it never replaces a saved one.
    records = {key: None if key.endswith('_zones') and record and not sum(record['seconds']) else record
               for key, record in records.items()}
    cleared = [key for key in CLEARED_WHEN_MISSING if key in records and not records[key]]
    records = {key: record for key, record in records.items() if record or key in SAVED_WHEN_EMPTY}
    if not (records or cleared) or consent_at is None:
        return False
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
        if locked is None or locked.health_data_consent_at != consent_at:
            return False
        if 'heart_rate_zones' in records and not heart_rate_record_current(locked, ride.started_at,
                                                                            records['heart_rate_zones']):
            records = {key: record for key, record in records.items() if key != 'heart_rate_zones'}
            if not records and not cleared:
                return False
        efforts = Activity.objects.select_for_update().filter(pk=ride.pk).values_list('best_efforts', flat=True).first()
        # Never an unanalysed ride (it stays queued) or a provider marker; a heart-rate-only ride is fine.
        from .best_efforts import DENIED, UNAVAILABLE
        if not isinstance(efforts, dict) or efforts in (UNAVAILABLE, DENIED) or efforts.get('corrected_sensors'):
            return False
        if records.get('repeatability'):
            from .repeatability import kept_result
            records = {**records, 'repeatability': kept_result(efforts.get('repeatability'), records['repeatability'])}
        changed = {key: record for key, record in records.items() if efforts.get(key) != record}
        removed = [key for key in cleared if key in efforts]
        if changed or removed:
            kept = {key: value for key, value in efforts.items() if key not in removed}
            Activity.objects.filter(pk=ride.pk).update(best_efforts={**kept, **changed})
        return True


def past_heart_rate_shares(ride, record):
    """The rider's usual share of time in each heart-rate zone over their rides in the PAST_ZONE_DAYS before
    this one, beside this ride's share from `record`. Each ride counts when its record was zoned with the
    heart-rate zones in force on its own day (the dated history), as power uses each day's FTP, so a
    change of zones doesn't restart the comparison. None without heart-rate zones for this ride's day."""
    if not ride.started_at:
        return None
    zones_at = ride.athlete.heart_rate_zones_lookup()

    def bounds_on(moment):
        return [[zone['min'], zone['max']] for zone in parse_heart_rate_zones(zones_at(moment))]
    zones = parse_heart_rate_zones(zones_at(ride.started_at))
    if not zones:
        return None
    rows = _past_rides(ride).filter(best_efforts__heart_rate_zones__has_key='seconds').values_list(
        'started_at', 'best_efforts__heart_rate_zones')

    def shares(saved, bounds):
        if not isinstance(saved, dict) or not bounds or saved.get('bounds') != bounds:
            return None
        seconds = saved.get('seconds')
        if not isinstance(seconds, list) or len(seconds) != len(bounds) or not all(_number(v) for v in seconds):
            return None
        total = sum(seconds)
        return [value / total for value in seconds] if total else None

    sums, rides = None, 0
    for started, saved in rows.iterator():
        found = shares(saved, bounds_on(started))
        # Zones compare by number (Z1, Z2, ...), so only rides with as many zones as this one's day count.
        if found is None or len(found) != len(zones):
            continue
        sums = found if sums is None else [a + b for a, b in zip(sums, found)]
        rides += 1
    own = shares(record, [[zone['min'], zone['max']] for zone in zones])
    return {'days': PAST_ZONE_DAYS, 'rides': rides,
            'zones': [{'zone': zone['zone'], 'pct': round(100 * total / rides, 1),
                       'this_ride_pct': round(100 * own[index], 1) if own else None}
                      for index, (zone, total) in enumerate(zip(zones, sums))] if rides else []}
