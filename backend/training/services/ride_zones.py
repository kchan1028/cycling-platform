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


def _heart_rate_zones(athlete):
    settings = athlete.training_zones if isinstance(athlete.training_zones, dict) else {}
    zones = settings.get('hr_zones')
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


def ride_day(ride):
    """The ride's date in the rider's time zone."""
    from .challenges import athlete_zone
    return ride.started_at.astimezone(athlete_zone(ride.athlete)).date()


def ride_day_ftp(athlete, day):
    """(ftp, basis) for power zones on a ride's day: the FTP in force then, and which value that was.
    (None, basis) when no FTP is recorded for that day; (None, None) without a confirmed FTP."""
    if not athlete.performance_data_confirmed:
        return None, None
    ftp, since = athlete.setting_on('ftp', day) if day else (athlete.ftp, None)
    if ftp is None:
        return None, 'No FTP is recorded for the date of this ride.'
    if ftp < 10:
        return None, None
    if since:
        return ftp, f'FTP of {ftp:g} W, in use from {since:%-d %b %Y}'
    return ftp, f'FTP of {ftp:g} W (when it was set isn’t known)'


def time_in_zones(athlete, samples, pauses, *, power_index, heart_rate_index, day=None):
    ftp, power_basis = ride_day_ftp(athlete, day)
    power = power_zone_limits(int(ftp)) if ftp else []
    hr = _heart_rate_zones(athlete)
    paused = pause_check(pauses)
    power_totals, hr_totals = [0.0] * len(power), [0.0] * len(hr)
    power_minimums = [zone['min'] for zone in power]
    hr_minimums = [zone['min'] for zone in hr]
    heart_rate_bins = defaultdict(float)
    power_seconds = heart_rate_seconds = 0.0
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
            bpm = floor(bpm)
            if hr:
                index = bisect_right(hr_minimums, bpm) - 1
                if index >= 0 and (hr[index]['max'] is None or bpm < hr[index]['max']):
                    hr_totals[index] += seconds
            elif 0 < bpm <= 300:
                heart_rate_bins[bpm] += seconds

    def summary(zones, totals, recorded, basis):
        return {'zones': [{**zone, 'seconds': round(total, 3)} for zone, total in zip(zones, totals)],
                'recorded_seconds': round(recorded, 3),
                'outside_seconds': round(max(0, recorded - sum(totals)), 3), 'basis': basis}

    return {
        'power': summary(power, power_totals, power_seconds, power_basis),
        'heart_rate': {**summary(hr, hr_totals, heart_rate_seconds, 'Saved heart-rate zones' if hr else None),
                       'bpm_seconds': {bpm: round(secs, 3) for bpm, secs in heart_rate_bins.items()}},
    }
