"""Time-weighted training zones from usable power and HR intervals."""
from bisect import bisect_right
from collections import defaultdict
from itertools import pairwise
from math import floor

from .best_efforts import MAX_SAMPLE_GAP, POWER_BIN_WATTS, _number, pause_check, power_bins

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
    hr = _heart_rate_zones(athlete)
    paused = pause_check(pauses)
    power_totals, hr_totals = [0.0] * len(power), [0.0] * len(hr)
    power_minimums = [zone['min'] for zone in power]
    hr_minimums = [zone['min'] for zone in hr]
    heart_rate_bins = defaultdict(float)
    power_seconds = heart_rate_seconds = 0.0
    power_pieces = []
    for (start, values), (end, _) in pairwise(samples):
        seconds = end - start
        if not 0 < seconds <= MAX_SAMPLE_GAP or paused(start, end):
            continue
        watts, bpm = values[power_index], values[heart_rate_index]
        if watts is not None:
            power_seconds += seconds
            power_pieces.append((seconds, watts))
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
        'power': {**summary(power, power_totals, power_seconds, power_basis), 'bins': power_bins(power_pieces)},
        'heart_rate': {**summary(hr, hr_totals, heart_rate_seconds, 'Saved heart-rate zones' if hr else None),
                       'bpm_seconds': {bpm: round(secs, 3) for bpm, secs in heart_rate_bins.items()}},
    }


# Past rides compared with a ride: those in this many days before it.
PAST_ZONE_DAYS = 90


def zone_seconds_from_bins(bins, ftp):
    """Seconds in each power zone for an FTP, from saved POWER_BIN_WATTS bands placed by their middle."""
    zones = power_zone_limits(int(ftp))
    minimums = [zone['min'] for zone in zones]
    totals = [0.0] * len(zones)
    for lower, seconds in bins.items():
        index = bisect_right(minimums, int(lower) + POWER_BIN_WATTS / 2) - 1
        if index >= 0 and _number(seconds):
            totals[index] += seconds
    return totals


def zone_shares_from_bins(bins, ftp):
    """Fraction of zoned time in each power zone, or None when the bands hold no zoned time."""
    totals = zone_seconds_from_bins(bins, ftp)
    recorded = sum(totals)
    return [total / recorded for total in totals] if recorded else None


def past_zone_shares(ride, bins):
    """The rider's usual share of time in each power zone, averaged over their rides in the PAST_ZONE_DAYS
    before this one, each ride's zones set by the FTP in force on its day, beside this ride's share
    worked out the same way from its own bands (`bins`), so both sides classify time alike.
    None without a confirmed FTP."""
    from .trends import cycling_rides
    from datetime import timedelta
    athlete = ride.athlete
    if not athlete.performance_data_confirmed or not ride.started_at:
        return None
    ftp_at = athlete.setting_lookup('ftp')
    rows = (cycling_rides(athlete, 'all').exclude(pk=ride.pk)
            .filter(started_at__lt=ride.started_at, started_at__gte=ride.started_at - timedelta(days=PAST_ZONE_DAYS))
            .values_list('started_at', 'best_efforts'))
    sums, rides = None, 0
    own_bins = bins
    for started, efforts in rows.iterator():
        bins = efforts.get('power_bins') if isinstance(efforts, dict) else None
        ftp, _ = ftp_at(started)
        shares = zone_shares_from_bins(bins, ftp) if isinstance(bins, dict) and bins and ftp and ftp >= 10 else None
        if shares is None:
            continue
        sums = shares if sums is None else [a + b for a, b in zip(sums, shares)]
        rides += 1
    labels = [label for label, _, _ in POWER_LEVELS]
    ftp, _ = ftp_at(ride.started_at)
    own = zone_shares_from_bins(own_bins, ftp) if own_bins and ftp and ftp >= 10 else None
    return {'days': PAST_ZONE_DAYS, 'rides': rides,
            'zones': [{'zone': label, 'pct': round(100 * total / rides, 1),
                       'this_ride_pct': round(100 * own[index], 1) if own else None}
                      for index, (label, total) in enumerate(zip(labels, sums))] if rides else []}


def save_power_bins(ride, bins):
    """Keeps a ride's time at power from its timeline when its saved analysis predates power bands.
    Only rides already analysed with power are touched, so an unanalysed ride stays in the analysis queue."""
    from django.db import transaction
    from training.models import Activity
    if not bins:
        return
    with transaction.atomic():
        efforts = Activity.objects.select_for_update().filter(pk=ride.pk).values_list('best_efforts', flat=True).first()
        if isinstance(efforts, dict) and efforts.get('power') and 'power_bins' not in efforts:
            Activity.objects.filter(pk=ride.pk).update(best_efforts={**efforts, 'power_bins': bins})
