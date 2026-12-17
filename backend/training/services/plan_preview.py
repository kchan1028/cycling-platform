"""Preview changes to the next four weeks before making them: the rider moves, skips or shortens upcoming
sessions, and sees planned load, fitness, fatigue and form for the saved plan and for the plan with those
changes. Both projections run through `season_load` from the same recorded rides; only the planned sessions
differ. `preview` saves nothing. `save` makes the confirmed changes together, only if nothing the preview showed
has changed, each the way its usual edit makes it (a weekly-plan session's own edit, the calendar's workout
edit, or removal), with Garmin and Wahoo handled as those edits handle them."""
import hashlib
import json
from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone

from training.models import Athlete, Workout
from training.services import garmin, wahoo, workout_block
from training.services.coaching.persist import AdjustError, adjust
from training.services.coaching import availability
from training.services.coaching.swaps import MIN_MINUTES, SHORTER_SHARE, swap_options
from training.services.season_analysis import DAY, planned_load, planned_workouts, season_load, steep_ramp

PREVIEW_DAYS = 28        # the next four weeks, from today
MAX_CHANGES = 60         # more than four weeks of sessions, so a request stays small
MOVE, SKIP, SHORTEN = 'move', 'skip', 'shorten'
SHORTEN_KINDS = ('shorter', 'fit')   # the weekly plan's swaps that shorten a session


class PreviewError(ValueError):
    pass


def window(today):
    """The first and last day the preview covers."""
    return today, today + timedelta(days=PREVIEW_DAYS - 1)


def _load(workout, minutes=None):
    """The session's planned load, or None when there's no estimate (no duration or intensity to go on)."""
    load = planned_load(workout.duration_minutes if minutes is None else minutes, workout.target_intensity,
                        workout.workout_type)
    return round(load, 1) if load > 0 else None


def _generated(workout):
    return bool(workout.training_week_id and workout.plan)


def shorten_options(workout, today):
    """[{key, minutes, load, apply}]: the shorter versions of a session. A weekly-plan session uses the plan's own
    shorter swaps (its steps are rebuilt); a workout without steps keeps SHORTER_SHARE of its time. A workout
    with its own steps has none: its steps set its length."""
    if _generated(workout):
        return [{'key': swap['kind'], 'minutes': swap['minutes'], 'intensity': swap['intensity'], 'load': swap['load'] or None,
                 'apply': {'kind': 'session', 'action': swap['action'], 'value': swap['value']}}
                for swap in swap_options(workout, today) if swap['kind'] in SHORTEN_KINDS]
    if workout.structure or workout.workout_type == 'Rest':
        return []
    minutes = max(MIN_MINUTES, int((workout.duration_minutes or 0) * SHORTER_SHARE) // 5 * 5)
    if minutes >= (workout.duration_minutes or 0):
        return []
    return [{'key': 'shorter', 'minutes': minutes, 'intensity': workout.target_intensity, 'load': _load(workout, minutes),
             'apply': {'kind': 'workout', 'fields': {'duration_minutes': minutes}}}]


def _devices(workout):
    return {'garmin': bool(workout.garmin_schedule_id), 'wahoo': bool(workout.wahoo_workout_id or wahoo.out_of_date(workout))}


def _parse(data, sessions, today, last):
    """{workout id: change} from {changes: [{workout_id, action, date?, option?}]}, or PreviewError."""
    if not isinstance(data, dict):
        raise PreviewError('Send {changes: [...]}.')
    changes = data.get('changes', [])
    if not isinstance(changes, list):
        raise PreviewError('changes must be a list.')
    if len(changes) > MAX_CHANGES:
        raise PreviewError(f'Preview at most {MAX_CHANGES} changes at a time.')
    parsed = {}
    for change in changes:
        if not isinstance(change, dict):
            raise PreviewError('Each change needs a workout_id and an action.')
        workout = sessions.get(change.get('workout_id')) if type(change.get('workout_id')) is int else None
        if not workout:
            raise PreviewError('One of these sessions is no longer planned in the next four weeks. Start the preview again.')
        if workout.pk in parsed:
            raise PreviewError(f'Choose one change for {workout.name}.')
        action = change.get('action')
        if action == MOVE:
            try:
                day = date.fromisoformat(str(change.get('date')))
            except ValueError:
                raise PreviewError('A move needs a date (YYYY-MM-DD).') from None
            if not today <= day <= last:
                raise PreviewError(f'Move {workout.name} to a date in the next four weeks.')
            if day == workout.scheduled_date:
                raise PreviewError(f'Choose a different date for {workout.name}.')
            parsed[workout.pk] = {'action': MOVE, 'date': day}
        elif action == SKIP:
            parsed[workout.pk] = {'action': SKIP}
        elif action == SHORTEN:
            option = next((o for o in shorten_options(workout, today) if o['key'] == change.get('option')), None)
            if not option:
                raise PreviewError(f'{workout.name} can’t be shortened that way now. Start the preview again.')
            parsed[workout.pk] = {'action': SHORTEN, 'option': option}
        else:
            raise PreviewError('action must be "move", "skip" or "shorten".')
    return parsed


def _proposed_rows(sessions, changes):
    """(date, minutes, intensity, workout_type) for every session with the changes made."""
    for workout in sessions:
        change = changes.get(workout.pk, {})
        if change.get('action') == SKIP:
            continue
        day = change['date'] if change.get('action') == MOVE else workout.scheduled_date
        # A shortened weekly-plan session is rebuilt, and its new steps set its intensity.
        option = change['option'] if change.get('action') == SHORTEN else None
        minutes, intensity = (option['minutes'], option['intensity']) if option else (workout.duration_minutes, workout.target_intensity)
        yield day, minutes, intensity, workout.workout_type


def _apply(workout, change):
    """Which existing edit makes the change: a weekly-plan session's own edit (it keeps the plan's steps and
    camp notes in step), the calendar's workout edit, or removing the workout."""
    if change['action'] == SKIP:
        return {'kind': 'remove'}
    if change['action'] == SHORTEN:
        return change['option']['apply']
    week_start = workout.training_week.week_start if workout.training_week_id else None
    if _generated(workout) and week_start <= change['date'] <= week_start + timedelta(days=6):
        return {'kind': 'session', 'action': 'move', 'value': change['date'].isoformat()}
    return {'kind': 'workout', 'fields': {'scheduled_date': change['date'].isoformat()}}


def _change_json(workout, change, prefs, day_totals):
    out = {'workout_id': workout.pk, 'action': change['action'], 'name': workout.name,
           'date': workout.scheduled_date.isoformat(), 'minutes': workout.duration_minutes,
           'load': _load(workout), 'devices': _devices(workout), 'apply': _apply(workout, change), 'conflict': None}
    if change['action'] == MOVE:
        out['new_date'] = change['date'].isoformat()
        out['conflict'] = availability.conflict(prefs, workout_block.stand_in(workout, change['date']),
                                                day_totals.get(change['date'], 0))
    if change['action'] == SHORTEN:
        out['new_minutes'] = change['option']['minutes']
        out['new_load'] = change['option']['load']
    return out


def _day_totals(athlete, sessions, changes):
    """{date: minutes} on each date a session moves to, with the changes made (done workouts included)."""
    targets = {c['date'] for c in changes.values() if c['action'] == MOVE}
    if not targets:
        return {}
    moved = {pk for pk, c in changes.items() if c['action'] in (MOVE, SKIP)}
    shortened = {pk: c['option']['minutes'] for pk, c in changes.items() if c['action'] == SHORTEN}
    totals = {}
    for workout in athlete.workouts.filter(is_draft=False, scheduled_date__in=targets).exclude(workout_type='Rest'):
        if workout.pk not in moved:
            totals[workout.scheduled_date] = totals.get(workout.scheduled_date, 0) + shortened.get(
                workout.pk, workout.duration_minutes or 0)
    by_id = {w.pk: w for w in sessions}
    for pk, change in changes.items():
        if change['action'] == MOVE and by_id[pk].workout_type != 'Rest':
            totals[change['date']] = totals.get(change['date'], 0) + (by_id[pk].duration_minutes or 0)
    return totals


def _projection(season, rows, today):
    """Planned load and fitness, fatigue and form at the start, at the end of each week and at the end."""
    points = {point['date']: point for point in season['days']}

    def state(day):
        point = points.get(day.isoformat())
        return {'fitness': point['fitness'], 'fatigue': point['fatigue'], 'form': point['form']} if point else None

    loads = {}
    for day, minutes, intensity, workout_type in rows:
        loads[day] = loads.get(day, 0) + planned_load(minutes, intensity, workout_type)
    weeks = []
    for n in range(PREVIEW_DAYS // 7):
        first, last = today + timedelta(days=7 * n), today + timedelta(days=7 * n + 6)
        before, after = state(first - DAY), state(last)
        ramp = round(after['fitness'] - before['fitness'], 1) if before and after else None
        weeks.append({'start': first.isoformat(), 'end': last.isoformat(),
                      'planned_load': round(sum(v for d, v in loads.items() if first <= d <= last)),
                      **(after or {'fitness': None, 'fatigue': None, 'form': None}),
                      'ramp': ramp, 'steep': steep_ramp(ramp)})
    return {'planned_load': round(sum(loads.values())), 'start': state(today - DAY),
            'end': state(today + timedelta(days=PREVIEW_DAYS - 1)), 'weeks': weeks}


def _asked(data):
    """The changes as asked for, in a fixed order, so the token can tell a different set of changes."""
    changes = data.get('changes') if isinstance(data, dict) else None
    if not isinstance(changes, list):
        return []
    rows = [[c.get(key) for key in ('workout_id', 'action', 'date', 'option')] for c in changes if isinstance(c, dict)]
    return sorted(rows, key=lambda row: json.dumps(row, default=str))


def fingerprint(athlete, today, data):
    """Identifies everything the preview was worked out from: the day, the changes asked for, every workout in the
    four weeks (done ones count in a move's day total) with where it was sent, the rider's date exceptions and
    their recorded activities (the projections start from them). Saving refuses if any of it changed."""
    first, last = window(today)
    rows = [[w.pk, w.scheduled_date, w.name, w.workout_type, w.duration_minutes, w.target_intensity, w.structure,
             w.plan, w.training_week_id, w.status, w.completed_activity_id, w.garmin_workout_id, w.garmin_schedule_id,
             w.garmin_out_of_date, w.wahoo_plan_id, w.wahoo_workout_id, w.wahoo_scheduled_date]
            for w in athlete.workouts.filter(is_draft=False, scheduled_date__range=(first, last)).order_by('id')]
    # Every activity the projections read (a year before the window for the warm-up), with its date and load inputs.
    recorded = list(athlete.activities.filter(started_at__date__gte=first - timedelta(days=PREVIEW_DAYS + 366)).order_by('id')
                    .values_list('id', 'started_at', 'sport_type', 'duration_seconds', 'training_load', 'avg_power',
                                 'normalized_power', 'avg_hr', 'rpe', 'avg_power_source', 'duplicate_of_id'))
    state = {'today': today, 'changes': _asked(data), 'workouts': rows, 'recorded': recorded,
             'exceptions': availability.exceptions(athlete.plan_preferences)}
    return hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()


def _sessions(athlete, today):
    return planned_workouts(athlete, today, window(today)[1] + DAY, pending_today=True)


def preview(athlete, today, now, zone, data):
    """The rider's upcoming sessions with what each can change to, the changes asked for, and the saved and
    proposed projections over the next four weeks, from the same recorded history."""
    first, last = window(today)
    end = last + DAY   # season_load leaves out the last day's planned load, so it runs one day further
    # Taken before anything is read, so an edit made while the preview is worked out makes saving refuse it.
    token = fingerprint(athlete, today, data)
    sessions = list(_sessions(athlete, today).select_related('training_week').order_by('scheduled_date', 'id'))
    changes = _parse(data, {w.pk: w for w in sessions}, today, last)
    saved_rows = [(w.scheduled_date, w.duration_minutes, w.target_intensity, w.workout_type) for w in sessions]
    proposed_rows = list(_proposed_rows(sessions, changes))

    def project(rows):
        return season_load(athlete, today, now, zone, until=end, start=first - DAY, pending_today=True, sessions=rows)

    saved = project(saved_rows)
    # Recorded history is the same for both: without any, there's nothing to project from.
    history = bool(saved['days'])
    proposed = project(proposed_rows) if changes and history else saved
    prefs = athlete.plan_preferences
    day_totals = _day_totals(athlete, sessions, changes)
    return {
        'start': first.isoformat(), 'end': last.isoformat(), 'history': history,
        'sessions': [{'id': w.pk, 'date': w.scheduled_date.isoformat(), 'name': w.name, 'workout_type': w.workout_type,
                      'minutes': w.duration_minutes, 'load': _load(w), 'generated': _generated(w),
                      'shorten': [{k: o[k] for k in ('key', 'minutes', 'load')} for o in shorten_options(w, today)]}
                     for w in sessions],
        'changes': [_change_json(w, changes[w.pk], prefs, day_totals) for w in sessions if w.pk in changes],
        'saved': _projection(saved, saved_rows, today),
        'proposed': _projection(proposed, proposed_rows, today),
        'plan_token': token,
    }


GARMIN_BUDGET_SECONDS = 20   # after this, edited sessions stay marked out of date on Garmin for the rider to resend


class PlanChanged(PreviewError):
    pass


def save(athlete, today, data):
    """Saves previewed changes together, only if nothing the preview showed has changed (`plan_token`). Each change
    is made as its usual edit makes it: a weekly-plan session through `adjust`, a workout's date or length as the
    calendar's edit saves it (Garmin marked for a resend), a skip as a removal with its device copies queued.
    Garmin and Wahoo are reached after the commit. Returns what happened on each."""
    token = data.get('plan_token') if isinstance(data, dict) else None
    if not isinstance(token, str) or not token:
        raise PreviewError('Preview the changes before saving them.')
    edited, removed = [], 0
    with transaction.atomic():
        # Athlete row first, then the workouts: the order every calendar edit and device send locks in.
        athlete = Athlete.objects.select_for_update().get(pk=athlete.pk)   # as it is now, under the lock
        sessions = list(_sessions(athlete, today).select_for_update().order_by('scheduled_date', 'id'))
        if fingerprint(athlete, today, data) != token:
            raise PlanChanged('Your plan changed since this preview. Check the numbers again, then confirm.')
        by_id = {w.pk: Workout.objects.select_related('training_week', 'athlete').get(pk=w.pk) for w in sessions}
        changes = _parse(data, by_id, today, window(today)[1])
        if not changes:
            raise PreviewError('Choose at least one change.')
        order = {SHORTEN: 0, MOVE: 1, SKIP: 2}
        for pk, change in sorted(changes.items(), key=lambda item: order[item[1]['action']]):
            workout, how = by_id[pk], _apply(by_id[pk], change)
            if how['kind'] == 'remove':
                garmin.queue_removal(athlete, workout.garmin_workout_id, workout.garmin_schedule_id)
                wahoo.queue_removal(athlete, workout.wahoo_plan_id, workout.wahoo_workout_id)
                workout.delete()
                removed += 1
            elif how['kind'] == 'session':
                try:
                    adjust(workout, how['action'], how['value'], sync=False)
                except AdjustError as exc:
                    raise PreviewError(f'{workout.name}: {exc}') from None
                edited.append(pk)
            else:
                before = garmin.garmin_snapshot(workout)
                for field, value in how['fields'].items():
                    setattr(workout, field, date.fromisoformat(value) if field == 'scheduled_date' else value)
                workout.save(update_fields=list(how['fields']))
                if garmin.garmin_snapshot(workout) != before:
                    garmin.mark_needs_sync(pk)   # same transaction as the edit
                edited.append(pk)
    garmin_sync = {}
    deadline = timezone.now() + timedelta(seconds=GARMIN_BUDGET_SECONDS)
    for workout in Workout.objects.filter(pk__in=edited, garmin_out_of_date=True).select_related('athlete'):
        garmin_sync[workout.pk] = garmin.sync_change(workout) if timezone.now() < deadline else 'failed'
    return {
        'saved': len(edited) + removed,
        'garmin_sync': garmin_sync,
        'garmin_removal': garmin.flush_removals(athlete) if removed else 'unchanged',
        'wahoo_removal': wahoo.flush_removals(athlete) if removed else 'unchanged',
        'wahoo_resend': sum(1 for w in Workout.objects.filter(pk__in=edited) if wahoo.out_of_date(w)),
    }
