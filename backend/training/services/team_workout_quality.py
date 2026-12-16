"""Workout quality for the coach team table and daily digest."""
from datetime import datetime, time, timedelta

from .challenges import athlete_zone
from .coaching.adjustments import is_hard
from .coaching.types import RIDE_SPORTS
from .interval_results import below_work_target
from .workout_compliance import RANK, compliance

QUALITY_DAYS = 7


def workout_quality(athlete, coach, today):
    """Grade linked workouts scheduled in the last seven finished calendar days."""
    if not athlete.has_health_consent:
        return None

    counts = dict.fromkeys(RANK, 0)
    under_target = []
    latest_graded_on = None
    cutoff = datetime.combine(today, time.min, tzinfo=athlete_zone(athlete))
    sessions = athlete.workouts.filter(
        scheduled_date__gte=today - timedelta(days=QUALITY_DAYS), scheduled_date__lt=today,
        is_draft=False, completed_activity__athlete=athlete, completed_activity__started_at__lt=cutoff,
    ).exclude(workout_type__iexact='Rest').select_related(
        'completed_activity', 'completed_activity__athlete',
    ).order_by('-scheduled_date', '-pk')

    for workout in sessions:
        grade = compliance(workout, today)
        if grade and grade['state'] in counts:
            counts[grade['state']] += 1
            latest_graded_on = latest_graded_on or workout.scheduled_date.isoformat()

        if (workout.completed_activity.sport_type not in RIDE_SPORTS
                or not (is_hard(workout) or workout.assigned_by_id == coach.id)):
            continue
        below = below_work_target(workout)
        if below is not None:
            metric, percent = below
            under_target.append({
                'workout_id': workout.id, 'workout': workout.name, 'date': workout.scheduled_date.isoformat(),
                'ride_id': workout.completed_activity_id, 'metric': metric, 'below_percent': percent,
            })

    return {'counts': counts, 'under_target': under_target, 'latest_graded_on': latest_graded_on}
