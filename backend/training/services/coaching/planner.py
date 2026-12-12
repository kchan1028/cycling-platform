"""Weekly plan generator: objective -> day layout -> sessions -> load checks
-> coach's notes. Rules, not a model: every choice traces to a fact in
AthleteState.facts, and every session carries the reason it exists."""
from datetime import timedelta

from . import sessions as lib
from .state import fmt_hours, pct_change
from . import season
from .types import LoadCheck, PlannedSession, TrainingWeekPlan

DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
OBJECTIVES = {
    # key: (label, max hard days, volume factor vs recent volume)
    'rebuild_consistency': ('Rebuild consistency', 1, 1.15),
    'aerobic_base': ('Aerobic base', 1, 1.10),
    'resume_intensity': ('Resume structured intensity', 2, 1.0),
    'threshold_development': ('Threshold development', 2, 1.05),
    'vo2_development': ('VO2 development', 2, 1.0),
    'race_preparation': ('Race preparation', 2, 0.7),
    'recovery': ('Recovery', 0, 0.6),
    'maintain': ('Maintain fitness', 2, 1.0),
    'progressive_overload': ('Progressive overload', 2, 1.08),
}
MID_HARD = {'resume_intensity': 'tempo', 'aerobic_base': 'tempo', 'threshold_development': 'threshold',
            'vo2_development': 'vo2', 'race_preparation': 'vo2', 'maintain': 'sweet_spot',
            'progressive_overload': 'threshold'}
NO_DATA_MINUTES = 180
RECOVERY_MINUTES = 30
MAX_MID_MINUTES = 90


# Below this, what's left of the weekly target after the rider's own rides
# isn't worth a generated ride.
MIN_GENERATED_MINUTES = 60


EASIER_ROLE = {'hard_mid': 'endurance', 'long_hard': 'long'}
MIN_SESSION_MINUTES = 30   # allocate() never plans a ride shorter than this
BUDGET_TOLERANCE = 15      # minutes a generated week may run over what's left of the target


def _generated_minutes(allocation, ctx):
    total = 0
    for session_type, params in allocation.values():
        structure, *_ = lib.build(session_type, params, ctx)
        total += round(_seconds(structure) / 60) if structure else 0
    return total


def _ease_around(roles, fixed_hard, max_hard, hard_count=None):
    """Generated hard sessions give way to the rider's own hard workouts: none
    on the day before or after one, and the rider's own hard workouts come
    out of the week's hard-session allowance first (mid-week hard days are
    eased before a hard long ride)."""
    if not fixed_hard:
        return roles
    roles = {d: EASIER_ROLE.get(role, role) if {d - 1, d, d + 1} & fixed_hard else role
             for d, role in roles.items()}
    allowed = max(0, max_hard - (len(fixed_hard) if hard_count is None else hard_count))
    hard_days = sorted((d for d, role in roles.items() if role in EASIER_ROLE),
                       key=lambda d: (roles[d] == 'long_hard', d))
    for d in hard_days[:max(0, len(hard_days) - allowed)]:
        roles[d] = EASIER_ROLE[roles[d]]
    return roles


def hours_to_minutes(hours):
    """Whole minutes in the hours a rider entered, rounded before truncating so
    2.05 h is 123 minutes, not 122.99… (one conversion for every check)."""
    return int(round(hours * 60, 6))


def round15(minutes):
    return int(round(minutes / 15) * 15)


def targets_context(state):
    return {'mode': state.target_mode, 'hr_zones': state.zones.hr_zones, 'ftp': state.zones.ftp,
            'ftp_status': state.ftp_status}


# ------------------------------------------------------------- objective

FOCUS = {
    # the rider's choice for the week -> (objective, how the coach notes say it)
    'easy': ('recovery', 'You asked for an easy week.'),
    'maintain': ('maintain', 'You asked to hold your fitness this week.'),
    'build': ('progressive_overload', 'You asked for a week that builds fitness.'),
}


PROTECTED = ('recovery', 'race_preparation', 'rebuild_consistency')


def choose_objective(state, focus=None):
    """The week's objective from the data, then the rider's focus for the
    week. An easy week is always allowed; a maintain or build week never
    overrides absorbing a spike or race week."""
    objective, reason = _objective_from_data(state)
    if focus not in FOCUS:
        return objective, reason
    asked, said = FOCUS[focus]
    if asked == objective:
        return objective, f'{said} {reason}'
    # Absorbing a spike, race week and rebuilding consistency all hold intensity
    # back on purpose; only an easier week replaces them.
    # With no recent riding there's nothing to progress from, so only easy applies too.
    if (objective in PROTECTED or not state.facts['avg8_hours']) and asked != 'recovery':
        return objective, f'{said} {reason} That comes first, so this week stays {OBJECTIVES[objective][0].lower()}.'
    state.season_block = None   # the rider's focus chose this week, not the season block
    return asked, f'{said} The data alone pointed to {OBJECTIVES[objective][0].lower()}: {reason}'


def _objective_from_data(state):
    a, f = state.assessments, state.facts
    if not f['avg8_hours']:
        return 'aerobic_base', 'There are no rides in the last 8 weeks, so the week starts with easy aerobic riding.'
    if f['last7_hours'] >= 1.5 * f['avg8_hours'] and f['last7_hard_days'] >= 2:
        return 'recovery', (f"Last week ({fmt_hours(f['last7_hours'])}) was "
                            f"{pct_change(f['last7_hours'], f['avg8_hours']):+.0%} above your 8-week average with "
                            f"{f['last7_hard_days']} hard days; this week absorbs it.")
    # Race week comes after absorbing a spike: recovery first, even before a race.
    if f['race_in_days'] is not None and 0 <= f['race_in_days'] <= 13:
        state.season_block = season.block_for(f['race_in_days'])   # the taper chose this week
        return 'race_preparation', f"Your target race is in {f['race_in_days']} days."
    if f.get('b_race_in_days') is not None:
        days = f['b_race_in_days']
        when = 'today' if days == 0 else f"in {days} day{'s' if days != 1 else ''}"
        return 'race_preparation', f"Your B race, {f['b_race_title']}, is {when}, so this week is a short taper."
    if a['fitness'].value == 'rebuilding' or a['consistency'].value == 'low':
        reason = (f"Fitness is {a['fitness'].value}: {a['fitness'].detail} Consistency is {a['consistency'].value}: "
                  f"{a['consistency'].detail}")
        if a['intensity'].value == 'high':
            reason += ' Recent riding was already mostly hard, so the extra riding this week is easy.'
        return 'rebuild_consistency', reason + " The aim is regular riding at about last week's volume, not more intensity."
    block = season.block_for(f['race_in_days'])
    if block:
        state.season_block = block   # recorded so the week can say the block chose it
        weeks = f"{block.weeks_to_race} week{'s' if block.weeks_to_race != 1 else ''}"
        return block.objective, (f"{block.label} block: {weeks} to your A race, so this week aims to "
                                 f"{block.purpose}.")
    if a['intensity'].value == 'insufficient':
        return 'resume_intensity', f"Consistency is {a['consistency'].value} but {a['intensity'].detail}"
    if a['endurance'].value == 'low':
        return 'aerobic_base', f"Endurance volume is low: {a['endurance'].detail}"
    if a['consistency'].value == 'good':
        return 'progressive_overload', f"Riding has been consistent ({a['consistency'].detail}), so the week adds a little load."
    return 'maintain', f"Load and intensity look balanced ({a['recent_load'].detail})"


def target_minutes(state, objective):
    """Weekly cycling minutes, progressing from current volume and capped so
    the week can't spike past recent weeks."""
    f = state.facts
    last7, avg4, avg8 = f['last7_hours'], f['avg4_hours'], f['avg8_hours']
    if not avg8:
        return NO_DATA_MINUTES
    base = max(last7, avg4)
    ceiling = min(max(1.3 * avg8, 1.1 * last7), max(1.15 * base, last7 + 1.0))
    factor = OBJECTIVES[objective][2]
    hours = base * factor if objective in ('recovery', 'race_preparation') else min(base * factor, ceiling)
    return max(60, int(hours * 60) // 15 * 15)


# ---------------------------------------------------------------- layout

def _tired_monday(state):
    """Whether the week starts the day after a hard or long ride."""
    last = state.facts['last_ride']
    return bool(last and last['day'] == state.as_of - timedelta(days=1) and (last['rating'] == 'hard' or last['minutes'] >= 150))


def _long_weekday(state, prefs):
    """The rider's chosen long-ride day, else the day they usually ride long."""
    chosen = prefs.get('long_day')
    return chosen if chosen is not None else state.facts['long_weekday']


def layout(state, objective, prefs, target=None):
    """weekday -> role. Roles: rest, long, long_hard, after_long, pre_long,
    endurance, cadence, recovery, hard_mid. Without riding-day preferences the
    number of days follows recent riding (+2) and what the target time allows."""
    f = state.facts
    rest_pref = set(prefs.get('rest_days') or [])
    tired = _tired_monday(state)
    if prefs.get('ride_days'):
        ride_days = sorted(set(prefs['ride_days']) - rest_pref)
    else:
        long_pref = _long_weekday(state, prefs)
        long_pref = long_pref if long_pref is not None else 5
        # Sunday comes last so a long day other than the weekend can't leave it out.
        order = [long_pref, 6 if long_pref == 5 else 5, 1, 3, 2, 4, 0, 6]
        recent = max(f['last7_ride_days'], round(f['avg4_ride_days']))
        count = 3 if objective == 'recovery' else max(3, min(5, recent + 2))
        if target:
            count = max(2, min(count, target // 40))
        ride_days = sorted([d for d in dict.fromkeys(order) if d not in rest_pref and not (d == 0 and tired and d != prefs.get('long_day'))][:count])
    roles = {d: 'rest' for d in range(7)}
    if not ride_days:
        return roles
    long_day = _long_weekday(state, prefs)
    long_day = long_day if long_day in ride_days else max(ride_days)
    if long_day == 0 and tired:
        # Not a long ride the day after a hard or long Sunday, even when chosen:
        # Monday stays a recovery spin and the long ride moves to the latest day left.
        later = [d for d in ride_days if d != 0]
        if not later:
            roles[0] = 'recovery'
            return roles
        long_day = max(later)
    max_hard = OBJECTIVES[objective][1]
    hard_long = max_hard >= 1 and f['hard_long_weekday'] == long_day
    roles[long_day] = 'long_hard' if hard_long else 'long'
    if long_day + 1 in ride_days:
        roles[long_day + 1] = 'after_long'
    if long_day - 1 in ride_days and hard_long:
        roles[long_day - 1] = 'pre_long'
    # Monday after a hard or long Sunday is a plain recovery spin (no spin-ups),
    # even when it would lead into the long ride.
    if 0 in ride_days and tired and roles[0] in ('rest', 'pre_long'):
        roles[0] = 'recovery'
    remaining = [d for d in ride_days if roles[d] == 'rest']
    chosen = []
    for d in remaining:          # endurance on non-consecutive days, recovery spins between
        if not chosen or d - chosen[-1] > 1:
            chosen.append(d)
    for d in remaining:
        roles[d] = 'endurance' if d in chosen else 'recovery'
    # At most one structured hard session midweek, and none without data.
    hard_left = min(1, max_hard - (1 if hard_long else 0)) if f['avg8_hours'] else 0
    for d in chosen:
        hard_days = [x for x, r in roles.items() if r in ('hard_mid', 'long_hard')]
        if hard_left > 0 and abs(d - long_day) >= 2 and all(abs(d - x) >= 2 for x in hard_days):
            roles[d] = 'hard_mid'
            hard_left -= 1
    cadence = f.get('cadence')
    easy_mids = [d for d in chosen if roles[d] == 'endurance']
    if cadence and cadence['median'] < 75 and easy_mids:
        roles[easy_mids[-1]] = 'cadence'
    return roles


def allocate(roles, target, state, objective, ctx, shaped=False):
    """weekday -> (session_type, params). shaped: the rider gave hours or a
    long-ride day, so the long ride is kept the week's longest easy ride."""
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
            session_type = MID_HARD.get(objective, 'tempo')
            structure, *_ = lib.build(session_type, {}, ctx)
            plan[d] = (session_type, {})
            used += round(_seconds(structure) / 60)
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
    return _long_stays_longest(plan, roles, long_day, long_minutes, longest) if shaped else plan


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


def _small_week_keeps_long_ride(roles, allocation, target, state, objective, ctx):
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
    too_long = [d for d, r in roles.items() if r == 'hard_mid' and _generated_minutes({d: allocation[d]}, ctx) > long_minutes]
    if not too_long:
        return roles, allocation
    # First try growing the long ride to the session's length within the
    # week's time, so both fit and the hard session stays.
    needed = min(longest, max(_generated_minutes({d: allocation[d]}, ctx) for d in too_long)) - long_minutes
    easy = sorted((d for d, r in roles.items() if r in ('endurance', 'cadence', 'after_long')),
                  key=lambda d: -allocation[d][1]['duration_min'])
    # Unplanned time in the week goes first, then time from the easy rides.
    # Signed: a week already over its time has to make that up too.
    slack = target - _generated_minutes(allocation, ctx)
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
            result = _small_week_keeps_long_ride(trial_roles, trial, target, state, objective, ctx)
            if all(result[0][x] == 'hard_mid' for x in too_long):
                return result
            break   # dropping didn't save the session: keep every day and ease it instead
    roles = {**roles, **{d: 'endurance' for d in too_long}}
    return roles, allocate(roles, target, state, objective, ctx, shaped=True)


def _shorten_long_to_fit(roles, allocation, budget, ctx):
    """The long ride shortened just enough to bring the week within budget,
    when that alone fits and it stays no shorter than the week's other rides
    (counted at their built length); otherwise the allocation unchanged."""
    total = _generated_minutes(allocation, ctx)
    long_day = next((d for d, r in roles.items() if r in ('long', 'long_hard')), None)
    if long_day is None or total <= budget:
        return allocation
    others = [_generated_minutes({d: allocation[d]}, ctx) for d, r in roles.items() if r != 'rest' and d != long_day]
    shorter = allocation[long_day][1]['duration_min'] - (total - budget)
    if shorter < max([MIN_SESSION_MINUTES] + others):
        return allocation
    kind, params = allocation[long_day]
    return {**allocation, long_day: (kind, {**params, 'duration_min': shorter})}


def _seconds(structure):
    from training.services.workout_structure import estimated_seconds
    return estimated_seconds(structure) or 0


def strength_days(roles, prefs, rest_pref, taken=()):
    """taken: weekdays with the rider's own strength workouts, which the
    spacing rule treats like picked days."""
    count = int(prefs.get('strength_per_week') or 0)
    if not count:
        return []
    taken = list(taken)
    long_day = next((d for d, r in roles.items() if r in ('long', 'long_hard')), None)
    rank = {'endurance': 0, 'cadence': 0, 'hard_mid': 1, 'recovery': 1, 'after_long': 2, 'rest': 3}
    candidates = [d for d, r in roles.items() if r in rank and d not in rest_pref
                  and (long_day is None or d not in (long_day, long_day - 1))]
    picked = []
    for d in sorted(candidates, key=lambda d: (rank[roles[d]], d)):
        if len(picked) < count and all(abs(d - p) >= 2 for p in picked + taken):
            picked.append(d)
    return sorted(picked)


# -------------------------------------------------------------- reasons

def _ride_text(r):
    bits = [fmt_hours(r['minutes'] / 60)]
    if r.get('relative_effort'):
        bits.append(f"relative effort {r['relative_effort']}")
    if r.get('avg_hr'):
        bits.append(f"avg HR {r['avg_hr']:.0f}")
    if r.get('elevation_m'):
        bits.append(f"{r['elevation_m']:.0f} m climbing")
    return f"{r['day']:%a %b %-d}: " + ', '.join(bits)


def why(role, session_type, params, state, prefs, plan_total, day):
    f, a = state.facts, state.assessments
    asked = bool(prefs.get('ride_days'))
    if role == 'rest':
        last = f['last_ride']
        text = 'Rest day you asked for.' if day.weekday() in (prefs.get('rest_days') or []) else 'Rest day.'
        if last and day == state.as_of and last['day'] == state.as_of - timedelta(days=1):
            text += f" It follows yesterday's {last['name']} ({_ride_text(last)}), rated {last['rating']} ({last['reason']})."
        return text
    if role == 'long_hard':
        examples = '; '.join(_ride_text(r) for r in f['hard_long_examples'])
        return (f"Your recent {DAY[f['hard_long_weekday']]} rides of 90 min+ were hard ({examples}). Keeping that one "
                f"hard day — usually your group ride — is realistic, but it is capped at {fmt_hours(params['duration_min'] / 60)} "
                f"(your longest ride in the last 14 days was {fmt_hours(f['longest14_minutes'] / 60)}) with an HR ceiling so it "
                "stays a training ride, not a race.")
    if role == 'long':
        return (f"Longest ride of the week at {fmt_hours(params['duration_min'] / 60)}, no longer than your longest ride in the "
                f"last 14 days ({fmt_hours(f['longest14_minutes'] / 60)}), kept aerobic.")
    if role == 'after_long':
        weekend = f['last_weekend']
        hard = [r for r in weekend if r['rating'] == 'hard']
        text = 'Aerobic only, the day after the hard ride, so the weekend adds volume without a second hard day.'
        if len(hard) >= 2:
            climbing = sum(r['elevation_m'] or 0 for r in weekend)
            text = (f"Last weekend was two hard days back to back ({'; '.join(_ride_text(r) for r in hard)}). " + text)
            if climbing > 800:
                text += f' Pick a flatter route: last weekend had {climbing:.0f} m of climbing.'
        return text
    if role == 'pre_long':
        return ('A short, very easy spin the day before the hard ride. It ' + ('keeps the Tuesday–Sunday riding you asked for '
                if asked else 'adds a riding day ') + 'at almost no cost; three short spin-ups wake the legs up without making it a workout.')
    if role == 'recovery':
        return ('Very easy riding between the endurance days' + (', so you ride every day you asked for' if asked else '')
                + f" while the week's total stays at {fmt_hours(plan_total / 60)}, close to last week's "
                f"{fmt_hours(f['last7_hours'])}.")
    if role == 'endurance':
        minutes = fmt_hours(params['duration_min'] / 60)
        if f['ride_days_4w'] and f['weekday_ride_days_4w'] / f['ride_days_4w'] < 0.5:
            return (f"Only {f['weekday_ride_days_4w']} of your {f['ride_days_4w']} riding days in the last 4 weeks fell on "
                    f"Monday–Friday; weekday riding is the biggest gap in the data. {minutes} of steady aerobic riding adds "
                    "frequency without adding a hard day.")
        return (f"{minutes} of steady aerobic riding keeps your weekday routine going ({f['weekday_ride_days_4w']} weekday "
                f"riding days in the last 4 weeks) without adding a hard day.")
    if role == 'cadence':
        c = f['cadence']
        text = (f"Strava reports average cadence of {c['low']}–{c['high']} rpm (median {c['median']}) on your rides in the last "
                "8 weeks")
        if f.get('cadence_notes'):
            text += f", and {f['cadence_notes']} of your ride titles or notes mention cadence work"
        return text + ('. Short high-cadence blocks at endurance effort train pedalling skill without adding fatigue, and it '
                       'is still an easy aerobic day.')
    if role == 'hard_mid':
        return f"{a['intensity'].label}: {a['intensity'].value} — {a['intensity'].detail} This is the week's structured session."
    return ''


def strength_why(index, count, f):
    if f['strength_8w'] == 0:
        history = 'Strava shows no strength sessions in the last 8 weeks, so this starts light.'
    elif f['strength_4w'] == 0:
        history = (f"Strava shows {f['strength_8w']} strength sessions in the last 8 weeks, the last on "
                   f"{f['last_strength']:%b %-d}, and none in the 4 weeks since. Restarting at 2–3 reps in reserve rebuilds the "
                   'habit without soreness spilling into your rides.')
    else:
        history = f"You've kept strength going ({f['strength_4w']} sessions in the last 4 weeks), so this keeps it in the week."
    place = (' It sits after an easy ride so easy days stay easy.' if index == 0 else
             ' Lighter on the legs because the hard ride is two days later.')
    return history + (place if count > 1 or index == 0 else '')


# ---------------------------------------------------------- load checks

def _status(change, watch, spike):
    if change is None:
        return 'ok'
    return 'spike' if change > spike else 'watch' if change > watch else 'ok'


def load_checks(plan_sessions, state):
    f = state.facts
    rides = [s for s in plan_sessions if s.session_type not in ('rest', 'strength')]
    total = sum(s.duration_minutes for s in rides) / 60
    vs_last7 = pct_change(total, f['last7_hours'])
    vs_avg8 = pct_change(total, f['avg8_hours'])
    checks = []
    status = 'spike' if (vs_last7 or 0) > 0.3 and (vs_avg8 or 0) > 0.3 else \
        'watch' if (vs_last7 or 0) > 0.15 or (vs_avg8 or 0) > 0.3 else 'ok'
    note = ''
    if status != 'ok' and f['low_weeks']:
        note = (f"The 8-week average includes {f['low_weeks']} week(s) with almost no riding, which makes any normal week look "
                'like a jump; the comparison with last week matters more.')
    checks.append(LoadCheck('Cycling time', fmt_hours(total), f"last week {fmt_hours(f['last7_hours'])}; 8-week avg "
                            f"{fmt_hours(f['avg8_hours'])}", _fmt_change(vs_last7, 'vs last week') + '; ' +
                            _fmt_change(vs_avg8, 'vs 8-week avg'), status, note))
    ride_days = len({s.day for s in rides})
    recovery_days = len({s.day for s in rides if s.session_type == 'recovery'})
    recent_days = max(f['last7_ride_days'], round(f['avg4_ride_days']))
    checks.append(LoadCheck('Riding days', str(ride_days), f"last week {f['last7_ride_days']}; 4-week avg {f['avg4_ride_days']:.1f}",
                            f'{ride_days - recent_days:+d} days', 'watch' if ride_days - recent_days >= 2 else 'ok',
                            f'{recovery_days} of them are 30-minute recovery spins.' if recovery_days else ''))
    long = max((s.duration_minutes for s in rides), default=0)
    change = pct_change(long, f['longest14_minutes'])
    checks.append(LoadCheck('Long ride', fmt_hours(long / 60), f"longest in last 14 days {fmt_hours(f['longest14_minutes'] / 60)}",
                            _fmt_change(change, ''), _status(change, 0.0, 0.2)))
    hard = len({s.day for s in rides if s.hard})
    recent_hard = max(f['last7_hard_days'], f['avg4_hard_days'])
    checks.append(LoadCheck('Hard days', str(hard), f"last week {f['last7_hard_days']}; 4-week avg {f['avg4_hard_days']:.1f}",
                            f'{hard - recent_hard:+.1f}', 'spike' if hard - recent_hard >= 2 else 'watch' if hard - recent_hard >= 1 else 'ok'))
    climbing_high = f['avg8_elevation'] and f['last7_elevation'] > 1.5 * f['avg8_elevation']
    checks.append(LoadCheck('Climbing', 'not prescribed', f"last week {f['last7_elevation']:.0f} m; 8-week avg {f['avg8_elevation']:.0f} m/week",
                            '—', 'watch' if climbing_high else 'ok',
                            'Last week had well above your usual climbing; choose flatter routes for the aerobic rides.' if climbing_high else ''))
    strength = [s for s in plan_sessions if s.session_type == 'strength']
    if strength:
        restart = f['strength_4w'] == 0
        checks.append(LoadCheck('Strength', f'{len(strength)} sessions', f"last 4 weeks {f['strength_4w']}; last 8 weeks {f['strength_8w']}",
                                f"{len(strength) - f['strength_4w']:+d} sessions", 'watch' if restart else 'ok',
                                'Restarting after a break: reduced sets and reps in reserve to limit soreness.' if restart else ''))
    checks.append(LoadCheck('Running', 'none', 'none in the last 8 weeks', '—', 'ok'))
    return checks


def _fmt_change(change, suffix):
    return 'n/a' if change is None else f'{change:+.0%} {suffix}'.strip()


# ---------------------------------------------------------- coach notes

def coach_notes(plan_sessions, state, objective, label, ctx):
    f = state.facts
    rides = [s for s in plan_sessions if s.session_type not in ('rest', 'strength')]
    total = sum(s.duration_minutes for s in rides)
    hard = [s for s in rides if s.hard]
    strength = [s for s in plan_sessions if s.session_type == 'strength']
    rest = [s for s in plan_sessions if s.session_type == 'rest']
    easy_hr = lib.hr_range('endurance', ctx.get('hr_zones'))
    long_hr = lib.hr_range('long', ctx.get('hr_zones'))
    hardest = [f'{DAY[s.day.weekday()]}: {s.title} ({fmt_hours(s.duration_minutes / 60)})' for s in hard]
    hardest += [f'{DAY[s.day.weekday()]}: {s.title}' for s in strength[:1]]
    watch = []
    if easy_hr:
        watch.append(f'Heart rate on the endurance rides: the target is {easy_hr[0]}–{easy_hr[1]} bpm at an easy, conversational effort.')
    if any(o.label == 'Heart rate vs power' for o in state.observations):
        watch.append('Whether heart rate for a given power settles over the week (see the heart rate vs power observation).')
    if state.ftp_status != 'current':
        watch.append('Power numbers: your Strava FTP may not reflect current fitness, so this week is guided by heart rate and RPE.')
    if strength:
        watch.append('Leg soreness after strength sessions — it should be gone before the weekend ride.')
    triggers = []
    if easy_hr:
        triggers.append(f'If heart rate stays above {easy_hr[1]} bpm at an easy effort on the endurance rides, cut the long ride to '
                        '90 min and keep it easy.')
    triggers.append("If you miss a weekday ride, let it go — don't add it to the weekend.")
    if hard and long_hr:
        triggers.append(f'If the group ride turns into a race (long stretches above {long_hr[1]} bpm), make the next day 30–45 min '
                        'of easy spinning or rest.')
    if strength:
        triggers.append('If strength soreness lasts into the day before the hard ride, skip the second strength session.')
    triggers.append('If every ride goes to plan with heart rate in range, next week can add about 10% or one short tempo session.')
    if state.ftp_status != 'current':
        triggers.append('Before structured threshold work, set a current FTP (a test, or a fresh all-out 20-minute effort).')
    return {
        'objective': (f"{label}: {len({s.day for s in rides})} riding days, {fmt_hours(total / 60)} of cycling "
                      f"({_fmt_change(pct_change(total / 60, f['last7_hours']), 'vs last week')}), {len({s.day for s in hard})} hard day"
                      f"{'s' if len({s.day for s in hard}) != 1 else ''}" + (f", plus {len(strength)} strength sessions." if strength else '.')),
        'hardest': hardest,
        'recovery': '; '.join(part for part in [
            f"{', '.join(DAY[s.day.weekday()] for s in rest)} off" if rest else '',
            'easy spins on ' + ', '.join(DAY[s.day.weekday()] for s in rides if s.session_type == 'recovery')
            if any(s.session_type == 'recovery' for s in rides) else '',
            'the day after the hard ride is aerobic only' if hard else '',
        ] if part) + '.',
        'watch': watch,
        'change_triggers': triggers,
    }


# ----------------------------------------------------------------- plan

def make_session(day, role, session_type, params, ctx, state, prefs, plan_total, strength_index=0, strength_count=0):
    structure, title, workout_type, summary, params = lib.build(session_type, params, ctx)
    if session_type == 'strength':
        detail = lib.strength_session(params)
        params = {**params, 'exercises': detail['exercises'], 'rpe': detail['rpe'], 'notes': detail['notes']}
        return PlannedSession(day, 'strength', title, workout_type, detail['minutes'], False, lib.PURPOSE['strength'],
                              strength_why(strength_index, strength_count, state.facts), {'summary': summary}, params, None)
    minutes = 0 if structure is None else round(_seconds(structure) / 60)
    if session_type == 'endurance' and role == 'long':
        title = 'Long endurance ride'
    reason = why(role, session_type, params, state, prefs, plan_total, day)
    return PlannedSession(day, session_type, title, workout_type, minutes, session_type in lib.HARD_TYPES,
                          lib.PURPOSE[session_type], reason, {**lib.guidance(session_type, ctx), 'summary': summary},
                          params, structure)


def _this_week(prefs):
    """The rider's standing riding days applied to this week: days they can't
    ride come off, and the chosen long-ride day is a riding day. With none of
    their riding days left, the week picks days itself (from the days left)."""
    rest = set(prefs.get('rest_days') or [])
    ride = [d for d in prefs.get('ride_days') or [] if d not in rest]
    long_day = prefs.get('long_day')
    if ride and long_day is not None and long_day not in ride and long_day not in rest:
        ride = sorted(ride + [long_day])
    return {**prefs, 'ride_days': ride}


def build_plan(state, prefs=None, fixed=None, fixed_hard=None, fixed_titles=None, own_rides=None, own_strength=()):
    """fixed: {weekday: ride minutes} the rider already scheduled themselves.
    Those days get no generated ride, and their minutes count toward the
    week's target so the week isn't planned twice. fixed_hard: the weekdays
    among them that are hard; they use up the week's hard sessions and keep a
    generated hard session off the days either side."""
    prefs = _this_week(prefs or {})
    fixed = fixed or {}
    hard_count = len(fixed_hard or ())   # one entry per hard session, so two on a day count twice
    fixed_hard = set(fixed_hard or ())
    ctx = targets_context(state)
    objective, reason = choose_objective(state, prefs.get('focus'))
    label = OBJECTIVES[objective][0]
    target = target_minutes(state, objective)
    cap, hours_bind = None, False
    if prefs.get('hours'):
        # Hours available this week cap the target (they never raise it past
        # what recent riding supports). The rider's own rides count toward it.
        # Exact minutes, so the rider's own rides come off the real limit.
        cap = max(60, hours_to_minutes(prefs['hours']))
        hours_bind = cap <= target   # the rider's limit sets the week (an equal one too)
        target = min(target, cap)
    # Only ride placement sees the rider's own ride days as taken; the rider's
    # real preferences still drive strength and everything else.
    ride_prefs, no_rides = prefs, False
    if fixed:
        chosen = prefs.get('ride_days') or []
        open_days = [d for d in chosen if d not in fixed]
        remaining = target - sum(fixed.values())
        # Chosen days still open, but only as many as the remaining time can fill
        # at a session's minimum, furthest from the rider's own rides first.
        fits = max(1, remaining // MIN_SESSION_MINUTES)
        if len(open_days) > fits:
            gap = lambda d: min(abs(d - f) for f in fixed)
            # The chosen long-ride day is kept first (not a Monday that has to be
            # a recovery spin after a hard Sunday).
            # A Monday that must be a recovery spin goes behind every other day.
            tired = _tired_monday(state)
            keep = prefs.get('long_day')
            keep = None if keep == 0 and tired else keep
            open_days = sorted(sorted(open_days, key=lambda d: (d != keep, d == 0 and tired, -gap(d), d))[:fits])
        ride_prefs = {**prefs, 'rest_days': sorted(set(prefs.get('rest_days') or []) | set(fixed)),
                      'ride_days': open_days}
        # No further rides when the rider's own rides cover the target (or leave
        # less than a session's worth), or fill every riding day they chose.
        # When the rider's hours limit set the week, any ride that fits is worth planning.
        minimum = MIN_SESSION_MINUTES if hours_bind else MIN_GENERATED_MINUTES
        no_rides = remaining < minimum or bool(chosen and not open_days)
        target = 0 if no_rides else remaining
    roles = {d: 'rest' for d in range(7)} if no_rides else layout(state, objective, ride_prefs, target)
    roles = _ease_around(roles, fixed_hard, OBJECTIVES[objective][1], hard_count)
    # The rider shaped the week: a limit that actually cut it, or a chosen long-ride day.
    shaped = hours_bind or prefs.get('long_day') is not None
    allocation = allocate(roles, target, state, objective, ctx, shaped)
    if shaped:
        # Only for a week the rider shaped; automatic weeks keep their sessions.
        roles, allocation = _small_week_keeps_long_ride(roles, allocation, target, state, objective, ctx)
    planned_total = _generated_minutes(allocation, ctx)
    # Generated minutes allowed: with the rider's own rides, what they left of
    # the target plus a little tolerance; never past the hours the rider gave
    # (less their own rides). Without either, nothing is trimmed.
    budget = target + BUDGET_TOLERANCE if fixed else float('inf')
    if cap is not None:
        budget = min(budget, max(0, cap - sum(fixed.values())))
    if planned_total > budget:
        # Hard sessions have a fixed length and every ride has a minimum, so what
        # was generated can still run past what the rider's own rides left or
        # the hours they have. Drop the easiest generated rides (then hard ones)
        # until it fits.
        # With an hours limit, shortening the long ride is tried before dropping
        # a day, and again after each drop and on each retry.
        fit = (lambda r, a: _shorten_long_to_fit(r, a, budget, ctx)) if cap is not None else (lambda r, a: a)
        allocation = fit(roles, allocation)
        planned_total = _generated_minutes(allocation, ctx)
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
            allocation = fit(roles, allocate(roles, target, state, objective, ctx, shaped))
            planned_total = _generated_minutes(allocation, ctx)
        # Once a big session is gone, an easier ride dropped before it may fit
        # again: try them back, most recently dropped first.
        for day, role in reversed(dropped[:-1]):
            trial = {**roles, day: role}
            trial_allocation = fit(trial, allocate(trial, target, state, objective, ctx, shaped))
            if _generated_minutes(trial_allocation, ctx) <= budget:
                roles, allocation = trial, trial_allocation
                planned_total = _generated_minutes(allocation, ctx)
    days = {d: state.as_of + timedelta(days=d) for d in range(7)}
    # A day the rider already rides themselves gets no generated session at all
    # (not even a rest day next to their own workout).
    plan_sessions = [make_session(days[d], roles[d], *allocation[d], ctx, state, prefs, planned_total)
                     for d in range(7) if d not in fixed]
    picked = strength_days(roles, prefs, set(prefs.get('rest_days') or []), taken=own_strength)
    level = 'intro' if state.facts['strength_8w'] == 0 else 'restart' if state.facts['strength_4w'] == 0 else 'regular'
    for index, d in enumerate(picked):
        plan_sessions.append(make_session(days[d], 'strength', 'strength', {'variant': 'AB'[index % 2], 'level': level},
                                          ctx, state, prefs, planned_total, index, len(picked)))
    plan_sessions.sort(key=lambda s: (s.day, s.session_type == 'strength'))
    # The rider's own rides are part of the week the notes and checks describe,
    # though only the generated sessions are saved.
    # One per ride (two on a day stay two), with each ride's own title and hardness.
    rides = own_rides if own_rides is not None else [
        {'day': d, 'minutes': m, 'hard': d in fixed_hard, 'title': (fixed_titles or {}).get(d, 'Your workout')}
        for d, m in sorted(fixed.items())]
    own = [PlannedSession(days[r['day']], 'threshold' if r['hard'] else 'endurance', r['title'],
                          'Threshold' if r['hard'] else 'Endurance', r['minutes'], r['hard'], '', '', {}, {}, None)
           for r in rides]
    whole_week = sorted(plan_sessions + own, key=lambda s: (s.day, s.session_type == 'strength'))
    plan_season_applied = getattr(state, 'season_block', None) is not None
    return TrainingWeekPlan(
        season_applied=plan_season_applied, own_sessions=own, hours_limit=prefs.get('hours'),
        week_start=state.as_of, objective=objective, objective_label=label, objective_reason=reason,
        target_minutes=target, sessions=plan_sessions, load_checks=load_checks(whole_week, state),
        coach_notes=coach_notes(whole_week, state, objective, label, ctx), state=state,
    )


def apply_review(plan, review):
    """A coach's second pass: replace or retune sessions by date and override
    notes. The coach's choices stand as given, including over the generated
    ride budget (the recomputed load checks show the effect). Load checks and
    notes are recomputed from the reviewed sessions plus the rider's own rides."""
    ctx = targets_context(plan.state)
    for day_text, change in (review.get('sessions') or {}).items():
        day = _parse_day(day_text)
        kind = change.get('kind', 'ride')
        matches = [s for s in plan.sessions if s.day == day and (s.session_type == 'strength') == (kind == 'strength')]
        if change.get('remove'):
            plan.sessions = [s for s in plan.sessions if s not in matches]
            continue
        session_type = change.get('session_type') or (matches[0].session_type if matches else 'endurance')
        params = {**(matches[0].params if matches and matches[0].session_type == session_type else {}), **(change.get('params') or {})}
        new = make_session(day, 'review', session_type, params, ctx, plan.state, {}, plan.target_minutes)
        if matches and matches[0].session_type == session_type:
            new.why = matches[0].why
        for field in ('title', 'purpose', 'why'):
            if change.get(field):
                setattr(new, field, change[field])
        plan.sessions = [s for s in plan.sessions if s not in matches] + [new]
    plan.sessions.sort(key=lambda s: (s.day, s.session_type == 'strength'))
    if review.get('objective_reason'):
        plan.objective_reason = review['objective_reason']
    whole_week = sorted(plan.sessions + plan.own_sessions, key=lambda s: (s.day, s.session_type == 'strength'))
    plan.load_checks = load_checks(whole_week, plan.state)
    # Product decision (project owner, 2026-12-11): a coach's review may go past
    # the hours the rider entered; it is not capped or refused. The week shows a
    # "Your hours" load check instead, so rider and coach both see the overrun.
    # Including generated rides already done, which a rebuild keeps.
    # Rides on a day already done aren't saved (that day stays as it is), so they don't count.
    riding = plan.done_minutes + sum(s.duration_minutes for s in whole_week
                                     if s.session_type not in ('strength', 'rest') and s.day not in plan.done_days)
    if plan.hours_limit and riding > max(60, hours_to_minutes(plan.hours_limit)):
        plan.load_checks.append(LoadCheck(
            'Your hours', fmt_hours(riding / 60), f'you have {fmt_hours(plan.hours_limit)}',
            f'+{fmt_hours(riding / 60 - plan.hours_limit)}', 'watch',
            'The coach planned more riding than the hours you said you have this week.'))
    plan.coach_notes = {**coach_notes(whole_week, plan.state, plan.objective, plan.objective_label, ctx),
                        **(review.get('coach_notes') or {})}
    return plan


def _parse_day(text):
    from datetime import date
    return text if isinstance(text, date) else date.fromisoformat(text)
