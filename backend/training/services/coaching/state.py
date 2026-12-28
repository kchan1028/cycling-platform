"""Athlete state: what the data says about current fitness, before any plan.

Assessments are coach interpretations ('coach'), each carrying the calculated
evidence it rests on. Observations describe, never diagnose."""
import re
from datetime import timedelta

from . import metrics
from .types import STRENGTH_SPORTS, AthleteState, Sourced, Zones

LOW_WEEK_SHARE = 0.3          # a week under 30% of the 8-week average (min 1 h) is a gap
FTP_STALE_20MIN = 0.85        # best 20-min below 85% of FTP ...
FTP_STALE_5MIN = 1.05         # ... and best 5-min below 105% of FTP -> FTP looks out of date
HEALTH_WORDS = re.compile(r'\b(surgery|surgical|injur\w*|sick|illness|ill|covid|flu|crash\w*|concussion|fractur\w*|'
                          r'detachment|hospital\w*|physio\w*|doctor)\b', re.IGNORECASE)
MISSING_FROM_STRAVA = ('normalized power, TSS, CTL/ATL/TSB, HRV, sleep and readiness are not available from '
                       'Strava, so none of them are shown or used.')


def fmt_hours(hours):
    minutes = round(hours * 60)
    return f'{minutes // 60} h {minutes % 60:02d} min' if minutes >= 60 else f'{minutes} min'


def pct_change(new, old):
    if not old:
        return None
    return (new - old) / old


def _ftp_status(zones, bests, data_gaps):
    if not zones.ftp:
        data_gaps.append('No FTP in Strava, so power targets are not used.')
        return 'missing', 'No FTP is set in Strava.'
    if zones.ftp_is_estimated:
        return 'estimated', f'Strava estimated this FTP ({zones.ftp} W) rather than you setting it.'
    best20, best5 = bests.get('20min'), bests.get('5min')
    if best20 is None and best5 is None:
        data_gaps.append('No power best efforts in the last 8 weeks to check FTP against.')
        return 'current', f'FTP {zones.ftp} W (no recent power to check it against).'
    if best20 is not None and best20 < FTP_STALE_20MIN * zones.ftp and (best5 or 0) < FTP_STALE_5MIN * zones.ftp:
        since = f' It has been {zones.ftp} W since at least {zones.ftp_unchanged_since:%b %-d, %Y}.' if zones.ftp_unchanged_since else ''
        return 'possibly_stale', (
            f'Best 20-min power in 8 weeks is {best20} W ({best20 / zones.ftp:.0%} of FTP) and best 5-min is '
            f'{best5 or "n/a"} W. A current FTP of {zones.ftp} W would normally come with 5-min power well above it.{since}')
    return 'current', f'Recent best efforts are consistent with FTP {zones.ftp} W.'


def build_state(activities, zones: Zones, week_start, profile=None) -> AthleteState:
    profile = profile or {}
    activities = sorted(activities, key=lambda a: a.started_at)
    weeks = metrics.week_summaries(activities, week_start, zones)
    w = metrics.windows(weeks)
    window_start = week_start - timedelta(weeks=metrics.WEEKS)
    rides8 = metrics.rides_between(activities, window_start, week_start)
    rides14 = metrics.rides_between(activities, week_start - timedelta(days=14), week_start)
    rides7 = metrics.rides_between(activities, week_start - timedelta(days=7), week_start)
    bests = metrics.power_bests(rides8)
    data_gaps = [f'Not available: {MISSING_FROM_STRAVA}']

    ftp_status, ftp_detail = _ftp_status(zones, bests, data_gaps)
    if ftp_status == 'current':
        target_mode = 'power'
    else:
        target_mode = 'hr' if zones.hr_zones else 'rpe'
    if not zones.hr_zones:
        data_gaps.append('No heart-rate zones, so HR targets are not used. Add your threshold heart rate in Profile to get them.')
    no_hr = [r for r in rides8 if not r.avg_hr]
    if rides8 and no_hr:
        data_gaps.append(f'Heart rate missing on {len(no_hr)} of {len(rides8)} rides in the last 8 weeks.')
    if rides8 and not any(r.avg_watts for r in rides8):
        data_gaps.append('No power data on any ride in the last 8 weeks.')
    if not rides8:
        data_gaps.append('No rides in the last 8 weeks: the plan starts conservatively and cannot be personalised further.')

    low_threshold = max(1.0, LOW_WEEK_SHARE * w['avg8_hours'])
    low_weeks = [wk for wk in weeks[-6:] if wk.ride_hours < low_threshold]
    longest14 = max((r.moving_seconds for r in rides14), default=0)
    longest8 = max(rides8, key=lambda r: r.moving_seconds, default=None)
    last_ride = max(rides8, key=lambda r: r.started_at, default=None)
    strength8 = [a for a in activities if a.sport_type in STRENGTH_SPORTS and window_start <= a.day < week_start]
    strength4 = [a for a in strength8 if a.day >= week_start - timedelta(weeks=4)]

    # --- assessments (coach interpretation of calculated evidence)
    if not rides8:
        fitness = Sourced('Fitness', 'unknown', 'coach', 'No rides in the last 8 weeks.')
    elif low_weeks or w['avg4_hours'] < 0.75 * w['prior4_hours']:
        evidence = [f"last 4 weeks averaged {fmt_hours(w['avg4_hours'])}/week vs {fmt_hours(w['prior4_hours'])} the 4 weeks before"]
        if low_weeks:
            evidence.append(f"{len(low_weeks)} of the last 6 weeks had under {fmt_hours(low_threshold)} of riding")
        fitness = Sourced('Fitness', 'rebuilding', 'coach', '; '.join(evidence) + '.')
    elif w['avg4_hours'] >= 1.1 * w['prior4_hours']:
        strong = w['avg4_hours'] >= 8 and w['avg4_ride_days'] >= 4
        fitness = Sourced('Fitness', 'strong' if strong else 'building', 'coach',
                          f"last 4 weeks averaged {fmt_hours(w['avg4_hours'])}/week, up from {fmt_hours(w['prior4_hours'])}.")
    else:
        fitness = Sourced('Fitness', 'maintaining', 'coach',
                          f"last 4 weeks ({fmt_hours(w['avg4_hours'])}/week) are close to the 4 before ({fmt_hours(w['prior4_hours'])}).")

    days = w['avg4_ride_days']
    consistency = Sourced('Training consistency', 'low' if days < 2.5 else 'moderate' if days < 4 else 'good', 'coach',
                          f"{days:.1f} riding days/week over the last 4 weeks; {w['weekday_ride_days_4w']} of the "
                          f"{w['ride_days_4w']} riding days fell on Monday–Friday.")

    ratio = w['last7_hours'] / w['avg8_hours'] if w['avg8_hours'] else None
    if ratio is None:
        load_value = 'unknown'
    elif ratio < 0.8:
        load_value = 'low'
    elif ratio < 1.15:
        load_value = 'appropriate'
    elif ratio < 1.5:
        load_value = 'increasing'
    else:
        load_value = 'high'
    recent_load = Sourced('Recent load', load_value, 'coach',
                          f"last 7 days {fmt_hours(w['last7_hours'])} vs 8-week average {fmt_hours(w['avg8_hours'])}/week"
                          + (f" ({pct_change(w['last7_hours'], w['avg8_hours']):+.0%})" if ratio is not None else '')
                          + f"; 4-week average {fmt_hours(w['avg4_hours'])}/week.")

    if w['last14_ride_days'] == 0:
        intensity_value, detail = 'unknown', 'No rides in the last 14 days.'
    else:
        share = w['last14_hard_days'] / w['last14_ride_days']
        if w['last14_hard_days'] == 0:
            intensity_value = 'insufficient'
        elif share >= 0.6 and w['last14_hard_days'] >= 2:
            intensity_value = 'high'
        else:
            intensity_value = 'appropriate'
        detail = (f"{w['last14_hard_days']} of {w['last14_ride_days']} riding days in the last 14 days were hard "
                  f"(by relative effort, HR, power or how you titled the ride); {w['last14_easy_rides']} easy rides.")
    intensity = Sourced('Intensity exposure', intensity_value, 'coach', detail)

    volume_value = 'low' if w['avg4_hours'] < 5 else 'appropriate' if w['avg4_hours'] <= 10 else 'high'
    endurance = Sourced('Endurance volume', volume_value, 'coach',
                        f"{fmt_hours(w['avg4_hours'])}/week over the last 4 weeks; longest ride in the last 14 days "
                        f"{fmt_hours(longest14 / 3600)}.")

    # --- snapshot (Strava totals vs calculated values)
    last7 = weeks[-1]
    snapshot = {
        'last_8_weeks': [
            Sourced('Average cycling', f"{fmt_hours(w['avg8_hours'])}/week", 'calculated', 'Mean of 8 Monday–Sunday weeks, including weeks with no riding.'),
            Sourced('Average rides', f"{w['avg8_rides']:.1f}/week", 'calculated'),
            Sourced('Average climbing', f"{w['avg8_elevation']:.0f} m/week", 'calculated'),
            Sourced('Weekly hours', ', '.join(f'{wk.ride_hours:.1f}' for wk in weeks), 'strava', 'Oldest to newest.'),
            Sourced('Longest ride', fmt_hours(longest8.moving_seconds / 3600) if longest8 else 'none', 'strava',
                    f'{longest8.name} ({longest8.day:%b %-d})' if longest8 else ''),
            Sourced('Hard riding days', sum(wk.hard_days for wk in weeks), 'calculated'),
            Sourced('Strength sessions', len(strength8), 'strava',
                    f'Last on {max(strength8, key=lambda a: a.day).day:%b %-d}' if strength8 else 'None recorded.'),
            Sourced('Best 20-min / 5-min power', f"{bests.get('20min', 'n/a')} W / {bests.get('5min', 'n/a')} W", 'strava'),
        ],
        'last_7_days': [
            Sourced('Cycling', fmt_hours(last7.ride_hours), 'strava'),
            Sourced('Change vs 4-week average', f"{pct_change(last7.ride_hours, w['avg4_hours']):+.0%}" if w['avg4_hours'] else 'n/a', 'calculated'),
            Sourced('Rides', last7.rides, 'strava'),
            Sourced('Hard days', last7.hard_days, 'calculated'),
            Sourced('Long ride', fmt_hours(last7.longest_ride_seconds / 3600) if last7.longest_ride_seconds else 'none', 'strava'),
            Sourced('Rest days', 7 - last7.ride_days, 'calculated'),
            Sourced('Climbing', f'{last7.elevation_m:.0f} m', 'strava'),
            Sourced('Relative effort', sum(r.relative_effort or 0 for r in rides7) or 'n/a', 'strava'),
        ],
    }

    # --- observations: describe what the data shows, never a cause
    observations = []
    if zones.hr_zones and zones.ftp:
        z2 = zones.hr_zones[1]
        paired = [r for r in rides14 if r.avg_hr and r.avg_watts]
        high = [r for r in paired if r.avg_hr >= (z2[0] + z2[1]) / 2 and r.avg_watts < 0.6 * zones.ftp]
        if len(high) >= 2:
            observations.append(Sourced(
                'Heart rate vs power', 'observed', 'coach',
                'On ' + ', '.join(f'{r.day:%b %-d} ({r.avg_hr:.0f} bpm at {r.avg_watts:.0f} W)' for r in high)
                + f' average heart rate sat in the upper half of your zone 2 or above while average power was under 60% of '
                f'the {zones.ftp} W FTP. That is an observation to watch on easy rides this week, not a diagnosis; heat, '
                'terrain, stops and time off the bike can all play a part.'))
    flagged = [a for a in activities if window_start <= a.day < week_start and HEALTH_WORDS.search(f'{a.name} {a.description}')]
    if flagged:
        words = sorted({HEALTH_WORDS.search(f'{a.name} {a.description}').group(0).lower() for a in flagged})
        observations.append(Sourced(
            'Your notes', 'mentioned', 'coach',
            f"Your Strava notes mention {', '.join(repr(word) for word in words)} "
            f"({', '.join(f'{a.day:%b %-d}' for a in sorted(flagged, key=lambda a: a.day))}). This plan does not know "
            'about any medical restrictions; follow the advice of whoever is treating you, which takes priority over it.'))

    cadence = metrics.cadence_range(rides8)
    recent = rides8[-6:]
    hard_long_day = _hard_long_weekday(recent, zones)
    facts = {
        **w,
        'low_weeks': len(low_weeks),
        'longest14_minutes': round(longest14 / 60),
        'long_weekday': metrics.long_ride_weekday(rides8),
        'hard_long_weekday': hard_long_day,
        'hard_long_examples': [_ride_fact(r, zones) for r in recent
                               if hard_long_day is not None and r.day.weekday() == hard_long_day and r.moving_seconds >= 5400],
        'last_weekend': [_ride_fact(r, zones) for r in rides7 if r.day.weekday() >= 5],
        'cadence_notes': sum(1 for a in rides8 if 'cadence' in (a.description or '').lower() or 'cadence' in a.name.lower()),
        'last_ride': _ride_fact(last_ride, zones),
        'cadence': cadence,
        'last7_ride_days': last7.ride_days,
        'last7_hard_days': last7.hard_days,
        'last7_elevation': last7.elevation_m,
        'strength_8w': len(strength8),
        'strength_4w': len(strength4),
        'last_strength': max((a.day for a in strength8), default=None),
        'race_in_days': (profile['a_race_date'] - week_start).days if profile.get('a_race_date') else None,
        # A B race this week (from the calendar) gets a short taper; C races change nothing.
        'b_race_in_days': (profile['b_race'][0] - week_start).days if profile.get('b_race') else None,
        'b_race_title': profile['b_race'][1] if profile.get('b_race') else None,
        # {weekday: race title} for A and B race days this week (0-6), and -1 / 7 for the
        # days just before and after it; the plan keeps race days free.
        'race_days': profile.get('race_days') or {},
        # {weekday: {'kind': 'heat' | 'altitude', 'day': n}} for camp days this week.
        'camp_days': profile.get('camp_days') or {},
        # The latest sick or injured spell from check-ins (check_in_flags.illness), or None.
        'illness': profile.get('illness'),
        'best20': bests.get('20min'),
        'best5': bests.get('5min'),
    }
    return AthleteState(
        as_of=week_start, zones=zones, ftp_status=ftp_status, target_mode=target_mode,
        assessments={'ftp': Sourced('FTP', ftp_status.replace('_', ' '), 'calculated', ftp_detail),
                     'fitness': fitness, 'consistency': consistency, 'recent_load': recent_load,
                     'intensity': intensity, 'endurance': endurance},
        snapshot=snapshot, observations=observations, data_gaps=data_gaps, facts=facts,
    )


def _ride_fact(ride, zones):
    if not ride:
        return None
    rating, reason = metrics.classify_ride(ride, zones)
    return {'day': ride.day, 'name': ride.name, 'minutes': round(ride.moving_seconds / 60), 'rating': rating,
            'reason': reason, 'relative_effort': ride.relative_effort, 'avg_hr': ride.avg_hr,
            'elevation_m': ride.elevation_m}


def _hard_long_weekday(rides, zones):
    """The weekday of the rider's recent long rides if they are usually hard
    (e.g. a weekly group ride), else None."""
    by_day = {}
    for ride in rides:
        if ride.moving_seconds >= 5400:
            by_day.setdefault(ride.day.weekday(), []).append(metrics.classify_ride(ride, zones)[0] == 'hard')
    candidates = [day for day, hard in by_day.items() if len(hard) >= 2 and sum(hard) >= 2]
    return min(candidates, key=lambda day: (day != 5, day)) if candidates else None
