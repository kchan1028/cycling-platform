"""Workout quality and missed key sessions, for the coach team table, daily digest and follow-up queue."""
from datetime import datetime, time, timedelta

from training.models import Workout
from .challenges import athlete_zone
from .coaching.adjustments import is_hard
from .coaching.types import RIDE_SPORTS
from .interval_results import below_work_target
from .workout_compliance import RANK, compliance

QUALITY_DAYS = 7


def missed_key_sessions(athlete, coach, first, last):
    """Key sessions scheduled from first to last and not ridden: a hard session, or one this coach assigned."""
    workouts = Workout.objects.filter(athlete=athlete, scheduled_date__range=(first, last), is_draft=False,
                                      completed_activity__isnull=True) \
        .exclude(status='completed').exclude(workout_type__in=('Rest', 'Strength')).order_by('scheduled_date', 'id')
    return [w for w in workouts if w.assigned_by_id == coach.id or is_hard(w)]


def workout_quality(athlete, coach, today, days=QUALITY_DAYS):
    """Grade linked workouts scheduled in the last `days` finished calendar days (seven by default)."""
    if not athlete.has_health_consent:
        return None

    counts = dict.fromkeys(RANK, 0)
    under_target = []
    latest_graded_on = None
    cutoff = datetime.combine(today, time.min, tzinfo=athlete_zone(athlete))
    sessions = athlete.workouts.filter(
        scheduled_date__gte=today - timedelta(days=days), scheduled_date__lt=today,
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
