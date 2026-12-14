"""Compare measured power and cadence with the rider's history before a ride."""
from datetime import timedelta

from .best_efforts import DENIED, DURATIONS, _number, recorded_effort
from .challenges import athlete_zone
from .trends import cycling_rides

METRICS = ('power', 'cadence')
RECENT = timedelta(days=90)
NEAR_BEST = 0.97


def ride_highlights(ride, recordings=None, live_only=()):
    cached = ride.best_efforts if isinstance(ride.best_efforts, dict) else {}
    current = {}
    for metric in METRICS:
        measured = (recordings or {}).get(metric, {})
        legacy = ride.power_bests if metric == 'power' else None
        for duration in DURATIONS:
            key = str(duration)
            saved = None if metric in live_only else recorded_effort(cached, legacy, metric, duration)
            live = measured.get(key)
            if live and (not saved or live['value'] >= saved['value']):
                best, offset = live['value'], live['start_seconds']
            elif saved:
                best, offset = saved['value'], None
            else:
                continue
            if best > 0:
                current[(metric, key)] = (best, offset)

    if not current:
        return []

    cutoff = ride.started_at - RECENT
    # One read, so the gap and the comparison can't see different rides.
    earlier = list(cycling_rides(ride.athlete, 'all').filter(started_at__lt=ride.started_at)
                   .values_list('started_at', 'source', 'strava_id', 'best_efforts', 'power_bests'))
    # A Strava ride without its own analysis is a gap: any of them could hold a better effort.
    # That covers rides never analysed, rides with only legacy power bests (no cadence), and rides
    # Strava refused (reconnecting can share them). A ride Strava deleted is gone for good.
    # A best is then proven only over the rides after the latest gap, and compared with them alone.
    gaps = [started for started, source, strava_id, efforts, _ in earlier
            if source == 'strava' and strava_id
            and (efforts is None or efforts == DENIED or (efforts or {}).get('sensor_refresh_pending'))]
    gap_end = max(gaps, default=None)
    recent_whole = gap_end is None or gap_end < cutoff  # the 90 days hold no gap

    if gap_end:
        # A label names a day, so it starts on the rider's day after the latest gap.
        zone = athlete_zone(ride.athlete)
        since_day = gap_end.astimezone(zone).date() + timedelta(days=1)
    all_time, recent = {}, {}
    for started, _, _, efforts, legacy in earlier:
        if (efforts is None and legacy is None) or (gap_end and started <= gap_end):
            continue
        for key in current:
            metric, seconds = key
            effort = recorded_effort(efforts, legacy, metric, seconds)
            if not effort or effort['value'] <= 0:
                continue
            value = effort['value']
            all_time[key] = max(value, all_time.get(key, 0))
            if recent_whole and started >= cutoff:
                recent[key] = max(value, recent.get(key, 0))

    if gap_end and since_day > ride.started_at.astimezone(zone).date():
        all_time = {}  # The gap ends the day of this ride: no whole day of analysed rides to claim.

    def history(scope):
        details = {'unanalysed_rides': len(gaps)}
        if scope == 'all_time' and gap_end:
            # Every ride after the gap was analysed, so the best holds from the label's day on.
            details.update(partial=True, since=since_day.isoformat())
        return details

    highlights = []
    for key, (value, offset) in current.items():
        lifetime, last_90 = all_time.get(key), recent.get(key)
        if lifetime is None:  # A first effort sets a benchmark but doesn't beat one.
            continue
        if value > lifetime:
            kind, scope, previous = 'best', 'all_time', lifetime
        elif last_90 is not None and value > last_90:
            kind, scope, previous = 'best', 'recent', last_90
        elif value >= lifetime * NEAR_BEST:
            kind, scope, previous = ('tied' if value == lifetime else 'near'), 'all_time', lifetime
        elif last_90 is not None and value >= last_90 * NEAR_BEST:
            kind, scope, previous = ('tied' if value == last_90 else 'near'), 'recent', last_90
        else:
            continue
        metric, seconds = key
        highlights.append({'metric': metric, 'seconds': int(seconds), 'value': value, 'previous_value': previous,
                           'kind': kind, 'scope': scope, 'start_seconds': offset if _number(offset) else None,
                           **history(scope)})

    return sorted(highlights, key=lambda item: (
        item['kind'] != 'best', item['scope'] != 'all_time', item['metric'] != 'power', item['seconds'],
    ))
