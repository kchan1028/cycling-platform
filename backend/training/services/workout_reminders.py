"""Opt-in reminders of a rider's planned workout, by email and/or browser alert: in the morning for the day's
sessions, and the evening before a long or key session.

Run every hour (send_workout_reminders). Each reminder goes out during a window of the rider's own local hours
(Profile time zone) and at most once per training day: the day it was sent for is saved with it, so a rerun or
an extra run sends nothing twice. Nothing is sent on a rest day, for a session already done, on a date the rider
blocked (no riding), or while an illness or injury pause is open.
"""
from datetime import datetime, time, timedelta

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
from training.services.message_push import public_key, queue_workout
from training.services.notifications import settings_link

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


def _day_for(rider, kind, now):
    """The training day a reminder of this kind is about at `now`, in the rider's time zone."""
    today = now.astimezone(athlete_zone(rider)).date()
    return today if kind == 'workout_today' else today + timedelta(days=1)


def _wanted(rider, kind):
    return rider.workout_reminder_morning if kind == 'workout_today' else rider.workout_reminder_evening


def _riding_allowed(rider, day, now):
    """False on a date the rider blocked or while an illness or injury pause is open."""
    spell = illness(rider, now.astimezone(athlete_zone(rider)).date())
    blocked = on_day(rider.plan_preferences, day)
    return not (spell and spell['current']) and not (blocked and blocked['hours'] is None)


def _fits(workout, kind):
    return kind == 'workout_today' or (workout.workout_type not in NOT_RIDES and (is_hard(workout) or is_long(workout)))


def deadline(workout, kind):
    """When a reminder stops being true: the end of the workout's day, or its start for an evening-before one."""
    day = workout.scheduled_date + timedelta(days=1 if kind == 'workout_today' else 0)
    return datetime.combine(day, time.min, tzinfo=athlete_zone(workout.athlete))


def still_due(workout, kind, now):
    """Whether a queued browser reminder should still go out: the rider still wants it by browser, and the
    workout is still planned, not done, on the day the reminder is about, and riding is allowed that day."""
    rider = workout.athlete
    return (_wanted(rider, kind) and rider.workout_reminder_push and not workout.is_draft
            and not workout.completed_activity_id and workout.status != 'completed' and workout.workout_type != 'Rest'
            and workout.scheduled_date == _day_for(rider, kind, now) and _riding_allowed(rider, workout.scheduled_date, now)
            and _fits(workout, kind))


def due(rider, now):
    """[(kind, day, workouts)]: the reminders this rider should get at `now`."""
    hour = now.astimezone(athlete_zone(rider)).hour
    found = []
    for kind, (field, hours, _) in KINDS.items():
        day = _day_for(rider, kind, now)
        sent_on = getattr(rider, field)
        if not _wanted(rider, kind) or hour not in hours or (sent_on and sent_on >= day):
            continue
        if not _riding_allowed(rider, day, now):
            continue
        workouts = [w for w in _planned(rider, day) if _fits(w, kind)]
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
    lines.append(f'Change or turn off workout reminders in Profile: {settings_link()}')
    if not send_mail(f'{subject} | SurgeIQ Lab', '\n'.join(lines), None, [rider.user.email]):
        raise RuntimeError('the mail backend sent nothing')


def send(rider, now):
    """Sends the rider's due reminders; the number sent (0 when none is due, another run sent them, or the rider
    has no way to get them yet: an unverified email and no subscribed browser leave the day open for a later run).

    At most once: the sent day and the browser alerts are committed first, and only then is the email sent. An
    email that fails (or whose outcome is unknown) is not retried; the error is raised for the command to report."""
    claimed = _claim(rider, now)
    if claimed:
        rider, by_email, reminders = claimed
        if by_email:
            for kind, _, workouts in reminders:
                _email(rider, kind, workouts)
        return len(reminders)
    return 0


@transaction.atomic
def _claim(rider, now):
    """(rider, by_email, reminders) with the reminders marked sent and alerts queued, or None."""
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
    if not (rider.user and rider.user.is_active):
        return None
    by_email = bool(rider.workout_reminder_email and not rider.all_emails_off and rider.email_verified_at
                    and rider.user.email)
    by_push = bool(rider.workout_reminder_push and public_key() and rider.message_push_subscriptions.exists())
    if not (by_email or by_push):
        return None
    reminders = due(rider, now)
    for kind, day, workouts in reminders:
        if by_push:
            queue_workout(rider, workouts, kind)
        setattr(rider, KINDS[kind][0], day)
    if not reminders:
        return None
    rider.save(update_fields=[KINDS[kind][0] for kind, _, _ in reminders])
    return rider, by_email, reminders
