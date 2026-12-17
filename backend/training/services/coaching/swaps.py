"""Ready-made swaps for a planned session that keep its purpose: a shorter version, one cut to the
hours the rider has that date, an easier one (lower in the same zone) and the same session on another
day that suits it. Each shows the week's
planned load before and after. Nothing changes here: the rider applies a swap through `adjust`,
with the action and value given."""
import hashlib
import json
from datetime import timedelta

from training.services.season_analysis import planned_load

from . import sessions as lib
from .availability import time_left
from .budget import day_kind
from .persist import DURATION_TYPES, MANUAL_HARD_INTENSITY, REPS_TYPES, _intensity, lib_seconds

SHORTER_SHARE = 0.75   # a shorter easy ride keeps three quarters of its time
MIN_MINUTES = 20       # adjust() accepts no ride shorter than this


def _week(workout, margin=0):
    """The rider's workouts in the session's week, plus `margin` days either side."""
    start = workout.training_week.week_start
    return list(workout.athlete.workouts.filter(is_draft=False, scheduled_date__range=(
        start - timedelta(days=margin), start + timedelta(days=6 + margin))))


def swap_options(workout, today):
    """[{kind, action, value, title, minutes, detail, intensity, load, week_load_before, week_load_after}] for an
    upcoming generated session; [] for one already ridden, past, or that has nothing to swap."""
    plan = workout.plan or {}
    session_type = plan.get('session_type')
    if (not workout.training_week or workout.completed_activity_id or workout.scheduled_date < today
            or session_type in (None, 'rest', 'strength')):
        return []
    params = dict(plan.get('params') or {})
    ctx = workout.training_week.analysis.get('targets') or {'mode': 'rpe'}
    week = _week(workout)
    before = sum(planned_load(w.duration_minutes, w.target_intensity, w.workout_type) for w in week)
    current = planned_load(workout.duration_minutes, workout.target_intensity, workout.workout_type)

    current_structure = lib.build(session_type, params, ctx)[0]

    def option(kind, action, value, new_params, detail):
        structure, title, workout_type, _, _ = lib.build(session_type, new_params, ctx)
        minutes = round(lib_seconds(structure) / 60) if structure else 0
        intensity = _intensity(session_type, structure)   # the session's, after
        load = planned_load(minutes, intensity, workout_type)
        after = before - current + load
        swap = {'kind': kind, 'action': action, 'value': value, 'title': title, 'minutes': minutes, 'detail': detail,
                'intensity': intensity, 'load': round(load, 1),
                'week_load_before': round(before), 'week_load_after': round(after)}
        # What the swap was worked out from: the session as it is now and the week's load. Applied only while
        # both still match, so a retried "one interval fewer" can't take a second one off.
        basis = [workout.scheduled_date.isoformat(), workout.duration_minutes, params, swap]
        swap['revision'] = hashlib.sha256(json.dumps(basis, sort_keys=True, default=str).encode()).hexdigest()[:16]
        return swap

    options = []
    # The time the rider has that date after any other workout on it.
    cap = time_left(workout.athlete.plan_preferences, workout.scheduled_date, week, skip={workout.pk})
    fit = _fit_minutes(session_type, workout.duration_minutes, cap)
    if fit:
        options.append(option('fit', 'duration', fit, {**params, 'duration_min': fit},
                              f'{fit} min to fit the time you have that day, same zone'))
    if session_type in DURATION_TYPES and session_type != 'endurance_cadence':
        minutes = max(MIN_MINUTES, int(workout.duration_minutes * SHORTER_SHARE) // 5 * 5)
        if minutes < workout.duration_minutes and minutes != fit:
            options.append(option('shorter', 'duration', minutes, {**params, 'duration_min': minutes},
                                  f'{minutes} min instead of {workout.duration_minutes}, same zone'))
    elif session_type in REPS_TYPES:
        reps = int(params.get('reps') or lib.defaults(session_type)['reps'])
        if reps > 1:
            new = {**params, 'reps': reps - 1}
            if session_type == 'endurance_cadence':
                new['duration_min'] = max(params.get('duration_min', 60), 15 + 5 * new['reps'])
            options.append(option('shorter', 'reps', -1, new, f'{reps - 1} intervals instead of {reps}, same zone'))
    intensity = int(params.get('intensity', 0))
    easier = {**params, 'intensity': intensity - 1}
    # Only when it changes the targets: a session ridden by feel (no power or heart-rate targets) is the same.
    if session_type != 'ftp_test' and intensity > -3 and lib.build(session_type, easier, ctx)[0] != current_structure:
        options.append(option('easier', 'intensity', -1, easier, 'The same session at the lower end of its zone'))
    if cap is not None:
        # Every same-day swap fits the time the rider has that date (none does when they can't ride).
        options = [swap for swap in options if swap['minutes'] <= cap]
    # The day either side of the week too: a hard session on the next Monday rules out this Sunday.
    day = _move_day(workout, _week(workout, margin=1), today)
    if day:
        moved = option('moved', 'move', day.isoformat(), params, f'Moved to {day:%A}, the same session')
        moved['week_load_after'] = moved['week_load_before']   # the same session: the week's load is unchanged
        options.append(moved)
    return options


def _fit_minutes(session_type, duration, cap):
    """Minutes (whole fives) within `cap`, the minutes the rider has left on the session's date, when the session
    is longer and its length can change; None when it already fits, there's no time that day, or too little."""
    if session_type not in DURATION_TYPES or session_type == 'endurance_cadence' or not cap or cap >= duration:
        return None
    minutes = cap // 5 * 5
    return minutes if minutes >= MIN_MINUTES else None


def _move_day(workout, week, today):
    """The nearest later day this week with no ride on it that suits the session: within the hours the
    rider has that date, and for a hard session not an easy day nor beside another hard one."""
    prefs = workout.athlete.plan_preferences
    hard = (workout.plan or {}).get('session_type') in lib.HARD_TYPES
    rides = [w for w in week if w.pk != workout.pk and w.workout_type not in ('Rest', 'Strength')]   # week: with a day either side
    ridden_days = {w.scheduled_date for w in rides}
    # Generated sessions say whether they're hard; the rider's own workouts count by their intensity.
    hard_days = {w.scheduled_date for w in rides if (w.plan or {}).get('hard')
                 or (w.plan or {}).get('session_type') in lib.HARD_TYPES
                 or (not w.training_week_id and (w.target_intensity or 0) >= MANUAL_HARD_INTENSITY)}
    start = workout.training_week.week_start
    for offset in range(7):
        day = start + timedelta(days=offset)
        if day <= workout.scheduled_date or day < today or day in ridden_days:
            continue
        cap = time_left(prefs, day, week, skip={workout.pk})
        if cap is not None and cap < workout.duration_minutes:
            continue
        if hard and (day_kind(prefs, day.weekday()) == 'easy' or any(abs((day - h).days) <= 1 for h in hard_days)):
            continue
        return day
    return None


def chosen_swap(workout, today, revision):
    """The swap with that revision as it stands now, or None when it no longer applies (the session or its
    week changed since the rider saw it: the swap was already applied, or a ride was put on a move's day)."""
    return next((swap for swap in swap_options(workout, today) if swap['revision'] == revision), None)
