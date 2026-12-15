"""Dates the rider can't ride, or has less time on: travel, work, time off. They're kept on the
rider's plan preferences as `date_exceptions`, [{id, start, end, hours, note}] (hours None: no
riding), and win over the standing weekday settings wherever a plan is made or changed: week
generation, session swaps and make-up suggestions. A planned workout already on such a date is
flagged for the rider to review (`conflicts`)."""
import uuid
from datetime import date, timedelta

from .budget import day_cap, hours_to_minutes

KEY = 'date_exceptions'
MAX_EXCEPTIONS = 50
MAX_DAYS = 120     # one exception covers at most about four months
MAX_NOTE = 120
KEEP_DAYS = 90     # an exception that ended longer ago than this is dropped when the list is next saved


def clean_exception(data, today):
    """{start, end, hours, note} from the rider's input, or ValueError with a plain message.
    hours None: no riding on those dates; 0.5-12: the most hours the rider has on each of them."""
    if not isinstance(data, dict):
        raise ValueError('Send {start, end, hours, note}.')
    try:
        start = date.fromisoformat(str(data.get('start')))
        end = date.fromisoformat(str(data.get('end') or data.get('start')))
    except ValueError:
        raise ValueError('start and end must be dates (YYYY-MM-DD).') from None
    if end < start:
        raise ValueError('The end date must be on or after the start date.')
    if end < today:
        raise ValueError('Those dates have already passed.')
    if (end - start).days + 1 > MAX_DAYS:
        raise ValueError(f'One exception can cover at most {MAX_DAYS} days.')
    hours = data.get('hours')
    if hours is not None and (isinstance(hours, bool) or not isinstance(hours, (int, float)) or not 0.5 <= hours <= 12):
        raise ValueError('hours must be empty (no riding) or from 0.5 to 12.')
    note = data.get('note') or ''
    if not isinstance(note, str) or len(note.strip()) > MAX_NOTE:
        raise ValueError(f'The note must be text of at most {MAX_NOTE} characters.')
    return {'start': start.isoformat(), 'end': end.isoformat(), 'hours': hours, 'note': note.strip()}


def exceptions(prefs):
    return list((prefs or {}).get(KEY) or [])


def added(prefs, exception, today):
    """The rider's exceptions with `exception` added (given an id), earliest first; ones long past are dropped."""
    cutoff = (today - timedelta(days=KEEP_DAYS)).isoformat()
    kept = [e for e in exceptions(prefs) if e['end'] >= cutoff]
    if len(kept) >= MAX_EXCEPTIONS:
        raise ValueError(f'You can keep at most {MAX_EXCEPTIONS} date exceptions. Remove one first.')
    return sorted(kept + [{**exception, 'id': uuid.uuid4().hex[:12]}], key=lambda e: (e['start'], e['end'], e['id']))


def on_day(prefs, day):
    """The exception that sets `day`, or None: no riding wins over fewer hours, and the fewest hours win."""
    iso = day.isoformat()
    found = [e for e in exceptions(prefs) if e['start'] <= iso <= e['end']]
    return min(found, key=lambda e: (e['hours'] is not None, e['hours'] or 0), default=None)


def date_cap(prefs, day):
    """The most minutes the rider has on `day`: 0 when they can't ride, else the fewer of that date's
    hours and their weekday's; None for no limit."""
    weekly = day_cap(prefs, day.weekday())
    found = on_day(prefs, day)
    if not found:
        return weekly
    if found['hours'] is None:
        return 0
    minutes = hours_to_minutes(found['hours'])
    return minutes if weekly is None else min(minutes, weekly)


def for_week(prefs, week_start):
    """The preferences for generating the week from `week_start`: a date with no riding is a day the rider
    can't ride (and not the long-ride day), and a date with fewer hours caps that weekday and gets no
    strength session (`short_days`), so the day's workouts together fit. When the
    exceptions take every riding day the rider chose, the week has no rides rather than other days."""
    found = {d: on_day(prefs, week_start + timedelta(days=d)) for d in range(7)}
    if not any(found.values()):
        return prefs
    blocked = {d for d, e in found.items() if e and e['hours'] is None}
    hours = list(prefs.get('day_hours') or [None] * 7)
    for d, e in found.items():
        if e and e['hours'] is not None:
            hours[d] = e['hours'] if hours[d] is None else min(hours[d], e['hours'])
    chosen = list(prefs.get('ride_days') or [])
    rest = set(prefs.get('rest_days') or []) | blocked
    if chosen and set(chosen) <= blocked:
        rest = set(range(7))
    week = {**prefs, 'rest_days': sorted(rest), 'ride_days': [d for d in chosen if d not in blocked], 'day_hours': hours,
            'short_days': sorted(d for d, e in found.items() if e and e['hours'] is not None)}
    if prefs.get('long_day') in blocked:
        week['long_day'] = None
    return week


def day_minutes(workouts):
    """{date: minutes} of the workouts on each date, done or not (a rest day takes none)."""
    totals = {}
    for workout in workouts:
        if workout.workout_type != 'Rest':
            totals[workout.scheduled_date] = totals.get(workout.scheduled_date, 0) + (workout.duration_minutes or 0)
    return totals


def time_left(prefs, day, workouts, skip=()):
    """The minutes the rider has on `day` after the other workouts on it (all but those with an id in
    `skip`): 0 when they can't ride or it's full, None for no limit."""
    cap = date_cap(prefs, day)
    if cap is None:
        return None
    return max(0, cap - day_minutes(w for w in workouts if w.scheduled_date == day and w.pk not in skip).get(day, 0))


def week_basis(prefs, week_start):
    """[[date, hours]] for each date of the week with an exception (hours None: no riding): what a week was
    planned around. No ids or notes, so it changes only when the week's availability does."""
    days = (week_start + timedelta(days=d) for d in range(7))
    return [[day.isoformat(), found['hours']] for day in days if (found := on_day(prefs, day))]


def conflict(prefs, workout, day_total=None):
    """Why a planned workout no longer fits its date, or None: the rider can't ride that day, or the
    workouts that date (`day_total` minutes, all of them; this one alone when not given) take longer
    than the hours they have. Rest days never conflict; done workouts are left alone."""
    if workout.workout_type == 'Rest' or workout.completed_activity_id or workout.status == 'completed':
        return None
    found = on_day(prefs, workout.scheduled_date)
    if not found:
        return None
    if found['hours'] is None:
        return {'exception_id': found['id'], 'reason': 'blocked'}
    limit = hours_to_minutes(found['hours'])
    total = (workout.duration_minutes or 0) if day_total is None else day_total
    if total > limit:
        return {'exception_id': found['id'], 'reason': 'too_long', 'limit_minutes': limit, 'day_minutes': total}
    return None


def conflicts(athlete, today):
    """[{workout_id, date, title, minutes, generated, exception_id, reason, limit_minutes?, day_minutes?}]: the rider's
    upcoming workouts on dates their exceptions block or shorten, earliest first."""
    prefs = athlete.plan_preferences
    found = exceptions(prefs)
    if not found:
        return []
    last = date.fromisoformat(max(e['end'] for e in found))
    if last < today:
        return []
    workouts = list(athlete.workouts.filter(is_draft=False, scheduled_date__range=(today, last)).order_by('scheduled_date', 'id'))
    totals = day_minutes(workouts)
    out = []
    for workout in workouts:
        why = conflict(prefs, workout, totals.get(workout.scheduled_date, 0))
        if why:
            out.append({'workout_id': workout.id, 'date': workout.scheduled_date.isoformat(), 'title': workout.name,
                        'minutes': workout.duration_minutes, 'generated': workout.training_week_id is not None, **why})
    return out
