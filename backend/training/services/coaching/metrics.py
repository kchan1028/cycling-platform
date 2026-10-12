"""Training metrics from completed activities. Everything here is derived from
Strava-reported fields; nothing is estimated where Strava has no value."""
import re
from datetime import timedelta
from statistics import median

from .types import RUN_SPORTS, STRENGTH_SPORTS, ActivityRecord, WeekSummary, Zones

WEEKS = 8

# Words that mark a ride as an intensity session. The title may also say
# race/crit; the description may not, because riders mention other people's
# races there ("good luck to everyone racing today").
_INTENSITY = r'interval|intervals|vo2|vo2max|threshold|tempo|sweet ?spot|ftp test|hard|\d+\s*x\s*\d+'
TITLE_WORDS = re.compile(rf'\b(race|crit|criterium|{_INTENSITY})\b', re.IGNORECASE)
NOTE_WORDS = re.compile(rf'\b({_INTENSITY})\b', re.IGNORECASE)

# Relative effort per hour (Strava's HR-based load) bands.
RE_HARD_PER_HOUR = 80
RE_MODERATE_PER_HOUR = 50
# Average power as a share of FTP, used only when HR-based data is missing.
POWER_HARD = 0.75
POWER_MODERATE = 0.65


def week_start_of(day):
    return day - timedelta(days=day.weekday())


def classify_ride(ride: ActivityRecord, zones: Zones):
    """('hard' | 'moderate' | 'easy' | 'unknown', reason). Order: what the rider
    called it, then Strava relative effort, then average HR, then average power."""
    if TITLE_WORDS.search(ride.name or '') or NOTE_WORDS.search(ride.description or ''):
        return 'hard', 'title or notes describe intervals, a race or hard efforts'
    hours = ride.moving_seconds / 3600
    if ride.relative_effort is not None and ride.moving_seconds >= 1200:
        per_hour = ride.relative_effort / hours
        reason = f'relative effort {per_hour:.0f} per hour'
        if per_hour >= RE_HARD_PER_HOUR:
            return 'hard', reason
        return ('moderate' if per_hour >= RE_MODERATE_PER_HOUR else 'easy'), reason
    if ride.avg_hr and zones.hr_zones:
        z2, z3 = zones.hr_zones[1], zones.hr_zones[2]
        reason = f'average HR {ride.avg_hr:.0f} bpm'
        if ride.avg_hr >= z3[0]:
            return 'hard', reason
        return ('moderate' if ride.avg_hr >= (z2[0] + z2[1]) / 2 else 'easy'), reason
    if ride.avg_watts and zones.ftp:
        ratio = ride.avg_watts / zones.ftp
        reason = f'average power {ratio:.0%} of FTP'
        if ratio >= POWER_HARD:
            return 'hard', reason
        return ('moderate' if ratio >= POWER_MODERATE else 'easy'), reason
    return 'unknown', 'no relative effort, heart rate or power'


def week_summaries(activities, week_start, zones, weeks=WEEKS):
    """WeekSummary for each of the `weeks` Monday-Sunday weeks before
    `week_start`, oldest first. Weeks with no activity are kept (as zeros)."""
    first = week_start - timedelta(weeks=weeks)
    summaries = {first + timedelta(weeks=i): WeekSummary(start=first + timedelta(weeks=i)) for i in range(weeks)}
    ride_days, weekday_days, hard_days = ({ws: set() for ws in summaries} for _ in range(3))
    for activity in activities:
        ws = week_start_of(activity.day)
        if ws not in summaries:
            continue
        week = summaries[ws]
        if activity.is_ride:
            week.ride_seconds += activity.moving_seconds
            week.rides += 1
            week.distance_km += activity.distance_m / 1000
            if activity.elevation_m is None:
                week.elevation_known = False
            else:
                week.elevation_m += activity.elevation_m
            week.longest_ride_seconds = max(week.longest_ride_seconds, activity.moving_seconds)
            ride_days[ws].add(activity.day)
            if activity.day.weekday() < 5:
                weekday_days[ws].add(activity.day)
            rating, _ = classify_ride(activity, zones)
            if rating == 'hard':
                hard_days[ws].add(activity.day)
            elif rating == 'easy':
                week.easy_rides += 1
        elif activity.sport_type in RUN_SPORTS:
            week.run_seconds += activity.moving_seconds
        elif activity.sport_type in STRENGTH_SPORTS:
            week.strength_sessions += 1
    for ws, week in summaries.items():
        week.ride_days = len(ride_days[ws])
        week.weekday_ride_days = len(weekday_days[ws])
        week.hard_days = len(hard_days[ws])
    return [summaries[ws] for ws in sorted(summaries)]


def mean_of(values):
    values = list(values)
    return sum(values) / len(values) if values else 0


def windows(weeks):
    """Rolling windows over week_summaries() output (needs 8 weeks)."""
    last4, prior4 = weeks[-4:], weeks[:-4]
    return {
        'avg8_hours': mean_of(w.ride_hours for w in weeks),
        'avg4_hours': mean_of(w.ride_hours for w in last4),
        'prior4_hours': mean_of(w.ride_hours for w in prior4),
        'last7_hours': weeks[-1].ride_hours,
        'last14_hours': weeks[-1].ride_hours + weeks[-2].ride_hours,
        'avg8_rides': mean_of(w.rides for w in weeks),
        'avg4_ride_days': mean_of(w.ride_days for w in last4),
        'avg8_elevation': mean_of(w.elevation_m for w in weeks),
        'avg4_hard_days': mean_of(w.hard_days for w in last4),
        'last14_hard_days': weeks[-1].hard_days + weeks[-2].hard_days,
        'last14_ride_days': weeks[-1].ride_days + weeks[-2].ride_days,
        'last14_easy_rides': weeks[-1].easy_rides + weeks[-2].easy_rides,
        'weekday_ride_days_4w': sum(w.weekday_ride_days for w in last4),
        'ride_days_4w': sum(w.ride_days for w in last4),
    }


def rides_between(activities, start, end):
    return [a for a in activities if a.is_ride and start <= a.day < end]


def power_bests(rides):
    """Highest Strava-reported mean power per duration across `rides`."""
    best = {}
    for ride in rides:
        for key, watts in (ride.power_bests or {}).items():
            if watts and watts > best.get(key, 0):
                best[key] = watts
    return best


def cadence_range(rides):
    values = [r.avg_cadence for r in rides if r.avg_cadence]
    if not values:
        return None
    return {'low': round(min(values)), 'high': round(max(values)), 'median': round(median(values))}


def long_ride_weekday(rides, minimum_seconds=7200):
    """Weekday (0=Mon) the rider most often does rides of 2 h+, ties to the
    later weekday in the week (Saturday before Sunday is decided by count)."""
    counts = {}
    for ride in rides:
        if ride.moving_seconds >= minimum_seconds:
            counts[ride.day.weekday()] = counts.get(ride.day.weekday(), 0) + 1
    if not counts:
        return None
    return max(counts, key=lambda day: (counts[day], day == 5))
