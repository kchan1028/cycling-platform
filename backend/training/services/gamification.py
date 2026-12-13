"""Training rewards: participation tracks from explicitly confirmed workout completions,
and improvement tracks from what the rider's own rides measured."""
from collections import defaultdict, deque
from datetime import timedelta
from itertools import groupby

from .best_efforts import DURATIONS, recorded_effort
from .trends import cycling_rides

TRACKS = [
    ('sprint', 'Sprint', ['Sprint'], 'Sprint-focused workout'),
    ('anaerobic', 'Anaerobic', ['Anaerobic'], 'Anaerobic-focused workout'),
    ('vo2max', 'VO2max', ['VO2', 'VO2max'], 'VO2max-focused workout'),
    ('threshold', 'Threshold', ['Threshold', 'Sweet Spot'], 'Threshold or sweet spot workout'),
    ('endurance', 'Endurance', ['Endurance', 'Tempo'], 'Endurance or tempo workout'),
    ('durability', 'Durability', ['Durability'], 'Durability-focused workout'),
    ('repeatability', 'Repeatability', ['Repeatability'], 'Repeatability-focused workout'),
]
MILESTONES = [(1, 'First step'), (3, 'Building'), (7, 'Consistent'), (15, 'Dedicated'), (30, 'Trailblazer')]


def training_progress(athlete, today, now=None):
    workouts = list(athlete.workouts.filter(
        completion_confirmed=True, status='completed',
        scheduled_date__lte=today, duration_minutes__gt=0,
    ).values('workout_type', 'scheduled_date'))
    tracks = []
    for key, name, types, description in TRACKS:
        days = {w['scheduled_date'] for w in workouts if w['workout_type'] in types}
        count = len(days)
        earned = [{'name': badge, 'days': goal} for goal, badge in MILESTONES if count >= goal]
        next_goal = next((goal for goal, _ in MILESTONES if goal > count), None)
        previous = max((goal for goal, _ in MILESTONES if goal <= count), default=0)
        tracks.append({
            'id': key, 'name': name, 'days': count, 'xp': count * 25,
            'level': len(earned), 'badges': earned,
            'next_goal': next_goal,
            'progress_percent': round((count - previous) / (next_goal - previous) * 100) if next_goal else 100,
            'description': description,
            'workout_type': types[0],
        })
    improvement = improvement_badges(athlete, today, now) if now else None
    return {
        'tracks': tracks, 'total_xp': sum(t['xp'] for t in tracks),
        'badges_earned': sum(len(t['badges']) for t in tracks + (improvement or [])),
        'improvement': improvement,
        'rules': '25 XP per completed training day in each track. Only workouts you explicitly mark completed count. Multiple workouts in the same track on the same date count once. Future and sample completions do not count. Undoing or deleting a completion recalculates rewards.',
    }


# Measured improvement: a ride counts once however many durations it improved. A
# rider's first effort at a duration sets a benchmark; it doesn't beat one.
BEST_MILESTONES = [(1, 'First best'), (3, 'On the rise'), (7, 'Breakthrough'), (15, 'Record setter'),
                   (30, 'Record breaker')]
FITNESS_MILESTONES = [(20, 'Base'), (40, 'Fit'), (60, 'Strong'), (80, 'Racing fit'), (100, 'Pro load')]
RECENT = timedelta(days=90)
FITNESS_DAYS = 42


def _power_bests(athlete, now):
    """Rides that set an all-time and a 90-day power best, counted (all_time, recent)."""
    rows = cycling_rides(athlete, 'all').filter(started_at__lte=now).order_by('started_at', 'id') \
        .values_list('started_at', 'best_efforts', 'power_bests')
    window = deque()      # (started, {seconds: watts}) of earlier rides in the last 90 days
    all_time = {}
    counts = {'all_time': 0, 'recent': 0}
    # A rider can't start two rides at the same moment: rows that do are one ride imported
    # twice (say from Strava and a FIT file), scored once against strictly earlier rides.
    for started, group in groupby(rows.iterator(), key=lambda row: row[0]):
        rides = [values for values in (_power_values(efforts, legacy) for _, efforts, legacy in group) if values]
        if not rides:
            continue
        while window and window[0][0] < started - RECENT:
            window.popleft()
        recent = defaultdict(float)
        for _, earlier_values in window:
            for seconds, watts in earlier_values.items():
                recent[seconds] = max(recent[seconds], watts)
        if any(seconds in all_time and watts > all_time[seconds] for values in rides for seconds, watts in values.items()):
            counts['all_time'] += 1
        if any(recent[seconds] and watts > recent[seconds] for values in rides for seconds, watts in values.items()):
            counts['recent'] += 1
        for values in rides:
            for seconds, watts in values.items():
                all_time[seconds] = max(all_time.get(seconds, 0), watts)
            window.append((started, values))
    return counts


def _power_values(efforts, legacy):
    """A ride's best power {seconds: watts} at each duration it measured."""
    values = {}
    for seconds in DURATIONS:
        effort = recorded_effort(efforts if isinstance(efforts, dict) else {}, legacy, 'power', seconds)
        if effort and effort['value'] > 0:
            values[seconds] = effort['value']
    return values


def _peak_fitness(athlete, today, now):
    """The highest fitness (42-day training load) the rider has reached, by the same daily
    model as Today's fitness number."""
    # Rows starting at the same moment are one activity imported twice: its load counts once.
    loads = defaultdict(float)
    for started, load in athlete.activities.filter(started_at__lte=now) \
            .values_list('started_at', 'training_load'):
        loads[started] = max(loads[started], load or 0.0)
    daily = defaultdict(float)
    for started, load in loads.items():
        daily[started.date()] += load
    if not daily:
        return 0
    fitness = peak = 0.0
    day = min(daily)
    while day <= today:
        fitness += (daily.get(day, 0.0) - fitness) / FITNESS_DAYS
        peak = max(peak, fitness)
        day += timedelta(days=1)
    return int(peak)


def _improvement_track(key, name, count, milestones, unit, description):
    earned = [{'name': badge, 'goal': goal} for goal, badge in milestones if count >= goal]
    next_goal = next((goal for goal, _ in milestones if goal > count), None)
    previous = max((goal for goal, _ in milestones if goal <= count), default=0)
    return {'id': key, 'name': name, 'count': count, 'unit': unit, 'badges': earned, 'next_goal': next_goal,
            'progress_percent': round((count - previous) / (next_goal - previous) * 100) if next_goal else 100,
            'description': description}


def improvement_badges(athlete, today, now):
    """Badges for measured improvement, or None without the rider's health-data consent
    (they come from power and training load)."""
    if not athlete.has_health_consent:
        return None
    bests = _power_bests(athlete, now)
    return [
        _improvement_track('all_time_bests', 'All-time power bests', bests['all_time'], BEST_MILESTONES, 'ride',
                           'Rides that beat your best power ever at one or more durations, 1 second to 2 hours.'),
        _improvement_track('recent_bests', '90-day power bests', bests['recent'], BEST_MILESTONES, 'ride',
                           'Rides that beat your best power from the 90 days before them.'),
        _improvement_track('peak_fitness', 'Peak fitness', _peak_fitness(athlete, today, now), FITNESS_MILESTONES,
                           'fitness', 'The highest fitness (42-day training load) you have reached. Resting doesn\'t lower it.'),
    ]
