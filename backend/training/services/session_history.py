"""How a planned session went for the rider before: their earlier sessions of the same workout (same
name and type, ridden and linked to a ride), with the effort they rated it (session RPE) and their
form going into that day. Only what the rider recorded; nothing is predicted."""
from datetime import datetime, time, timedelta

from django.db.models.functions import Lower

from training.models import Workout
from training.services.season_analysis import rider_zone, season_load

MAX_SESSIONS = 5


def session_history(workout):
    """{'sessions': [{date, ride_id, ride, rpe, form}], 'with_form': bool}, newest first. Form is the
    rider's training form at the start of the day they rode it (fitness minus fatigue after the day before), and
    only with training data consent, like the rest of the training analysis."""
    athlete = workout.athlete
    zone = rider_zone(athlete)
    # Sessions ridden before this workout's day began for the rider, whatever day they were planned for.
    day_start = datetime.combine(workout.scheduled_date, time.min, zone)
    earlier = list(Workout.objects.annotate(lower_name=Lower('name')).filter(
        athlete=athlete, is_draft=False, lower_name=workout.name.lower(), workout_type=workout.workout_type,
        completed_activity__started_at__lt=day_start,
    ).exclude(pk=workout.pk).select_related('completed_activity')
        .order_by('-completed_activity__started_at', '-id')[:MAX_SESSIONS])
    with_form = athlete.has_health_consent
    # The day the session was ridden in the rider's time zone, which may not be the day it was planned
    # for. Form going in is the season chart's form (daily load in the rider's zone) after the day before.
    ridden = [(session, session.completed_activity.started_at.astimezone(zone).date()) for session in earlier]
    eves = {session.pk: day - timedelta(days=1) for session, day in ridden}
    form_on = {}
    if ridden and with_form:
        first, last = min(eves.values()), max(eves.values())
        load = season_load(athlete, last, datetime.combine(last + timedelta(days=1), time.min, zone), zone,
                           until=last, start=first)
        form_on = {point['date']: point['form'] for point in load['days']}
    return {'with_form': with_form, 'sessions': [{
        'date': day.isoformat(),
        'ride_id': session.completed_activity_id,
        'ride': session.completed_activity.name,
        'rpe': session.completed_activity.rpe,
        # No riding at all before that day: form was zero.
        'form': form_on.get(eves[session.pk].isoformat(), 0.0) if with_form else None,
    } for session, day in ridden]}
