"""Time in each power and heart-rate zone, week by week (Monday to Sunday in the rider's time zone), from the zone
seconds saved on each ride when it is analysed. Power counts with the six zones of the FTP in force on each ride's
day and heart rate with the zones in force on its day, so a change of FTP or zones never mixes two scales. Rides
whose zone time can't be counted are left out, and counted by reason."""
from collections import Counter
from datetime import datetime, time, timedelta
from math import log10

from django.utils import timezone

from training.services import analysis_rules as rules
from training.services.best_efforts import _number
from training.services.coaching.metrics import week_start_of
from training.services.ride_zones import POWER_LEVELS, parse_heart_rate_zones
from training.services.trends import cycling_rides

WEEKS = 12
MAX_WEEKS = 24
# The periods the zone distribution can be shown for, in weeks ending with the current one; all weeks shown is
# always offered as well.
PERIOD_WEEKS = (4, 8)
POWER_ZONES = [label for label, _, _ in POWER_LEVELS]
BANDS = {'power': rules.POLARIZATION_POWER_BANDS, 'heart_rate': rules.POLARIZATION_HEART_RATE_BANDS}
# Zone 3 (tempo) is the third zone in both scales.
ZONE_3 = 2


def _seconds(saved, length):
    seconds = saved.get('seconds') if isinstance(saved, dict) else None
    if isinstance(seconds, list) and len(seconds) == length and all(_number(value) for value in seconds):
        return seconds
    return None


def _power(ride, efforts, ftp_at):
    """(seconds per zone, None) when the ride's power counts, else (None, reason)."""
    saved = efforts.get('power_zones')
    ftp, _ = ftp_at(ride['started_at'])
    seconds = _seconds(saved, len(POWER_LEVELS))
    if seconds is not None and ftp and saved.get('ftp') == ftp:
        return seconds, None
    if ride['avg_power'] is None and not efforts.get('power') and saved is None:
        return None, 'no_power'
    if not ftp:
        return None, 'no_ftp'
    return None, 'old_ftp' if saved is not None else 'not_analysed'


def _heart_rate(ride, efforts, bounds_on, count):
    """(seconds per zone, None) when the ride's heart rate counts, else (None, reason)."""
    saved = efforts.get('heart_rate_zones')
    bounds = bounds_on(ride['started_at'])
    seconds = _seconds(saved, count)
    if seconds is not None and bounds and saved.get('bounds') == bounds:
        return seconds, None
    if ride['avg_hr'] is None and saved is None:
        return None, 'no_heart_rate'
    if not bounds:
        return None, 'no_zones'
    if len(bounds) != count:
        # Zoned correctly for its day, but on a scale with another number of zones: reopening won't change it.
        return None, 'other_zone_count'
    return None, 'old_zones' if saved is not None else 'not_analysed'


def weekly_zone_seconds(athlete, first, weeks, zone, ride_type='all', until=None):
    """Seconds in each zone for `weeks` weeks from the Monday `first`, oldest first. Returns
    {'week_starts', 'rides', 'power': {'zones', 'weeks', 'rides', 'left_out'}, 'heart_rate': {...}}: 'weeks' holds one
    list of seconds per zone for each week, 'rides' the rides counted and 'left_out' {reason: rides}. Heart rate uses
    as many zones as are in force today (or on the latest ride with zones); rides zoned with another count are left
    out as 'other_zone_count'. `ride_type` narrows the rides as on Training Analysis; `until` leaves out
    rides from that moment on. Block response (training dose
    against fitness) reads the high share from this."""
    starts = [first + timedelta(weeks=index) for index in range(weeks)]
    end = first + timedelta(weeks=weeks)
    last = datetime.combine(end, time.min, zone)
    rides = list(cycling_rides(athlete, ride_type).filter(
        started_at__gte=datetime.combine(first, time.min, zone), started_at__lt=min(last, until) if until else last,
    ).order_by('started_at').values('started_at', 'avg_power', 'avg_hr', 'best_efforts'))
    # Power zones need a confirmed FTP, as on the ride page.
    ftp_at = athlete.setting_lookup('ftp') if athlete.performance_data_confirmed else (lambda moment: (None, None))
    zones_at = athlete.heart_rate_zones_lookup()
    bounds_cache = {}

    def bounds_on(moment):
        if moment not in bounds_cache:
            bounds_cache[moment] = [[entry['min'], entry['max']] for entry in parse_heart_rate_zones(zones_at(moment))]
        return bounds_cache[moment]
    today_zones = bounds_on(timezone.now())
    count = len(today_zones) or next((len(bounds_on(ride['started_at'])) for ride in reversed(rides)
                                      if bounds_on(ride['started_at'])), 0)

    power = {start: [0.0] * len(POWER_LEVELS) for start in starts}
    heart = {start: [0.0] * count for start in starts}
    counted = {'power': 0, 'heart_rate': 0}
    left_out = {'power': Counter(), 'heart_rate': Counter()}
    for ride in rides:
        efforts = ride['best_efforts'] if isinstance(ride['best_efforts'], dict) else {}
        week = week_start_of(ride['started_at'].astimezone(zone).date())
        for metric, (seconds, reason), totals in (
                ('power', _power(ride, efforts, ftp_at), power),
                ('heart_rate', _heart_rate(ride, efforts, bounds_on, count), heart)):
            if seconds is None:
                left_out[metric][reason] += 1
                continue
            counted[metric] += 1
            totals[week] = [total + value for total, value in zip(totals[week], seconds)]

    def section(metric, labels, totals):
        return {'zones': labels, 'rides': counted[metric], 'left_out': dict(left_out[metric]),
                'weeks': [[round(value) for value in totals[start]] for start in starts]}
    return {'week_starts': starts, 'rides': len(rides),
            'power': section('power', POWER_ZONES, power),
            'heart_rate': section('heart_rate', [f'Z{index + 1}' for index in range(count)], heart)}


def zone_split(seconds, metric):
    """{'low', 'middle', 'high'}: shares (fractions) of zoned time in each polarization band, or None without zoned
    time or when the zones don't match the bands (heart rate with other than five zones)."""
    bands = BANDS[metric]
    if len(seconds) != 1 + max(max(positions) for positions in bands.values()):
        return None
    total = sum(seconds)
    if not total:
        return None
    return {band: sum(seconds[position] for position in positions) / total for band, positions in bands.items()}


def polarization(seconds, metric):
    """The polarization index for zone seconds over a period: {'index', 'polarized', 'low_pct', 'middle_pct',
    'high_pct'}, or None with too little zoned time or zones that don't map to the bands."""
    split = zone_split(seconds, metric)
    if split is None or sum(seconds) < rules.POLARIZATION_MIN_HOURS * 3600:
        return None
    low, middle, high = split['low'], split['middle'], split['high']
    # The floor stands in only for no middle time; a small middle share keeps its own value.
    index = round(log10(low / (middle or rules.POLARIZATION_MIDDLE_FLOOR) * high * 100), 2) if low and high else 0.0
    # Judged on the index as shown, so a shown 2.00 is never called above 2.00.
    return {'index': index, 'polarized': index > rules.POLARIZED_INDEX and low > high > middle,
            'low_pct': round(100 * low, 1), 'middle_pct': round(100 * middle, 1), 'high_pct': round(100 * high, 1)}


def _period(section, metric, weeks):
    seconds = [sum(week[position] for week in section['weeks'][-weeks:]) for position in range(len(section['zones']))]
    total = sum(seconds)
    return {'seconds': seconds,
            'pct': [round(100 * value / total, 1) for value in seconds] if total else [],
            'zone3_pct': round(100 * seconds[ZONE_3] / total, 1) if total and len(seconds) > ZONE_3 else None,
            'polarization': polarization(seconds, metric)}


def weekly_zone_time(athlete, today, zone, weeks=WEEKS):
    """The last `weeks` weeks of zone time, oldest first and ending with the current week, with the zone distribution
    and polarization index over the last 4 and 8 weeks and all weeks shown."""
    first = week_start_of(today) - timedelta(weeks=weeks - 1)
    data = weekly_zone_seconds(athlete, first, weeks, zone)
    periods = sorted({*(length for length in PERIOD_WEEKS if length < weeks), weeks})
    return {
        'today': today.isoformat(), 'rides': data['rides'],
        'rule_confirmed': rules.confirmed('polarization'),
        'rule': {'polarized_index': rules.POLARIZED_INDEX, 'middle_floor': rules.POLARIZATION_MIDDLE_FLOOR,
                 'min_hours': rules.POLARIZATION_MIN_HOURS,
                 'bands': {metric: {band: list(positions) for band, positions in bands.items()}
                           for metric, bands in BANDS.items()}},
        'weeks': [start.isoformat() for start in data['week_starts']],
        **{metric: {**{key: data[metric][key] for key in ('zones', 'rides', 'left_out', 'weeks')},
                    'periods': [{'weeks': length, **_period(data[metric], metric, length)} for length in periods]}
           for metric in ('power', 'heart_rate')},
    }
