"""Suggested changes to the rest of the week after a missed or changed ride.

Nothing changes until the rider applies a suggestion. Each one names the
session it would change, the edit (an existing persist.adjust action) and the
reason, worked out from what's on the calendar. Only upcoming generated
sessions are ever changed: completed sessions and the rider's own Calendar
workouts are left as they are.

Rules (deliberately few and explainable):
- A missed or below-target key session can ease the next session of the same kind.
- With no upcoming session of that kind, a missed hard session can move to a
  later easy day away from other hard days.
- A ride that ran long (at least 30 minutes and 25% over plan): ease a hard
  session planned for the next day to endurance.
- Sick or injured (the latest check-in): pause the plan by turning every
  upcoming hard session into a recovery ride, and suggest nothing else.
"""
import hashlib
import json
from datetime import timedelta

from django.db import transaction
from django.db.models import Q

from training.models import CoachAthlete, Workout

from training.services.check_in_flags import illness
from training.services.interval_results import work_target

from .availability import time_left
from .budget import day_kind
from .persist import AdjustError, DAY, MANUAL_HARD_INTENSITY, adjust, local_day

EASY_TYPES = ('endurance', 'endurance_cadence', 'recovery')
RAN_LONG_MINUTES = 30
RAN_LONG_SHARE = 0.25


def is_hard(workout):
    """A key session: a generated hard session, or a workout of the rider's own at hard intensity."""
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


def _context(week, today):
    workouts = _week_workouts(week)
    generated = [w for w in workouts if w.training_week_id == week.id]
    rides = [w for w in generated if w.workout_type not in ('Rest', 'Strength')]
    return workouts, generated, max((w.duration_minutes for w in rides), default=0)


def _upcoming(workout, today):
    return (workout.scheduled_date >= today and not workout.completed_activity_id and workout.status != 'completed'
            and workout.workout_type not in ('Rest', 'Strength'))


def _can_make_up(missed, day, workouts, longest, today, also_hard=(), prefs=None):
    """Missed hard session `missed` can take easy day `day`: still missed and
    not made up, `day` is an upcoming easy ride that isn't the long ride, and
    no hard session (done or to come, or one of `also_hard`) is the day
    before, of or after. Not a weekday the rider marked easy, nor a date with
    fewer hours than the session takes (`prefs`: their standing settings and date exceptions)."""
    if not (is_hard(missed) and _missed(missed, today)) or (missed.plan or {}).get('made_up_on'):
        return False
    # The session replaces `day`'s ride, so the time that ride took is free; any other workout that date isn't.
    cap = time_left(prefs, day.scheduled_date, workouts, skip={day.pk, missed.pk})
    if day_kind(prefs, day.scheduled_date.weekday()) == 'easy' or (cap is not None and cap < missed.duration_minutes):
        return False
    if not _upcoming(day, today) or _type(day) not in EASY_TYPES or day.duration_minutes == longest:
        return False
    # Not the day after a ride that ran long: that day should stay easy.
    if any(_overage(w) is not None and local_day(w.completed_activity.started_at) + timedelta(days=1) == day.scheduled_date
           for w in workouts if w.training_week_id):
        return False
    hard_days = {_ridden_on(w) for w in workouts if w.pk != missed.pk and is_hard(w) and not _missed(w, today)}
    return not any(abs((day.scheduled_date - h).days) <= 1 for h in hard_days | set(also_hard))


def _overage(done):
    """Minutes a completed session ran over plan, if enough to count as long."""
    activity = done.completed_activity
    if not activity:
        return None
    over = round(activity.duration_seconds / 60) - done.duration_minutes
    return over if over >= max(RAN_LONG_MINUTES, RAN_LONG_SHARE * done.duration_minutes) else None


def _should_ease(done, nxt, today):
    over = _overage(done)
    return (over is not None and _upcoming(nxt, today) and is_hard(nxt)
            and nxt.scheduled_date == local_day(done.completed_activity.started_at) + timedelta(days=1))


def _illness_plan(week, today):
    athlete = week.athlete
    return illness(athlete, today) if athlete.has_health_consent else None


def _pause(spell, upcoming):
    if spell['current']:
        kind = 'unwell'
        reason = f"You marked yourself {spell['status']} on {spell['last'].isoformat()}. The training pause is still open."
    else:
        kind = 'illness_return'
        reason = "Your well check-in started a graded return. This suggestion holds off on hard efforts."
    reason += " Review any workouts you scheduled yourself in Calendar."
    return [{
        'key': f'{kind}:{w.id}:{w.id}:{w.scheduled_date.isoformat()}:{_type(w)}:recovery',
        'workout_id': w.id, 'action': 'replace', 'value': 'recovery', 'title': _label(w),
        'change': f'{w.name} becomes a recovery ride', 'reason': reason,
    } for w in upcoming if is_hard(w)]


def _next_of_kind(source, upcoming, today):
    return next((workout for workout in upcoming if is_hard(workout) and _type(workout) == _type(source)
                 and workout.scheduled_date > _ridden_on(source)
                 and workout.scheduled_date <= today + timedelta(days=7)), None)


def _adaptive(week, upcoming, today, has_coach):
    if not week.athlete.has_health_consent:
        return [], set()
    recent = Workout.objects.filter(
        athlete=week.athlete, is_draft=False, training_week__isnull=False,
        scheduled_date__range=(today - timedelta(days=7), today),
    ).select_related('completed_activity', 'athlete').order_by('-scheduled_date', '-pk')
    suggestions, targets = [], set()
    upcoming_ids = {workout.id for workout in upcoming}
    next_candidates = list(week.athlete.workouts.filter(
        is_draft=False, training_week__isnull=False, completed_activity__isnull=True,
        scheduled_date__range=(today, today + timedelta(days=7)), plan__hard=True,
    ).exclude(status='completed').exclude(workout_type__in=('Rest', 'Strength')).order_by('scheduled_date', 'pk'))
    used = set(week.athlete.workouts.filter(plan__eased_from__in=[workout.id for workout in recent])
               .values_list('plan__eased_from', flat=True))
    sources = used.copy()
    for source in recent:
        if not is_hard(source):
            continue
        target = _next_of_kind(source, next_candidates, today)
        if not target:
            continue
        if _missed(source, today) and not (source.plan or {}).get('made_up_on'):
            sources.add(source.id)
            reason = f'{_label(source)} on {source.scheduled_date.isoformat()} was missed.'
            ride_id = None
        elif source.completed_activity_id:
            metric = 'power'
            row = work_target(source, metric)
            if row is None:
                metric = 'heart_rate'
                row = work_target(source, metric)
            if row is None or row['below_seconds'] < .60 * row['targeted_seconds']:
                continue
            share = round(100 * row['below_seconds'] / row['targeted_seconds'])
            ride = source.completed_activity
            ride_id = ride.id
            reason = (f'{ride.name} on {_ridden_on(source).isoformat()} was below its '
                      f'{metric.replace("_", " ")} target for {share}% of recorded work time.')
        else:
            continue
        if source.id in used or target.id not in upcoming_ids or target.id in targets:
            continue
        targets.add(target.id)
        basis = [ride_id, (source.interval_result or {}).get('started_at'), target.structure, target.plan]
        revision = hashlib.sha256(json.dumps(basis, sort_keys=True).encode()).hexdigest()[:16]
        suggestions.append({
            'key': f'adaptive:{source.id}:{target.id}:{target.scheduled_date.isoformat()}:{_type(target)}:endurance:{revision}',
            'workout_id': target.id, 'action': 'replace', 'value': 'endurance', 'title': _label(target),
            'change': f'{target.name} becomes an endurance ride', 'reason': reason,
            'ride_id': ride_id, 'coach_review': has_coach,
        })
    return suggestions, sources


def propose(week, today, *, adaptive_only=False):
    """[{key, workout_id, action, value, title, change, reason}] for this week."""
    workouts, generated, longest = _context(week, today)
    upcoming = sorted((w for w in generated if _upcoming(w, today)), key=lambda w: (w.scheduled_date, w.pk))
    spell = _illness_plan(week, today)
    if spell:
        # Making up missed work is wrong while unwell: only easier replacements are suggested.
        return [] if adaptive_only else _pause(spell, upcoming)
    suggestions, adaptive_sources = _adaptive(week, upcoming, today, week.athlete.coaches.filter(status='active').exists())
    if adaptive_only:
        return suggestions
    taken = {suggestion['workout_id'] for suggestion in suggestions}
    made_hard = set()
    prefs = week.athlete.plan_preferences

    for missed in sorted(generated, key=lambda w: w.scheduled_date):
        if missed.id in adaptive_sources:
            continue
        # Suggestions shown together account for each other (made_hard, taken).
        day = next((d for d in upcoming if d.id not in taken
                    and _can_make_up(missed, d, workouts, longest, today, made_hard, prefs)), None)
        if not day:
            continue
        taken.add(day.id)
        made_hard.add(day.scheduled_date)
        kind = (_type(missed) or 'hard').replace('_', ' ')
        suggestions.append({
            # The change and the target's date are in the key, so approval for one
            # change can't be used for a different one.
            # The target's date and current type are in the key too: a target
            # edited since the list was shown no longer matches.
            'key': f'missed:{missed.id}:{day.id}:{day.scheduled_date.isoformat()}:{_type(day)}:{_type(missed)}',
            'workout_id': day.id, 'action': 'replace', 'value': _type(missed), 'title': _label(day),
            'change': f'{day.name} becomes a {kind} session',
            'reason': (f'{_label(missed)} wasn’t recorded. {DAY[day.scheduled_date.weekday()]} is an easy day '
                       f'with no hard session the day before or after, so the missed work fits there.'),
        })

    for done in generated:
        nxt = next((n for n in upcoming if n.id not in taken and _should_ease(done, n, today)), None)
        if not nxt:
            continue
        taken.add(nxt.id)
        ridden = local_day(done.completed_activity.started_at)
        suggestions.append({
            'key': f'ranlong:{done.id}:{nxt.id}:{nxt.scheduled_date.isoformat()}:{_type(nxt)}:endurance',
            'workout_id': nxt.id, 'action': 'replace', 'value': 'endurance', 'title': _label(nxt),
            'change': f'{nxt.name} becomes an endurance ride',
            'reason': (f'{_label(done)} ran {_overage(done)} min longer than planned (ridden '
                       f'{DAY[ridden.weekday()]}). An easy ride the next day keeps hard work off tired legs.'),
        })
    return suggestions


def _still_valid(key, week, today):
    """The approved change, checked on its own against the week as it is now
    (not by re-running the whole list, so leaving another suggestion out or
    applying in a different order can't block it). Returns (target, value)."""
    if key.startswith('adaptive:'):
        if _illness_plan(week, today):
            return None
        upcoming = sorted((w for w in _week_workouts(week) if w.training_week_id == week.id and _upcoming(w, today)),
                          key=lambda w: (w.scheduled_date, w.pk))
        suggestions, _ = _adaptive(week, upcoming, today, False)
        if any(suggestion['key'] == key for suggestion in suggestions):
            return next(w for w in upcoming if w.pk == int(key.split(':')[2])), 'endurance'
        return None
    try:
        kind, source_id, target_id, target_date, target_type, value = key.split(':')
        source_id, target_id = int(source_id), int(target_id)
    except ValueError:
        return None
    workouts, generated, longest = _context(week, today)
    by_id = {w.pk: w for w in generated}
    source, target = by_id.get(source_id), by_id.get(target_id)
    if (not source or not target or target.scheduled_date.isoformat() != target_date
            or _type(target) != target_type):
        return None
    if kind in ('missed', 'ranlong') and _illness_plan(week, today):
        return None   # during the pause or return, only easier replacements apply (a list shown earlier may still offer these)
    if kind == 'missed' and week.athlete.has_health_consent:
        upcoming = [w for w in generated if _upcoming(w, today)]
        _, adaptive_sources = _adaptive(week, upcoming, today, False)
        if source_id in adaptive_sources:
            return None
    if kind == 'missed' and value == _type(source) and _can_make_up(source, target, workouts, longest, today,
                                                                     prefs=week.athlete.plan_preferences):
        return target, value
    if kind == 'ranlong' and value == 'endurance' and _should_ease(source, target, today):
        return target, value
    if (kind in ('unwell', 'illness_return') and value == 'recovery' and source == target
            and _upcoming(target, today) and is_hard(target)):
        spell = _illness_plan(week, today)
        if spell and spell['current'] == (kind == 'unwell'):
            return target, value
    return None


class _Skip(Exception):
    pass


def apply(week, keys, today, *, coach=None):
    """Applies the chosen suggestions. Each is checked on its own and applied
    in one transaction, with the athlete and then the week's sessions locked
    (the order Garmin sends use), so it can't change a session completed,
    moved or deleted meanwhile; its edit and the made-up marker are saved
    together. Garmin follows only after the transaction commits.
    Returns (applied keys, skipped keys)."""
    from training.models import Athlete
    from training.services import garmin
    applied, skipped = [], []
    for key in keys:
        try:
            with transaction.atomic():
                week.athlete = Athlete.objects.select_for_update().get(pk=week.athlete_id)
                is_adaptive = key.startswith('adaptive:')
                locked = Q(training_week=week)
                if coach is not None and (not is_adaptive or not CoachAthlete.objects.select_for_update().filter(
                        coach=coach, athlete=week.athlete, status='active').exists()):
                    raise _Skip
                if is_adaptive:
                    if coach is None and week.athlete.coaches.filter(status='active').exists():
                        raise _Skip
                    source_id = key.split(':')[1]
                    if not source_id.isascii() or not source_id.isdecimal() or len(source_id) > 18:
                        raise _Skip
                    locked |= Q(pk=int(source_id))
                list(Workout.objects.select_for_update().filter(locked, athlete=week.athlete).order_by('pk'))
                found = _still_valid(key, week, today)
                if not found:
                    raise _Skip
                target, value = found
                target = adjust(target, 'replace', value, sync=False)
                if is_adaptive:
                    target.plan = {**target.plan, 'eased_from': int(source_id)}
                    target.save(update_fields=['plan'])
                if key.startswith('missed:'):
                    # The missed session is made up, so it isn't suggested again.
                    missed = Workout.objects.get(pk=int(key.split(':')[1]))
                    missed.plan = {**(missed.plan or {}), 'made_up_on': target.scheduled_date.isoformat()}
                    missed.save(update_fields=['plan'])
                transaction.on_commit(lambda target=target: garmin.sync_change(target))
        except (_Skip, AdjustError):
            skipped.append(key)
            continue
        applied.append(key)
    return applied, skipped
