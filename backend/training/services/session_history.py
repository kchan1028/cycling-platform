"""How a planned session went for the rider before: their earlier sessions of the same workout (same
name and type, ridden and linked to a ride), with the effort they rated it (session RPE) and their
form going into that day. Only what the rider recorded; nothing is predicted."""
from datetime import timedelta

from django.db.models.functions import Lower

from training.models import Workout
from training.services.season_analysis import rider_zone
from training.services.training import compute_pmc_for_athlete

MAX_SESSIONS = 5


def session_history(workout):
    """{'sessions': [{date, ride_id, ride, rpe, form}], 'with_form': bool}, newest first. Form is the
    rider's training form at the start of the day they rode it (fitness minus fatigue after the day before), and
    only with training data consent, like the rest of the training analysis."""
    athlete = workout.athlete
    earlier = list(Workout.objects.annotate(lower_name=Lower('name')).filter(
        athlete=athlete, is_draft=False, lower_name=workout.name.lower(), workout_type=workout.workout_type,
        scheduled_date__lt=workout.scheduled_date, completed_activity__isnull=False,
    ).select_related('completed_activity').order_by('-completed_activity__started_at', '-id')[:MAX_SESSIONS])
    with_form = athlete.has_health_consent
    zone = rider_zone(athlete)
    # The day the session was ridden, which may not be the day it was planned for. The PMC counts
    # each ride on its start's calendar date as stored (as compute_pmc_for_athlete does), so form
    # going in is looked up on that day's eve the same way.
    ridden = [(session, session.completed_activity.started_at) for session in earlier]
    eves = {session.pk: started.date() - timedelta(days=1) for session, started in ridden}
    form_on = {}
    if ridden and with_form:
        form_on = compute_pmc_for_athlete(athlete, max(eves.values()), also_on=list(eves.values()))['form_on']
    return {'with_form': with_form, 'sessions': [{
        'date': started.astimezone(zone).date().isoformat(),
        'ride_id': session.completed_activity_id,
        'ride': session.completed_activity.name,
        'rpe': session.completed_activity.rpe,
        'form': form_on.get(eves[session.pk].isoformat()) if with_form else None,
    } for session, started in ridden]}
