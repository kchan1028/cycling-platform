"""Participation rewards derived from explicitly confirmed workout completions."""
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


def training_progress(athlete, today):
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
    return {
        'tracks': tracks, 'total_xp': sum(t['xp'] for t in tracks),
        'badges_earned': sum(len(t['badges']) for t in tracks),
        'rules': '25 XP per completed training day in each track. Only workouts you explicitly mark completed count. Multiple workouts in the same track on the same date count once. Future and sample completions do not count. Undoing or deleting a completion recalculates rewards.',
    }
