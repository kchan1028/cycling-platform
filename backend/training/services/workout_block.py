"""Move or copy a block of planned workouts: every workout in a date range shifts by the same number of
days to a new start date, so the sessions keep their order, spacing and targets. A preview lists the new
dates, the sessions already on them and the rider's availability conflicts there; applying it changes the
whole block in one transaction, and only if nothing it showed has changed. Done or ride-linked workouts
stay where they are and are listed as skipped."""
import hashlib
import json
from datetime import date, timedelta

from training.models import Workout
from training.services.coaching import availability

MOVE, COPY = 'move', 'copy'
MAX_RANGE_DAYS = 42      # the selection: at most six weeks
MAX_SHIFT_DAYS = 366     # how far a block can go, either way
MAX_WORKOUTS = 120       # on the source and destination dates together, so a preview stays small
# Markers that tie a session to one date or to another session; a copy is a new, standalone session.
COPY_DROPS_PLAN_KEYS = ('eased_from', 'made_up_on', 'race_pacing_event')


class BlockError(ValueError):
    pass


def parse(data, today):
    """(mode, start, end, new_start) from the request, or BlockError with a plain message."""
    if not isinstance(data, dict):
        raise BlockError('Send {mode, start, end, new_start}.')
    mode = data.get('mode')
    if mode not in (MOVE, COPY):
        raise BlockError('mode must be "move" or "copy".')
    try:
        start = date.fromisoformat(str(data.get('start')))
        end = date.fromisoformat(str(data.get('end') or data.get('start')))
        new_start = date.fromisoformat(str(data.get('new_start')))
    except ValueError:
        raise BlockError('start, end and new_start must be dates (YYYY-MM-DD).') from None
    if end < start:
        raise BlockError('The end date must be on or after the start date.')
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise BlockError(f'Choose at most {MAX_RANGE_DAYS} days at a time.')
    if new_start == start:
        raise BlockError('Choose a different start date.')
    if abs((new_start - start).days) > MAX_SHIFT_DAYS:
        raise BlockError('Choose a new start date within a year of the current one.')
    if new_start < today:
        raise BlockError('Choose a new start date from today on.')
    try:
        new_start + (end - start)
    except OverflowError:
        raise BlockError('Choose an earlier new start date.') from None
    return mode, start, end, new_start


def _done(workout):
    if workout.completed_activity_id:
        return 'ride_linked'
    if workout.status == 'completed':
        return 'completed'
    return None


def _session(workout):
    return {'id': workout.id, 'date': workout.scheduled_date.isoformat(), 'name': workout.name,
            'workout_type': workout.workout_type, 'duration_minutes': workout.duration_minutes,
            'is_draft': workout.is_draft}


def windows(start, end, new_start):
    """The source and destination date ranges, which a preview reads and an apply locks."""
    shift = new_start - start
    return (start, end), (start + shift, end + shift)


def workouts_in(queryset, start, end, new_start):
    """The visible workouts on the source and destination dates, in a fixed order."""
    (a, b), (c, d) = windows(start, end, new_start)
    found = list(queryset.filter(scheduled_date__in=_dates(a, b) | _dates(c, d))
                 .order_by('scheduled_date', 'id')[:MAX_WORKOUTS + 1])
    if len(found) > MAX_WORKOUTS:
        raise BlockError(f'These dates hold more than {MAX_WORKOUTS} workouts. Choose fewer days.')
    return found


def _dates(first, last):
    return {first + timedelta(days=n) for n in range((last - first).days + 1)}


def plan(mode, start, end, new_start, workouts, prefs):
    """What the move or copy does to `workouts` (everything visible on the source and destination dates):
    {placements: [{workout, to, existing, conflict}], skipped: [{workout, reason}]}."""
    shift = new_start - start
    selected = [w for w in workouts if start <= w.scheduled_date <= end]
    placed = [w for w in selected if not _done(w)]
    skipped = [{'workout': w, 'reason': _done(w)} for w in selected if _done(w)]
    leaving = {w.pk for w in placed} if mode == MOVE else set()
    staying = [w for w in workouts if w.pk not in leaving]
    arriving = {}
    for w in placed:
        arriving.setdefault(w.scheduled_date + shift, []).append(w)
    placements = []
    for w in placed:
        to = w.scheduled_date + shift
        existing = [o for o in staying if o.scheduled_date == to]
        day_total = sum(o.duration_minutes or 0 for o in existing + arriving[to] if o.workout_type != 'Rest')
        placements.append({'workout': w, 'to': to, 'existing': existing,
                           'conflict': availability.conflict(prefs, stand_in(w, to), day_total)})
    return {'placements': placements, 'skipped': skipped}


def stand_in(workout, day):
    """An unsaved stand-in for `workout` on `day`, for the availability check."""
    return Workout(scheduled_date=day, workout_type=workout.workout_type, duration_minutes=workout.duration_minutes,
                   status='planned')


def preview_json(mode, start, end, new_start, result):
    return {
        'mode': mode, 'start': start.isoformat(), 'end': end.isoformat(), 'new_start': new_start.isoformat(),
        'shift_days': (new_start - start).days,
        'placements': [{**_session(p['workout']), 'new_date': p['to'].isoformat(),
                        'existing': [_session(o) for o in p['existing']], 'conflict': p['conflict']}
                       for p in result['placements']],
        'skipped': skipped_json(result),
    }


def skipped_json(result):
    return [{**_session(s['workout']), 'reason': s['reason']} for s in result['skipped']]


def fingerprint(viewer_id, mode, start, end, new_start, workouts, prefs):
    """Identifies exactly what was previewed: who, what, where to, every visible workout on those dates and the
    rider's date exceptions. Applying refuses if any of it changed."""
    def row(w):
        return [w.id, w.scheduled_date, w.name, w.workout_type, w.duration_minutes, w.target_intensity, w.notes,
                w.structure, w.plan, w.status, w.completed_activity_id, w.is_draft, w.assigned_by_id]
    state = {'viewer': viewer_id, 'mode': mode, 'range': [start, end, new_start], 'workouts': [row(w) for w in workouts],
             'exceptions': availability.exceptions(prefs)}
    return hashlib.sha256(json.dumps(state, sort_keys=True, default=str).encode()).hexdigest()


def written_by_plan(workout):
    """Whether the app wrote the workout (a planned session or a race pacing plan) or it was copied from one."""
    return bool(workout.from_plan or written_by_plan_details(workout.plan or {}))


def written_by_plan_details(plan):
    """The same, by the details kept with the original."""
    return bool(plan.get('session_type') or plan.get('race_pacing_event'))


def may_hold_figures(workout):
    """Whether the rider's numbers can be in it now. A withdrawal of consent took them out of a pacing plan or a copy
    for good, but a planned session gets new targets once consent and an FTP or zones are back."""
    return written_by_plan(workout) and (not workout.figures_removed or bool((workout.plan or {}).get('session_type')))


def copy_fields(workout, day, has_consent):
    """A new, unsent session with the same content as `workout` on `day`. Without training data consent a plan holds
    none of the rider's numbers, so its copy isn't marked as holding them."""
    plan_data = workout.plan
    if isinstance(plan_data, dict):
        plan_data = {k: v for k, v in plan_data.items() if k not in COPY_DROPS_PLAN_KEYS}
    return {'athlete_id': workout.athlete_id, 'scheduled_date': day, 'name': workout.name,
            'workout_type': workout.workout_type, 'duration_minutes': workout.duration_minutes,
            'target_intensity': workout.target_intensity, 'notes': workout.notes, 'structure': workout.structure,
            'plan': plan_data, 'from_plan': has_consent and written_by_plan(workout),
            'figures_removed': written_by_plan(workout) and not may_hold_figures(workout), 'is_draft': workout.is_draft}
