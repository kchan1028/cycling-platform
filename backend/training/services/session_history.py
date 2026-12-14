"""How a planned session went for the rider before: their earlier sessions of the same workout (same
name and type, ridden and linked to a ride), with the effort they rated it (session RPE) and their
form going into that day. Only what the rider recorded; nothing is predicted."""
from datetime import timedelta

from django.db.models.functions import Lower

from training.models import Workout
from training.services.training import compute_pmc_for_athlete

MAX_SESSIONS = 5


def session_history(workout):
    """{'sessions': [{date, ride_id, ride, rpe, form}], 'with_form': bool}, newest first. Form is the
    rider's training form at the start of that day (fitness minus fatigue after the day before), and
    only with training data consent, like the rest of the training analysis."""
    athlete = workout.athlete
    earlier = list(Workout.objects.annotate(lower_name=Lower('name')).filter(
        athlete=athlete, is_draft=False, lower_name=workout.name.lower(), workout_type=workout.workout_type,
        scheduled_date__lt=workout.scheduled_date, completed_activity__isnull=False,
    ).select_related('completed_activity').order_by('-scheduled_date', '-id')[:MAX_SESSIONS])
    with_form = athlete.has_health_consent
    form_on = {}
    if earlier and with_form:
        days = [session.scheduled_date - timedelta(days=1) for session in earlier]
        form_on = compute_pmc_for_athlete(athlete, max(days), also_on=days)['form_on']
    return {'with_form': with_form, 'sessions': [{
        'date': session.scheduled_date.isoformat(),
        'ride_id': session.completed_activity_id,
        'ride': session.completed_activity.name,
        'rpe': session.completed_activity.rpe,
        'form': form_on.get((session.scheduled_date - timedelta(days=1)).isoformat()) if with_form else None,
    } for session in earlier]}
