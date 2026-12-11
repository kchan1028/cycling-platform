"""Suggested changes to the rest of the week after a missed or changed ride.

Nothing changes until the rider applies a suggestion. Each one names the
session it would change, the edit (an existing persist.adjust action) and the
reason, worked out from what's on the calendar. Only upcoming generated
sessions are ever changed: completed sessions and the rider's own Calendar
workouts are left as they are.

Rules (deliberately few and explainable):
- A missed hard session: turn the first later easy ride this week that isn't
  next to another hard day into that session.
- A ride that ran long (at least 30 minutes and 25% over plan): ease a hard
  session planned for the next day to endurance.
"""
from datetime import timedelta

from django.db import transaction

from training.models import Workout

from .persist import AdjustError, DAY, MANUAL_HARD_INTENSITY, adjust, local_day

EASY_TYPES = ('endurance', 'endurance_cadence', 'recovery')
RAN_LONG_MINUTES = 30
RAN_LONG_SHARE = 0.25


def _is_hard(workout):
    if workout.training_week_id is None:
        return (workout.target_intensity or 0) >= MANUAL_HARD_INTENSITY
    return bool((workout.plan or {}).get('hard'))


def _type(workout):
    return (workout.plan or {}).get('session_type')


def _label(workout):
    return f'{DAY[workout.scheduled_date.weekday()]} {workout.name}'


def _ridden_on(workout):
    """The day a session was actually ridden, or its scheduled day."""
    activity = workout.completed_activity
    return local_day(activity.started_at) if activity else workout.scheduled_date


def _missed(workout, today):
    return workout.scheduled_date < today and not workout.completed_activity_id and workout.status != 'completed'


def _week_workouts(week):
    """The week's generated sessions and the rider's own workouts."""
    start, end = week.week_start, week.week_start + timedelta(days=6)
    mine = Workout.objects.filter(athlete=week.athlete, is_draft=False, scheduled_date__range=(start, end))
    return list(mine.filter(training_week=week).select_related('completed_activity')) + \
        list(mine.filter(training_week__isnull=True))


def propose(week, today):
    """[{key, workout_id, action, value, title, change, reason}] for this week."""
    workouts = _week_workouts(week)
    generated = [w for w in workouts if w.training_week_id == week.id]
    upcoming = [w for w in generated if w.scheduled_date >= today and not w.completed_activity_id
                and w.status != 'completed' and w.workout_type not in ('Rest', 'Strength')]
    longest = max((w.duration_minutes for w in generated if w.workout_type not in ('Rest', 'Strength')), default=0)
    suggestions, taken, made_hard = [], set(), set()

    # A missed hard session moves onto a later easy day.
    for missed in sorted(generated, key=lambda w: w.scheduled_date):
        if not (_is_hard(missed) and _missed(missed, today)) or (missed.plan or {}).get('made_up_on'):
            continue
        # Hard days that still count: done or still to come (other missed ones don't).
        # Hard days that still count: done or still to come (other missed ones
        # don't), plus days earlier suggestions in this list would make hard.
        hard_days = {_ridden_on(w) for w in workouts if w is not missed and _is_hard(w) and not _missed(w, today)}
        hard_days |= made_hard
        for day in sorted(upcoming, key=lambda w: w.scheduled_date):
            if (day.id in taken or _type(day) not in EASY_TYPES or day.duration_minutes == longest
                    or any(abs((day.scheduled_date - h).days) <= 1 for h in hard_days)):
                continue
            taken.add(day.id)
            made_hard.add(day.scheduled_date)
            kind = (_type(missed) or 'hard').replace('_', ' ')
            suggestions.append({
                # The change itself is in the key, so a suggestion that has since
                # become a different change can't be applied under the old approval.
                'key': f'missed:{missed.id}:{day.id}:{day.scheduled_date.isoformat()}:{_type(missed)}',
                'workout_id': day.id, 'action': 'replace',
                'value': _type(missed), 'title': _label(day),
                'change': f'{day.name} becomes a {kind} session',
                'reason': (f'{_label(missed)} wasn’t recorded. {DAY[day.scheduled_date.weekday()]} is an easy day '
                           f'with no hard session the day before or after, so the missed work fits there.'),
            })
            break

    # A ride that ran long eases the next day's hard session.
    for done in generated:
        activity = done.completed_activity
        if not activity:
            continue
        over = round(activity.duration_seconds / 60) - done.duration_minutes
        if over < max(RAN_LONG_MINUTES, RAN_LONG_SHARE * done.duration_minutes):
            continue
        ridden = local_day(activity.started_at)   # the day it was actually ridden
        for nxt in upcoming:
            if nxt.id in taken or nxt.scheduled_date != ridden + timedelta(days=1) or not _is_hard(nxt):
                continue
            taken.add(nxt.id)
            suggestions.append({
                'key': f'ranlong:{done.id}:{nxt.id}:{nxt.scheduled_date.isoformat()}:endurance', 'workout_id': nxt.id, 'action': 'replace', 'value': 'endurance',
                'title': _label(nxt), 'change': f'{nxt.name} becomes an endurance ride',
                'reason': (f'{_label(done)} ran {over} min longer than planned (ridden {DAY[ridden.weekday()]}). '
                           f'An easy ride the next day keeps '
                           f'hard work off tired legs.'),
            })
    return suggestions


class _Skip(Exception):
    pass


def apply(week, keys, today):
    """Applies the chosen suggestions. Each one is re-checked and applied in
    one transaction with the week's sessions locked, so it can't change a
    session that was completed, moved or deleted in the meantime, and its edit
    and the "made up" marker are saved together or not at all. Returns
    (applied keys, skipped keys)."""
    applied, skipped = [], []
    for key in keys:
        try:
            with transaction.atomic():
                list(Workout.objects.select_for_update().filter(training_week=week))
                # Recomputed under the lock (and before each one: an applied
                # change can make another stale).
                suggestion = {s['key']: s for s in propose(week, today)}.get(key)
                workout = Workout.objects.filter(pk=suggestion['workout_id'], training_week=week).first() \
                    if suggestion else None
                if not workout:
                    raise _Skip
                adjust(workout, suggestion['action'], suggestion['value'])
                if key.startswith('missed:'):
                    # The missed session is made up, so it isn't suggested again.
                    missed = Workout.objects.filter(pk=int(key.split(':')[1]), training_week=week).first()
                    if not missed:
                        raise _Skip
                    missed.plan = {**(missed.plan or {}), 'made_up_on': workout.scheduled_date.isoformat()}
                    missed.save(update_fields=['plan'])
        except (_Skip, AdjustError):
            skipped.append(key)
            continue
        applied.append(key)
    return applied, skipped
