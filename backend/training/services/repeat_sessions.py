"""Compare a cycling ride with earlier sessions that share its prescription or route label."""
from training.models import Workout

from .trends import cycling_rides
from .workout_structure import NO_DEVICE_WORKOUT_TYPES, normalize_workout

RECENT_RIDES = 5
ROW_FIELDS = ('id', 'name', 'started_at', 'duration_seconds', 'avg_power', 'avg_power_source', 'avg_hr', 'rpe')


def _prescription_steps(steps):
    return [
        {**step, 'steps': _prescription_steps(step['steps'])} if step['kind'] == 'repeat'
        else {key: value for key, value in step.items() if key not in ('label', 'instruction')}
        for step in steps
    ]


def _prescription(workout):
    normalized = normalize_workout(workout)
    if normalized['status'] == 'ready':
        return _prescription_steps(normalized['workout']['steps'])
    return (' '.join(workout.name.casefold().split()), workout.workout_type,
            workout.duration_minutes, workout.target_intensity)


def _workout_repeats(ride, earlier):
    workouts = Workout.objects.filter(athlete_id=ride.athlete_id, is_draft=False)
    current = workouts.filter(completed_activity=ride).order_by('pk').first()
    if current is None or current.workout_type in NO_DEVICE_WORKOUT_TYPES or not current.duration_minutes:
        return None
    prescription = _prescription(current)
    seen_rides = set()
    count = 0
    recent = []
    candidates = workouts.filter(completed_activity__in=earlier).select_related('completed_activity')
    candidates = candidates.order_by('-completed_activity__started_at', '-completed_activity_id', 'pk')
    for previous in candidates.iterator():
        if previous.completed_activity_id in seen_rides:
            continue
        # Use the same first published match as the ride timeline.
        seen_rides.add(previous.completed_activity_id)
        if previous.workout_type in NO_DEVICE_WORKOUT_TYPES or not previous.duration_minutes:
            continue
        if _prescription(previous) == prescription:
            count += 1
            if len(recent) < RECENT_RIDES:
                recent.append({field: getattr(previous.completed_activity, field) for field in ROW_FIELDS})
    return {'name': current.name, 'count': count + 1, 'recent': recent}


def repeat_sessions(ride):
    rides = cycling_rides(ride.athlete, None)
    earlier = rides.filter(started_at__lt=ride.started_at).exclude(pk=ride.pk)
    labels = {}
    for label in rides.exclude(route_label='').order_by('route_label').values_list('route_label', flat=True).distinct():
        labels.setdefault(label.casefold(), []).append(label)

    route = None
    if ride.route_label:
        matches = earlier.filter(route_label__in=labels.get(ride.route_label.casefold(), []))
        route = {
            'name': ride.route_label,
            'count': matches.count() + 1,
            'recent': list(matches.order_by('-started_at', '-pk').values(*ROW_FIELDS)[:RECENT_RIDES]),
        }

    return {
        'workout': _workout_repeats(ride, earlier),
        'route': route,
        'route_options': [variants[0] for variants in labels.values()],
    }
