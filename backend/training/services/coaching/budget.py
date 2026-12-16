"""How a week's minutes are shared between its rides, and trimmed to fit
the rider's hours or what their own rides left of the target."""
from . import sessions as lib

MID_HARD = {'resume_intensity': 'tempo', 'aerobic_base': 'tempo', 'threshold_development': 'threshold',
            'vo2_development': 'vo2', 'race_preparation': 'vo2', 'maintain': 'sweet_spot',
            'progressive_overload': 'threshold'}


def hard_session_type(objective, state):
    """The week's midweek hard session: the one aimed at the rider's limiter when
    the planner leans the week toward it (facts['key_session']), else the objective's."""
    lean = state.facts.get('key_session')
    return lean['type'] if lean else MID_HARD.get(objective, 'tempo')
RECOVERY_MINUTES = 30
MAX_MID_MINUTES = 90
EASIER_ROLE = {'hard_mid': 'endurance', 'long_hard': 'long'}
MIN_SESSION_MINUTES = 30   # allocate() never plans a ride shorter than this
BUDGET_TOLERANCE = 15      # minutes a generated week may run over what's left of the target


def generated_minutes(allocation, ctx):
    total = 0
    for session_type, params in allocation.values():
        structure, *_ = lib.build(session_type, params, ctx)
        total += round(structure_seconds(structure) / 60) if structure else 0
    return total


def hours_to_minutes(hours):
    """Whole minutes in the hours a rider entered, rounded before truncating so
    2.05 h is 123 minutes, not 122.99… (one conversion for every check)."""
    return int(round(hours * 60, 6))


def round15(minutes):
    return int(round(minutes / 15) * 15)


def allocate(roles, target, state, objective, ctx):
    """weekday -> (session_type, params), with the long ride kept the week's
    longest easy ride."""
    f = state.facts
    plan = {}
    used = 0
    has_after = 'after_long' in roles.values()
    longest = max(f['longest14_minutes'], 60)
    long_day = long_minutes = None
    for d, role in roles.items():
        if role == 'rest':
            plan[d] = ('rest', {})
        elif role in ('recovery', 'pre_long'):
            plan[d] = ('recovery', {'duration_min': RECOVERY_MINUTES, 'spin_ups': 3 if role == 'pre_long' else 0})
            used += RECOVERY_MINUTES
        elif role in ('long', 'long_hard'):
            minutes = min(max(30, round15(target * (0.33 if has_after else 0.4))), longest)
            plan[d] = ('long_controlled' if role == 'long_hard' else 'endurance', {'duration_min': minutes})
            used += minutes
            long_day, long_minutes = d, minutes
        elif role == 'after_long':
            minutes = max(30, round15(target * 0.17))
            plan[d] = ('endurance', {'duration_min': minutes})
            used += minutes
        elif role == 'hard_mid':
            plan[d] = (hard_session_type(objective, state), {})
            # The rest of the week is shared out as for the usual session, so a session aimed
            # at the rider's limiter changes only itself.
            structure, *_ = lib.build(MID_HARD.get(objective, 'tempo'), {}, ctx)
            used += round(structure_seconds(structure) / 60)
    mids = [d for d, r in roles.items() if r in ('endurance', 'cadence')]
    if mids:
        left = target - used
        each = max(30, min(MAX_MID_MINUTES, (left // len(mids)) // 15 * 15))
        minutes = {d: each for d in mids}
        spare = left - each * len(mids)
        for d in mids:
            if spare >= 15 and minutes[d] + 15 <= MAX_MID_MINUTES:
                minutes[d] += 15
                spare -= 15
        for d in mids:
            if roles[d] == 'cadence':
                plan[d] = ('endurance_cadence', {'duration_min': minutes[d], 'reps': max(2, min(6, (minutes[d] - 15) // 5))})
            else:
                plan[d] = ('endurance', {'duration_min': minutes[d]})
    return _long_stays_longest(plan, roles, long_day, long_minutes, longest)


def _long_stays_longest(plan, roles, long_day, long_minutes, longest):
    """No easy ride (mid-week or the day after) runs longer than the long
    ride. The long ride grows toward the longest easy ride (up to the longest
    recent ride), taking the time from the easy rides, longest first, so the
    week's total stays the same where it can."""
    easy = [d for d, r in roles.items() if r in ('endurance', 'cadence', 'after_long')]
    if long_day is None or not easy:
        return plan
    minutes = {d: plan[d][1]['duration_min'] for d in easy}
    if max(minutes.values()) <= long_minutes:
        return plan
    final = max(long_minutes, min(longest, max(minutes.values())))
    capped = {d: min(m, final) for d, m in minutes.items()}
    spare = sum(minutes.values()) - sum(capped.values())   # time cut from rides above the long ride
    while final - long_minutes > spare:
        # Take what the long ride still needs (up to 15 minutes at a time) from
        # the longest easy ride; if none can give it, the long ride grows less.
        take = min(15, final - long_minutes - spare)
        d = max(capped, key=lambda x: (capped[x], -x))
        if capped[d] - take >= MIN_SESSION_MINUTES:
            capped[d] -= take
            spare += take
        else:
            final -= take
    # Time the long ride couldn't take (the recent-ride cap) goes to the shorter
    # easy rides, up to the long ride's length, shortest first.
    leftover = spare - (final - long_minutes)
    for d in sorted(capped, key=lambda x: (capped[x], x)):
        add = min(leftover, final - capped[d])
        if add > 0:
            capped[d] += add
            leftover -= add
    for d in easy:
        kind, params = plan[d]
        params = {**params, 'duration_min': capped[d]}
        if kind == 'endurance_cadence':
            params['reps'] = max(2, min(6, (capped[d] - 15) // 5))
        plan[d] = (kind, params)
    kind, params = plan[long_day]
    plan[long_day] = (kind, {**params, 'duration_min': final})
    return plan


def small_week_keeps_long_ride(roles, allocation, target, state, objective, ctx):
    """In a week too small for both, the long ride wins: a mid-week hard
    session that would run longer than it becomes an easy ride instead."""
    long_day = next((d for d, r in roles.items() if r in ('long', 'long_hard')), None)
    if long_day is None:
        return roles, allocation
    long_minutes = allocation[long_day][1].get('duration_min', 0)
    # Only when the week's time is what keeps the long ride short: when the
    # rider's longest recent ride already caps it, the session stays.
    longest = max(state.facts['longest14_minutes'], 60)
    if long_minutes >= longest:
        return roles, allocation
    too_long = [d for d, r in roles.items() if r == 'hard_mid' and generated_minutes({d: allocation[d]}, ctx) > long_minutes]
    if not too_long:
        return roles, allocation
    # First try growing the long ride to the session's length within the
    # week's time, so both fit and the hard session stays.
    needed = min(longest, max(generated_minutes({d: allocation[d]}, ctx) for d in too_long)) - long_minutes
    easy = sorted((d for d, r in roles.items() if r in ('endurance', 'cadence', 'after_long')),
                  key=lambda d: -allocation[d][1]['duration_min'])
    # Unplanned time in the week goes first, then time from the easy rides.
    # Signed: a week already over its time has to make that up too.
    slack = target - generated_minutes(allocation, ctx)
    if slack + sum(max(0, allocation[d][1]['duration_min'] - MIN_SESSION_MINUTES) for d in easy) >= needed:
        allocation = dict(allocation)
        left = max(0, needed - slack)
        for d in easy:
            kind, params = allocation[d]
            give = min(left, params['duration_min'] - MIN_SESSION_MINUTES)
            if give > 0:
                params = {**params, 'duration_min': params['duration_min'] - give}
                if kind == 'endurance_cadence':
                    params['reps'] = max(2, min(6, (params['duration_min'] - 15) // 5))
                allocation[d] = (kind, params)
                left -= give
        kind, params = allocation[long_day]
        allocation[long_day] = (kind, {**params, 'duration_min': long_minutes + needed})
        return roles, allocation
    # Then try dropping easy rides and recovery spins, shortest first, before giving up the hard
    # session: the week's intensity matters more than one more easy day.
    dropped = []
    droppable = easy + [d for d, r in roles.items() if r in ('recovery', 'pre_long')]
    for d in sorted(droppable, key=lambda x: (allocation[x][1]['duration_min'], x)):
        dropped.append(d)
        slack += allocation[d][1]['duration_min']
        kept = [e for e in easy if e not in dropped]
        if slack + sum(max(0, allocation[e][1]['duration_min'] - MIN_SESSION_MINUTES) for e in kept) >= needed:
            trial_roles = {**roles, **{x: 'rest' for x in dropped}}
            trial = {**allocation, **{x: ('rest', {}) for x in dropped}}
            result = small_week_keeps_long_ride(trial_roles, trial, target, state, objective, ctx)
            if all(result[0][x] == 'hard_mid' for x in too_long):
                return result
            break   # dropping didn't save the session: keep every day and ease it instead
    roles = {**roles, **{d: 'endurance' for d in too_long}}
    return roles, allocate(roles, target, state, objective, ctx)


def _shorten_long_to_fit(roles, allocation, budget, ctx):
    """The long ride shortened just enough to bring the week within budget,
    when that alone fits and it stays no shorter than the week's other rides
    (counted at their built length); otherwise the allocation unchanged."""
    total = generated_minutes(allocation, ctx)
    long_day = next((d for d, r in roles.items() if r in ('long', 'long_hard')), None)
    if long_day is None or total <= budget:
        return allocation
    others = [generated_minutes({d: allocation[d]}, ctx) for d, r in roles.items() if r != 'rest' and d != long_day]
    shorter = allocation[long_day][1]['duration_min'] - (total - budget)
    if shorter < max([MIN_SESSION_MINUTES] + others):
        return allocation
    kind, params = allocation[long_day]
    return {**allocation, long_day: (kind, {**params, 'duration_min': shorter})}


def structure_seconds(structure):
    from training.services.workout_structure import estimated_seconds
    return estimated_seconds(structure) or 0


def fit_budget(roles, allocation, budget, hours_limit, target, state, objective, ctx, day_caps=None):
    """(roles, allocation, generated minutes) trimmed to at most budget
    minutes. hours_limit: the rider gave hours, so the long ride may be
    shortened before a day is dropped. day_caps(roles, allocation): keeps each
    session within its weekday's hours, applied to every allocation tried."""
    caps = day_caps or (lambda r, a: (r, a))
    roles, allocation = caps(dict(roles), allocation)

    def allocate_capped(trial_roles):
        return caps(trial_roles, allocate(trial_roles, target, state, objective, ctx))

    planned_total = generated_minutes(allocation, ctx)
    if planned_total > budget:
        # Hard sessions have a fixed length and every ride has a minimum, so what
        # was generated can still run past what the rider's own rides left or
        # the hours they have. Drop the easiest generated rides (then hard ones)
        # until it fits.
        # With an hours limit, shortening the long ride is tried before dropping
        # a day, and again after each drop and on each retry.
        fit = (lambda r, a: _shorten_long_to_fit(r, a, budget, ctx)) if hours_limit else (lambda r, a: a)
        allocation = fit(roles, allocation)
        planned_total = generated_minutes(allocation, ctx)
        dropped = []
        while planned_total > budget:
            ride_days = [d for d, r in roles.items() if r != 'rest']
            if not ride_days:
                break
            # min() drops the first key: easy rides (False, False) go first, then
            # hard sessions (False, True), the long ride (True, ...) last; shortest first within each.
            drop = min(ride_days, key=lambda d: (roles[d] in ('long', 'long_hard'), roles[d] in EASIER_ROLE,
                                                 allocation[d][1].get('duration_min', 0), d))
            dropped.append((drop, roles[drop]))
            roles[drop] = 'rest'
            roles, allocation = allocate_capped(roles)
            allocation = fit(roles, allocation)
            planned_total = generated_minutes(allocation, ctx)
        # Once a big session is gone, an easier ride dropped before it may fit
        # again: try them back, most recently dropped first.
        for day, role in reversed(dropped[:-1]):
            trial, trial_allocation = allocate_capped({**roles, day: role})
            trial_allocation = fit(trial, trial_allocation)
            if generated_minutes(trial_allocation, ctx) <= budget:
                roles, allocation = trial, trial_allocation
                planned_total = generated_minutes(allocation, ctx)
    return roles, allocation, planned_total


# ------------------------------------------------- the rider's weekday settings

def day_kind(prefs, weekday):
    """'hard' (the rider's hard day), 'easy' (no hard session) or 'either', from their standing settings."""
    kinds = (prefs or {}).get('day_kinds') or []
    return kinds[weekday] if 0 <= weekday < len(kinds) else 'either'


def day_cap(prefs, weekday):
    """The most minutes the rider has on that weekday, or None for no limit."""
    hours = (prefs or {}).get('day_hours') or []
    limit = hours[weekday] if 0 <= weekday < len(hours) else None
    return hours_to_minutes(limit) if limit else None


def cap_days(roles, allocation, prefs, ctx):
    """(roles, allocation) with no session longer than the hours the rider has that day: a ride is
    shortened to fit (whole quarter hours), a fixed-length hard session that can't fit becomes an
    easy ride that does, and a day with less than a session's minimum gets none."""
    roles, allocation = dict(roles), dict(allocation)
    for d, (kind, params) in allocation.items():
        cap = day_cap(prefs, d)
        if cap is None or kind == 'rest' or generated_minutes({d: (kind, params)}, ctx) <= cap:
            continue
        allowed = cap // 15 * 15
        if allowed < MIN_SESSION_MINUTES:
            roles[d], allocation[d] = 'rest', ('rest', {})
        elif 'duration_min' in params:
            params = {**params, 'duration_min': allowed}
            if kind == 'endurance_cadence':
                params['reps'] = max(2, min(6, (allowed - 15) // 5))
            allocation[d] = (kind, params)
        else:
            roles[d], allocation[d] = 'endurance', ('endurance', {'duration_min': allowed})
    return roles, allocation
