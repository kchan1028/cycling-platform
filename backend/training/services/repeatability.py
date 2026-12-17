"""How often a rider repeats hard efforts on a ride, and how long they hold threshold.

Each ride's result is worked out from its power when it is analysed and saved under best_efforts['repeatability'],
so the season chart never fetches recordings. The values that decide what counts live in analysis_rules.py.
"""
from datetime import timedelta
from math import ceil

from . import analysis_rules as rules
from .best_efforts import REPEATABILITY as KEY
from .season_analysis import w_prime_track
from .trends import cycling_rides


def hard_efforts(spans, cp, capacity):
    """Average power over the time above CP of each hard effort in (start, end, watts) spans, in order.

    An effort is a stretch above CP; easing to CP or below for MATCH_MIN_GAP_SECONDS (a recording gap counts)
    ends it. It is hard when W′ balance falls by MATCH_W_PRIME_DROP of W′ during it, or when it averages
    MATCH_CP_SHARE × CP over at least MATCH_MIN_SECONDS above CP."""
    efforts = []

    def close(effort):
        seconds, work, top, low = effort
        average = work / seconds
        drained = (top - low) / capacity >= rules.MATCH_W_PRIME_DROP
        strong = seconds >= rules.MATCH_MIN_SECONDS and average >= rules.MATCH_CP_SHARE * cp
        if drained or strong:
            efforts.append(average)

    current = None   # [seconds above CP, joules above CP, balance before it, lowest balance in it]
    before, below, previous_end = capacity, 0.0, None
    for (start, end, power), balance in zip(spans, w_prime_track(spans, cp, capacity)):
        if previous_end is not None and start > previous_end:
            below += start - previous_end
        if power > cp:
            if current is not None and below >= rules.MATCH_MIN_GAP_SECONDS:
                close(current)
                current = None
            if current is None:
                current = [0.0, 0.0, before, balance]
            current[0] += end - start
            current[1] += power * (end - start)
            current[3] = min(current[3], balance)
            below = 0.0
        else:
            below += end - start
        before, previous_end = balance, end
    if current is not None:
        close(current)
    return efforts


def longest_stretch(spans, watts):
    """Seconds of the longest continuous stretch at or above `watts`. Dips below it of TTE_MAX_DIP_SECONDS or
    less don't end a stretch; a longer dip, a pause or a recording gap does. A stretch ends at its last second
    at or above `watts`."""
    best, run_start, last_above, dip, previous_end = 0.0, None, None, 0.0, None
    for start, end, power in spans:
        if run_start is not None and start != previous_end:
            best, run_start = max(best, last_above - run_start), None
        if power >= watts:
            if run_start is None:
                run_start = start
            last_above, dip = end, 0.0
        elif run_start is not None:
            dip += end - start
            if dip > rules.TTE_MAX_DIP_SECONDS:
                best, run_start = max(best, last_above - run_start), None
        previous_end = end
    if run_start is not None:
        best = max(best, last_above - run_start)
    return round(best)


def repeatability_record(spans, ftp=None, model=None):
    """The ride's saved result from its (start, end, watts) power spans, the FTP in force that day and its
    ride_power_model (CP and W′). Hard efforts need CP and W′; time to exhaustion uses FTP, else CP. Values it
    can't work out are None. None when the ride has no power."""
    if not spans:
        return None
    cp = model['cp_watts'] if model else None
    capacity = model['w_prime_joules'] if model else None
    record = {'cp_watts': round(cp) if cp else None, 'w_prime_kj': round(capacity / 1000, 1) if capacity else None,
              'hard_efforts': None, 'effort_watts': [], 'fade_pct': None}
    if cp and capacity:
        efforts = hard_efforts(spans, cp, capacity)
        record['hard_efforts'] = len(efforts)
        record['effort_watts'] = [round(watts) for watts in efforts[:rules.FADE_EFFORT]]
        if len(efforts) >= rules.FADE_EFFORT:
            first, last = efforts[0], efforts[rules.FADE_EFFORT - 1]
            record['fade_pct'] = round(100 * (first - last) / first, 1)
    base, basis = (ftp, 'ftp') if ftp else (cp, 'cp') if cp else (None, None)
    # Whole watts, rounded up, so the watts shown are exactly the cutoff the stretch was timed against.
    threshold = ceil(round(rules.TTE_SHARE * base, 6)) if base else None   # round off float noise first
    record.update({'threshold_basis': basis, 'threshold_watts': threshold,
                   'tte_seconds': longest_stretch(spans, threshold) if threshold else None})
    return record


def kept_result(saved, fresh):
    """The result to save over `saved`: `fresh`, unless it was worked out without the critical power `saved` had
    (the model for that date is gone), since that would drop its hard efforts."""
    if isinstance(saved, dict) and saved.get('cp_watts') is not None and isinstance(fresh, dict) and fresh.get('cp_watts') is None:
        return saved
    return fresh


def ride_thresholds(athlete, started_at):
    """(FTP, ride_power_model) in force when a ride started, for repeatability_record."""
    from .ride_zones import ride_ftp
    from .season_analysis import ride_power_model
    return ride_ftp(athlete, started_at)[0], ride_power_model(athlete, started_at)


def rule_values():
    return {'w_prime_drop_pct': round(100 * rules.MATCH_W_PRIME_DROP), 'cp_share_pct': round(100 * rules.MATCH_CP_SHARE),
            'min_seconds': rules.MATCH_MIN_SECONDS, 'gap_seconds': rules.MATCH_MIN_GAP_SECONDS,
            'fade_effort': rules.FADE_EFFORT, 'tte_share_pct': round(100 * rules.TTE_SHARE),
            'tte_dip_seconds': rules.TTE_MAX_DIP_SECONDS, 'tte_min_minutes': rules.TTE_MIN_MINUTES,
            'days': rules.REPEATABILITY_DAYS, 'recent_days': rules.REPEATABILITY_RECENT_DAYS,
            'confirmed': rules.confirmed('repeatability')}


def repeatability_season(athlete, now):
    """Every ride with power from the last REPEATABILITY_DAYS, oldest first, with its saved hard efforts, fade
    and time to exhaustion (None below TTE_MIN_MINUTES), and counts of rides left out and why."""
    rows = cycling_rides(athlete, 'all').filter(
        started_at__gte=now - timedelta(days=rules.REPEATABILITY_DAYS), started_at__lte=now,
        best_efforts__has_key='power',
    ).order_by('started_at', 'pk').values_list('pk', 'name', 'started_at', 'best_efforts')
    from .challenges import athlete_zone
    zone = athlete_zone(athlete)
    from .effort_backfill import REPEATABILITY_UNAVAILABLE
    rides, waiting, gone, no_cp, no_threshold = [], 0, 0, 0, 0
    for pk, name, started_at, efforts in rows.iterator():
        record = efforts.get(KEY) if isinstance(efforts, dict) else None
        if not isinstance(record, dict):
            # A refresh that found no recording left (or none with power) can't be worked out by opening the ride.
            if isinstance(efforts, dict) and efforts.get(REPEATABILITY_UNAVAILABLE):
                gone += 1
            else:
                waiting += 1
            continue
        no_cp += record.get('hard_efforts') is None
        no_threshold += record.get('tte_seconds') is None
        tte = record.get('tte_seconds')
        rides.append({
            'id': pk, 'name': name or 'Ride', 'date': started_at.astimezone(zone).date().isoformat(),
            'hard_efforts': record.get('hard_efforts'), 'effort_watts': record.get('effort_watts') or [],
            'fade_pct': record.get('fade_pct'), 'cp_watts': record.get('cp_watts'),
            'tte_seconds': tte if tte is not None and tte >= rules.TTE_MIN_MINUTES * 60 else None,
            'threshold_watts': record.get('threshold_watts'), 'threshold_basis': record.get('threshold_basis'),
        })
    return {'today': now.astimezone(zone).date().isoformat(), 'rides': rides,
            'left_out': {'not_worked_out': waiting, 'no_recording': gone, 'no_cp': no_cp, 'no_threshold': no_threshold},
            'rules': rule_values()}
