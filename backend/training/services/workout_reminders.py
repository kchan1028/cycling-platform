"""Opt-in reminders of a rider's planned workout, by email and/or browser alert: in the morning for the day's
sessions, and the evening before a long or key session.

Run every hour (send_workout_reminders). Each reminder goes out during a window of the rider's own local hours
(Profile time zone) and at most once per training day: the day it was sent for is saved with it, so a rerun or
an extra run sends nothing twice. Nothing is sent on a rest day, for a session already done, on a date the rider
blocked (no riding), or while an illness or injury pause is open.
"""
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q

from training.models import Athlete, Workout
from training.services.calendar_feed import describe
from training.services.challenges import athlete_zone
from training.services.check_in_flags import illness
from training.services.coaching.adjustments import is_hard
from training.services.coaching.availability import on_day
from training.services.message_push import queue_workout

MORNING_HOURS = range(6, 11)    # 06:00 to 10:59 local
EVENING_HOURS = range(19, 22)   # 19:00 to 21:59 local
# A long ride: the longest ride of its Monday-to-Sunday week, and at least this long.
LONG_RIDE_MINUTES = 90
NOT_RIDES = ('Rest', 'Strength')
# kind: (field holding the day last sent for, local hours, wording)
KINDS = {
    'workout_today': ('workout_reminder_sent_on', MORNING_HOURS, 'Today'),
    'workout_tomorrow': ('workout_eve_reminder_sent_on', EVENING_HOURS, 'Tomorrow'),
}


def recipients():
    return Athlete.objects.filter(Q(workout_reminder_morning=True) | Q(workout_reminder_evening=True),
                                  Q(workout_reminder_email=True) | Q(workout_reminder_push=True),
                                  user__is_active=True).order_by('pk')


def workout_path(workout):
    return f'/calendar?date={workout.scheduled_date.isoformat()}#calendar-workout-{workout.pk}'


def _planned(rider, day):
    """The day's sessions still to ride: published, not done, rest days left out."""
    return list(Workout.objects.filter(athlete=rider, scheduled_date=day, is_draft=False, completed_activity__isnull=True)
                .exclude(status='completed').exclude(workout_type='Rest').order_by('id'))


def is_long(workout):
    if workout.workout_type in NOT_RIDES or workout.duration_minutes < LONG_RIDE_MINUTES:
        return False
    monday = workout.scheduled_date - timedelta(days=workout.scheduled_date.weekday())
    return not Workout.objects.filter(
        athlete_id=workout.athlete_id, is_draft=False, scheduled_date__range=(monday, monday + timedelta(days=6)),
        duration_minutes__gt=workout.duration_minutes).exclude(workout_type__in=NOT_RIDES).exists()


def due(rider, now):
    """[(kind, day, workouts)]: the reminders this rider should get at `now`."""
    local = now.astimezone(athlete_zone(rider))
    today = local.date()
    spell = illness(rider, today)
    if spell and spell['current']:
        return []
    wanted = {'workout_today': (rider.workout_reminder_morning, today),
              'workout_tomorrow': (rider.workout_reminder_evening, today + timedelta(days=1))}
    found = []
    for kind, (on, day) in wanted.items():
        field, hours, _ = KINDS[kind]
        sent_on = getattr(rider, field)
        if not on or local.hour not in hours or (sent_on and sent_on >= day):
            continue
        blocked = on_day(rider.plan_preferences, day)
        if blocked and blocked['hours'] is None:
            continue
        workouts = _planned(rider, day)
        if kind == 'workout_tomorrow':
            workouts = [w for w in workouts if w.workout_type not in NOT_RIDES and (is_hard(w) or is_long(w))]
        if workouts:
            found.append((kind, day, workouts))
    return found


def _email(rider, kind, workouts):
    base = settings.FRONTEND_URL.rstrip('/')
    when = KINDS[kind][2]
    subject = f'{when}: {workouts[0].name}' if len(workouts) == 1 else f"{when}'s workouts"
    lines = []
    for workout in workouts:
        lines += [f'{when}: {workout.name}', *describe(workout), f'{base}{workout_path(workout)}', '']
    lines.append(f'Change or turn off workout reminders in Profile: {base}/profile')
    if not send_mail(f'{subject} | SurgeIQ Lab', '\n'.join(lines), None, [rider.user.email]):
        raise RuntimeError('the mail backend sent nothing')


@transaction.atomic
def send(rider, now):
    """Sends the rider's due reminders; the number sent (0 when none is due or another run sent them)."""
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
    if not (rider.user and rider.user.is_active):
        return 0
    reminders = due(rider, now)
    for kind, day, workouts in reminders:
        if rider.workout_reminder_email and rider.email_verified_at and rider.user.email:
            _email(rider, kind, workouts)
        if rider.workout_reminder_push:
            queue_workout(rider, workouts, kind)
        setattr(rider, KINDS[kind][0], day)
    if reminders:
        rider.save(update_fields=[KINDS[kind][0] for kind, _, _ in reminders])
    return len(reminders)
