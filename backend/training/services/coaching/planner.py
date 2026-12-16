"""Weekly plan generator: objective -> day layout -> sessions -> load checks
-> coach's notes. Rules, not a model: every choice traces to a fact in
AthleteState.facts, and every session carries the reason it exists."""
import re
from dataclasses import replace
from datetime import timedelta

from . import sessions as lib
from .budget import (
    BUDGET_TOLERANCE, EASIER_ROLE, MID_HARD, MIN_SESSION_MINUTES, allocate, cap_days, day_cap, day_kind, fit_budget,
    generated_minutes, hours_to_minutes,
    small_week_keeps_long_ride, structure_seconds,
)
from .state import fmt_hours, pct_change
from . import season
from .types import LoadCheck, PlannedSession, TrainingWeekPlan
from training.services import analysis_rules as rules
from training.services.power_profile import DURATIONS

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
NO_DATA_MINUTES = 180


# Below this, what's left of the weekly target after the rider's own rides
# isn't worth a generated ride.
MIN_GENERATED_MINUTES = 60

# The first days of a heat or altitude camp carry no hard session while the rider adjusts.
CAMP_EASY_DAYS = 2
CAMP_NOTE = {
    'heat': 'Heat camp: heart rate runs higher in the heat for the same effort, so ride by feel (RPE) and drink regularly.',
    'altitude': 'Altitude camp: power and heart rate both read differently at altitude, so ride by feel (RPE) '
                'and expect less power for the same effort.',
}


def _ease_camp_start(roles, camp_days):
    """No generated hard session on a camp's first CAMP_EASY_DAYS days."""
    return {d: EASIER_ROLE.get(role, role) if camp_days.get(d, {}).get('day', CAMP_EASY_DAYS) < CAMP_EASY_DAYS else role
            for d, role in roles.items()}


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


def targets_context(state):
    return {'mode': state.target_mode, 'hr_zones': state.zones.hr_zones, 'ftp': state.zones.ftp,
            'ftp_status': state.ftp_status, 'ftp_source': state.zones.ftp_source}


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
    spell = f.get('illness')
    if spell and spell['current']:
        # Sick or injured comes before everything, race weeks included.
        return 'recovery', (f"You marked yourself {spell['status']} on {spell['last'].isoformat()}, so the plan is paused: "
                            "no hard sessions while it’s open. Check in as well when you’re ready to plan your return.")
    if spell:
        # A graded return: about last week's (reduced) volume before intensity comes back.
        return 'rebuild_consistency', "Your well check-in started a graded return. This week uses easy rides at about last week's volume."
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
    # No recent riding: easy aerobic riding, unless a race taper above already set the week.
    if not f['avg8_hours']:
        return 'aerobic_base', 'There are no rides in the last 8 weeks, so the week starts with easy aerobic riding.'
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


# ------------------------------------------------------------ limiter

# Which session trains each limiter, and which weeks lean toward it: values in analysis_rules.
LIMITER_SESSION = rules.LIMITER_SESSION
LIMITER_OBJECTIVES = rules.LIMITER_OBJECTIVES


def limiter_rule():
    """The limiter-session rule as the screens show it: the session for each profile duration, the weeks that
    lean, and whether the owner has confirmed it."""
    labels = {seconds: label for seconds, label, _ in DURATIONS}
    return {
        'sessions': [{'seconds': seconds, 'duration': labels[seconds], 'session': lib.INTERVALS[kind][4]}
                     for seconds, kind in LIMITER_SESSION.items()],
        'weeks': [OBJECTIVES[objective][0] for objective in LIMITER_OBJECTIVES],
        'confirmed': rules.confirmed('limiter_sessions'),
    }


def _limiter_how(limiter=None, objective=None):
    """How the session was chosen, with the rider's numbers; without them (a session saved before this note
    existed), the rule alone."""
    rule = limiter_rule()
    pairs = '; '.join(f"{item['duration']}, {item['session']}" for item in rule['sessions'])
    weeks = ', '.join(rule['weeks'][:-1]) + f" and {rule['weeks'][-1]}"
    weakest = f"; your weakest is {limiter['duration']} at {limiter['relative']}" if limiter else ''
    this_week = f"This is a {OBJECTIVES[objective][0]} week; only" if objective else 'Only'
    return (f"Your power profile sets each of your bests from the last {rules.PROFILE_WINDOW_DAYS} days against "
            f"your own average of 100. A duration at {100 - rules.PROFILE_MARGIN_PCT} or below is a limiter"
            f"{weakest}. Each limiter has its own session: {pairs}. {this_week} {weeks} weeks lean toward the "
            'limiter, and the number of hard sessions, the hours and the day settings stay the same.')


def limiter_how(plan):
    """The saved session's note, or the rule alone for a limiter session saved before notes were kept."""
    return plan.get('limiter_how') or _limiter_how()


def limiter_lean(limiter, objective):
    """{'type', 'reason', 'how'}: the week's midweek hard session aimed at the rider's limiter
    ({'seconds', 'duration', 'tests', 'relative'} from power_profile.plan_limiter), or
    None when there's no limiter or the week keeps its own session. Only the session's
    type changes: how many hard sessions, the hours and the day settings stay as they are."""
    if not limiter or objective not in LIMITER_OBJECTIVES or limiter['seconds'] not in LIMITER_SESSION:
        return None
    session_type = LIMITER_SESSION[limiter['seconds']]
    usual = MID_HARD.get(objective, 'tempo')
    chosen = lib.INTERVALS[session_type][4]
    swap = (f'so this week’s hard session is {chosen.lower()} work instead of {lib.INTERVALS[usual][4].lower()}'
            if session_type != usual else f'and this week’s {chosen.lower()} session trains it')
    return {'type': session_type, 'how': _limiter_how(limiter, objective), 'reason': (
        f"Aimed at your limiter: your {limiter['duration']} power ({limiter['tests']}) is {limiter['relative']} against "
        f"your own average of 100 in your power profile for the last {rules.PROFILE_WINDOW_DAYS} days, {swap}. You can turn this off in your "
        'power profile.')}


def starting_point(state, prefs):
    """The rider's own answers ({'longest_minutes', 'rides_per_week',
    'ride_minutes'}) when there's no riding in the last 8 weeks to plan from."""
    start = (prefs or {}).get('starting_point')
    return start if start and not state.facts['avg8_hours'] else None


def target_minutes(state, objective, start=None):
    """Weekly cycling minutes, progressing from current volume and capped so
    the week can't spike past recent weeks. Without recent riding, the week
    the rider says they ride (start), else NO_DATA_MINUTES."""
    f = state.facts
    last7, avg4, avg8 = f['last7_hours'], f['avg4_hours'], f['avg8_hours']
    if f.get('illness') and not f['illness']['current']:
        return max(60, int(last7 * 60) // 15 * 15)
    if not avg8:
        if start:
            return max(MIN_SESSION_MINUTES, start['rides_per_week'] * start['ride_minutes'] // 15 * 15)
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
    """The rider's chosen long-ride day, else the day they usually ride long, unless the hours they
    have that weekday are fewer than on another day they can ride: then the day with the most."""
    chosen = prefs.get('long_day')
    if chosen is not None:
        return chosen
    usual = state.facts['long_weekday']
    if all(day_cap(prefs, d) is None for d in range(7)):
        return usual
    rest = set(prefs.get('rest_days') or [])
    # Only days the long ride can go on: the rider's chosen riding days when they gave some. The day
    # with the most hours wins; the usual day breaks a tie (when it is one of them), then the latest.
    eligible = [d for d in (prefs.get('ride_days') or range(7)) if d not in rest]
    room = lambda d: day_cap(prefs, d) or float('inf')
    return max(eligible, key=lambda d: (room(d), d == usual, d), default=usual)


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
        # The rider's hard days come right after the long ride, so they are riding days.
        order = [long_pref] + [d for d in range(7) if day_kind(prefs, d) == 'hard'] + order[1:]
        recent = max(f['last7_ride_days'], round(f['avg4_ride_days']))
        count = 3 if objective == 'recovery' else max(3, min(5, recent + 2))
        if target:
            count = max(2, min(count, target // 40))
        start = starting_point(state, prefs)
        if start:
            # As many days as the rider plans, but no more than the week's time
            # fills at a session's minimum (an hours limit can make it small).
            count = start['rides_per_week']
            if target:
                count = max(1, min(count, target // MIN_SESSION_MINUTES))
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
    max_hard = 0 if f.get('illness') else OBJECTIVES[objective][1]
    hard_long = max_hard >= 1 and f['hard_long_weekday'] == long_day and day_kind(prefs, long_day) != 'easy'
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
    # The rider's hard days are tried first; their easy days never get a hard session, nor a day with
    # fewer hours than the session takes (it would only be cut back to an easy ride).
    hard_minutes = generated_minutes({0: (MID_HARD.get(objective, 'tempo'), {})}, targets_context(state))
    room = lambda d: (day_cap(prefs, d) or hard_minutes) >= hard_minutes
    for d in sorted((d for d in chosen if day_kind(prefs, d) != 'easy' and room(d)),
                    key=lambda d: (day_kind(prefs, d) != 'hard', d)):
        hard_days = [x for x, r in roles.items() if r in ('hard_mid', 'long_hard')]
        if hard_left > 0 and abs(d - long_day) >= 2 and all(abs(d - x) >= 2 for x in hard_days):
            roles[d] = 'hard_mid'
            hard_left -= 1
    cadence = f.get('cadence')
    easy_mids = [d for d in chosen if roles[d] == 'endurance']
    if cadence and cadence['median'] < 75 and easy_mids:
        roles[easy_mids[-1]] = 'cadence'
    return roles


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
    if session_type == 'ftp_test':
        return f"The FTP test you asked for, in place of this week's hard session. {lib.TEST_HOW}"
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
                f"({_longest_text(f)} was {fmt_hours(f['longest14_minutes'] / 60)}) with an HR ceiling so it "
                "stays a training ride, not a race.")
    if role == 'long':
        return (f"Longest ride of the week at {fmt_hours(params['duration_min'] / 60)}, no longer than "
                f"{_longest_text(f)} ({fmt_hours(f['longest14_minutes'] / 60)}), kept aerobic.")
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


def _longest_text(f):
    return 'the longest ride you said you could do now' if f.get('longest_told') else 'your longest ride in the last 14 days'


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
    checks.append(LoadCheck('Long ride', fmt_hours(long / 60), f"{_longest_text(f)} {fmt_hours(f['longest14_minutes'] / 60)}",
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

def _test_watch(rides, test_note=None):
    """The FTP-test lines of the notes: how to use a planned test's result,
    or why an asked-for test was left out."""
    test = next((s for s in rides if s.session_type == 'ftp_test'), None)
    lines = [f'{DAY[test.day.weekday()]}: FTP test. Afterwards, enter {lib.FTP_TEST_FACTOR:.0%} of its 20-minute '
             'average power as your FTP on This Week.'] if test else []
    return lines + ([test_note] if test_note else [])


def coach_notes(plan_sessions, state, objective, label, ctx, test_note=None):
    f = state.facts
    rides = [s for s in plan_sessions if s.session_type not in ('rest', 'strength')]
    total = sum(s.duration_minutes for s in rides)
    hard = [s for s in rides if s.hard]
    strength = [s for s in plan_sessions if s.session_type == 'strength']
    rest = [s for s in plan_sessions if s.session_type == 'rest']
    # Camp rides are ridden by feel, so heart-rate limits only speak to the rides outside camp.
    camp_days = set(f.get('camp_days') or {})
    off_camp = [s for s in rides if (s.day - state.as_of).days not in camp_days]
    easy_hr = lib.hr_range('endurance', ctx.get('hr_zones')) if off_camp else None
    long_ride = max(rides, key=lambda s: s.duration_minutes, default=None)
    long_on_camp = long_ride is not None and (long_ride.day - state.as_of).days in camp_days
    long_hr = lib.hr_range('long', ctx.get('hr_zones')) if any(s.hard for s in off_camp) else None
    hardest = [f'{DAY[s.day.weekday()]}: {s.title} ({fmt_hours(s.duration_minutes / 60)})' for s in hard]
    hardest += [f'{DAY[s.day.weekday()]}: {s.title}' for s in strength[:1]]
    watch = []
    if easy_hr:
        watch.append(f'Heart rate on the endurance rides{" outside the camp" if camp_days else ""}: the target is '
                     f'{easy_hr[0]}–{easy_hr[1]} bpm at an easy, conversational effort.')
    if off_camp and any(o.label == 'Heart rate vs power' for o in state.observations):
        rides_meant = ' on the rides outside the camp' if camp_days else ''
        watch.append(f'Whether heart rate for a given power settles over the week{rides_meant} '
                     '(see the heart rate vs power observation).')
    if state.ftp_status != 'current':
        if off_camp:
            guided = 'rides outside the camp are' if camp_days else 'this week is'
            watch.append(f'Power numbers: your Strava FTP may not reflect current fitness, so {guided} guided by heart rate and RPE.')
    if strength:
        watch.append('Leg soreness after strength sessions — it should be gone before the weekend ride.')
    test = next((s for s in rides if s.session_type == 'ftp_test'), None)
    watch += _test_watch(rides, test_note)
    for kind in sorted({camp['kind'] for camp in (f.get('camp_days') or {}).values()}):
        watch.append(CAMP_NOTE[kind] + ' Ease off if an easy ride feels hard.')
    triggers = []
    if easy_hr and not long_on_camp:
        triggers.append(f'If heart rate stays above {easy_hr[1]} bpm at an easy effort on the endurance rides'
                        f'{" outside the camp" if camp_days else ""}, cut the long ride to 90 min and keep it easy.')
    triggers.append("If you miss a weekday ride, let it go — don't add it to the weekend.")
    if hard and long_hr and not long_on_camp:
        triggers.append(f'If the group ride turns into a race (long stretches above {long_hr[1]} bpm), make the next day 30–45 min '
                        'of easy spinning or rest.')
    if strength:
        triggers.append('If strength soreness lasts into the day before the hard ride, skip the second strength session.')
    in_range = ('with heart rate in range' if not camp_days else
                'at the planned effort' if not off_camp else
                'with heart rate in range outside the camp and camp rides at the planned effort')
    triggers.append(f'If every ride goes to plan {in_range}, next week can add about 10% or one short tempo session.')
    if state.ftp_status != 'current' and not test:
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

def camp_why(camp, hard):
    """The sentence a session's reason gains on a camp's first days ('' after them)."""
    if not camp or camp['day'] >= CAMP_EASY_DAYS:
        return ''
    lead = f" Day {camp['day'] + 1} of your {camp['kind']} camp:"
    if hard:   # a coach's or the rider's choice: say so rather than claim there are none
        return lead + ' this hard session comes before you have adjusted, so ride it by feel and ease off if it feels too hard.'
    return lead + ' no hard sessions while you adjust.'


CAMP_WHY = re.compile(r' Day \d+ of your (heat|altitude) camp: [^.]*\.')


def camp_guidance(guidance, note):
    """Guidance for a ride in heat or at altitude: by feel only, with the camp note
    (heart rate and power targets would mislead there)."""
    rest = {key: value for key, value in guidance.items() if key not in ('hr', 'power')}
    return {**rest, 'primary': 'RPE (no device target)', 'camp': note}


def make_session(day, role, session_type, params, ctx, state, prefs, plan_total, strength_index=0, strength_count=0):
    camp = (state.facts.get('camp_days') or {}).get((day - state.as_of).days)
    if camp and session_type not in ('rest', 'strength'):
        ctx = {**ctx, 'mode': 'rpe'}   # RPE step targets, so an exported camp ride sets no device target
    structure, title, workout_type, summary, params = lib.build(session_type, params, ctx)
    if session_type == 'strength':
        detail = lib.strength_session(params)
        params = {**params, 'exercises': detail['exercises'], 'rpe': detail['rpe'], 'notes': detail['notes']}
        return PlannedSession(day, 'strength', title, workout_type, detail['minutes'], False, lib.PURPOSE['strength'],
                              strength_why(strength_index, strength_count, state.facts), {'summary': summary}, params, None)
    minutes = 0 if structure is None else round(structure_seconds(structure) / 60)
    if session_type == 'endurance' and role == 'long':
        title = 'Long endurance ride'
    reason = why(role, session_type, params, state, prefs, plan_total, day)
    lean = state.facts.get('key_session')
    aimed = lean and role == 'hard_mid' and session_type == lean['type']
    limiter, limiter_how = (lean['reason'], lean['how']) if aimed else ('', '')
    guidance = {**lib.guidance(session_type, ctx), 'summary': summary}
    if camp and session_type != 'rest':
        # Device numbers mislead in heat and at altitude: the session is ridden by feel.
        guidance = camp_guidance(guidance, CAMP_NOTE[camp['kind']])
        reason += camp_why(camp, session_type in lib.HARD_TYPES)
    return PlannedSession(day, session_type, title, workout_type, minutes, session_type in lib.HARD_TYPES,
                          lib.PURPOSE[session_type], reason, guidance, params, structure, limiter, limiter_how)


# Weeks too light or too close to a race for an all-out test.
NO_TEST_OBJECTIVES = ('recovery', 'race_preparation')


def _place_ftp_test(roles, allocation, objective, label, fixed_hard=(), hard_count=0, fits=lambda d: True):
    """(roles, allocation, note): the asked-for FTP test on the week's hard
    day, else the easy ride furthest from the long ride and not beside another
    hard day (the rider's own or a hard long ride). note says why the week has
    none (a recovery or race week, or no ride day to use)."""
    if objective in NO_TEST_OBJECTIVES:
        return roles, allocation, f'No FTP test this week: it is a {label.lower()} week. Ask for one in a normal training week.'
    # fits: a day the rider can do the test on (not an easy day, and long enough for it).
    hard = [d for d, r in roles.items() if r == 'hard_mid' and fits(d)]
    if not hard and 'hard_mid' in roles.values():
        # The week's hard session stays as it is; a test on another day would be a second hard day.
        return roles, allocation, 'No FTP test this week: your hard day doesn’t have the hours for it.'
    # An easy ride becomes the test only while the week's hard sessions aren't
    # used up by the rider's own hard workouts and a hard long ride.
    hard_long = sum(1 for r in roles.values() if r == 'long_hard')
    if not hard and OBJECTIVES[objective][1] - hard_count - hard_long <= 0:
        return roles, allocation, 'No FTP test this week: your own hard workouts already fill its hard days.'
    long_day = next((d for d, r in roles.items() if r in ('long', 'long_hard')), None)
    beside_hard = set(fixed_hard) | {d for d, r in roles.items() if r == 'long_hard'}
    easy = sorted((d for d, r in roles.items() if r in ('endurance', 'cadence') and fits(d)
                   and all(abs(d - x) > 1 for x in beside_hard)),
                  key=lambda d: (-abs(d - long_day) if long_day is not None else 0, d))
    day = (hard or easy or [None])[0]
    if day is None:
        return roles, allocation, 'No FTP test this week: there is no riding day besides the long ride to put it on.'
    return {**roles, day: 'hard_mid'}, {**allocation, day: ('ftp_test', {})}, None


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
    """The week (see _build_plan for the arguments). With a limiter in state.facts, the
    week leaning toward it is used only when it differs from the usual week in the
    limiter session alone: every other session, and which days are hard, stay the same.
    A leaned session that doesn't fit a day's hours or the week's time (so a ride is cut,
    dropped or made easy, or the week runs past its target) leaves the usual week."""
    week = dict(fixed=fixed, fixed_hard=fixed_hard, fixed_titles=fixed_titles, own_rides=own_rides,
                own_strength=own_strength)
    usual = _build_plan(state, prefs, lean_limiter=False, **week)
    if not state.facts.get('limiter'):
        return usual
    leaned = _build_plan(state, prefs, lean_limiter=True, **week)
    # A longer limiter session must still fit the week's time: no more riding than the
    # usual week or the week's target, whichever is more.
    fits = _riding(leaned) <= max(_riding(usual), leaned.target_minutes)
    return leaned if fits and _outside_limiter(leaned) == _outside_limiter(usual, leaned) else usual


def _riding(plan):
    return sum(s.duration_minutes for s in plan.sessions if s.session_type not in ('rest', 'strength'))


def _outside_limiter(plan, leaned=None):
    """The week's hard days and every session but the one aimed at the limiter (in `leaned`,
    or this plan), as (day, type, minutes)."""
    key = {s.day for s in (leaned or plan).sessions if s.limiter}
    others = sorted((s.day, s.session_type, s.duration_minutes) for s in plan.sessions
                    if s.day not in key or s.session_type == 'strength')
    return others, {s.day for s in plan.sessions if s.hard}


def _build_plan(state, prefs=None, fixed=None, fixed_hard=None, fixed_titles=None, own_rides=None, own_strength=(),
                lean_limiter=False):
    """fixed: {weekday: ride minutes} the rider already scheduled themselves.
    Those days get no generated ride, and their minutes count toward the
    week's target so the week isn't planned twice. fixed_hard: the weekdays
    among them that are hard; they use up the week's hard sessions and keep a
    generated hard session off the days either side."""
    prefs = _this_week(prefs or {})
    fixed = dict(fixed or {})
    fixed_hard = list(fixed_hard or ())
    fixed_titles = dict(fixed_titles or {})
    # A ranked race day is that day's hard effort: no generated session on it,
    # and no generated hard session the day before or after.
    race_days = state.facts.get('race_days', {})
    race_weekdays = {weekday for weekday in race_days if 0 <= weekday <= 6}
    # A race day the rider already filled with their own workout keeps it as it is (that
    # workout counts as itself); otherwise the race is added as the day's hard session.
    race_only = {weekday for weekday in race_weekdays if weekday not in fixed}
    for weekday in sorted(race_only):
        fixed[weekday] = 0
        fixed_hard.append(weekday)
        fixed_titles.setdefault(weekday, race_days[weekday])
    hard_count = len(fixed_hard)   # one entry per hard session, so two on a day count twice
    # Every race day, and a race the day before or after the week (-1, 7), keeps hard sessions off the days beside it.
    fixed_hard = set(fixed_hard) | set(race_days)
    start = starting_point(state, prefs)
    if start:
        # The rider's answers stand in for the rides there aren't: the long ride
        # is capped at the longest one they said they could do now.
        state = replace(state, facts={**state.facts, 'longest14_minutes': start['longest_minutes'], 'longest_told': True})
    ctx = targets_context(state)
    objective, reason = choose_objective(state, prefs.get('focus'))
    label = OBJECTIVES[objective][0]
    lean = limiter_lean(state.facts.get('limiter'), objective) if lean_limiter else None
    if lean:
        # Read by the hard-session choice (budget.hard_session_type) and the session's reason.
        # replace() drops the season block choose_objective recorded, so it is carried over.
        block = getattr(state, 'season_block', None)
        state = replace(state, facts={**state.facts, 'key_session': lean})
        state.season_block = block
    target = target_minutes(state, objective, start)
    if prefs.get('coach_target') and objective != 'recovery' and not state.facts.get('illness'):
        # The coach set this week's time in the season plan; the rider's hours still cap it below.
        # A recovery week, an illness pause and the return from one keep their own (lower) target.
        target = max(60, int(prefs['coach_target']) // 15 * 15)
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
    roles = _ease_camp_start(roles, state.facts.get('camp_days') or {})
    # The rider shaped the week: a limit that actually cut it, or a chosen long-ride day.
    shaped = hours_bind or prefs.get('long_day') is not None
    allocation = allocate(roles, target, state, objective, ctx)
    if shaped:
        # Only for a week the rider shaped; automatic weeks keep their sessions.
        roles, allocation = small_week_keeps_long_ride(roles, allocation, target, state, objective, ctx)
    test_note = None
    if prefs.get('ftp_test'):
        test_minutes = generated_minutes({0: ('ftp_test', {})}, ctx)
        fits = lambda d: day_kind(prefs, d) != 'easy' and (day_cap(prefs, d) or test_minutes) >= test_minutes
        roles, allocation, test_note = _place_ftp_test(roles, allocation, objective, label, fixed_hard, hard_count, fits)
    # Generated minutes allowed: with the rider's own rides, what they left of
    # the target plus a little tolerance; never past the hours the rider gave
    # (less their own rides). Without either, nothing is trimmed.
    budget = target + BUDGET_TOLERANCE if fixed else float('inf')
    spell = state.facts.get('illness')
    returning = bool(spell and not spell['current'])
    if returning:
        budget = target
    if cap is not None:
        budget = min(budget, max(0, cap - sum(fixed.values())))
    # No session longer than the hours the rider has on its day, applied while the week is fitted to its
    # budget so the budget sees each ride as it will be.
    roles, allocation, planned_total = fit_budget(roles, allocation, budget, cap is not None or returning, target, state,
                                                  objective, ctx, day_caps=lambda r, a: cap_days(r, a, prefs, ctx))
    days = {d: state.as_of + timedelta(days=d) for d in range(7)}
    # A day the rider already rides themselves gets no generated session at all
    # (not even a rest day next to their own workout).
    plan_sessions = [make_session(days[d], roles[d], *allocation[d], ctx, state, prefs, planned_total)
                     for d in range(7) if d not in fixed]
    # No strength on a date the rider has fewer hours on (availability.for_week): its ride already takes them.
    picked = [] if spell else strength_days(
        roles, prefs, set(prefs.get('rest_days') or []) | set(prefs.get('short_days') or []) | race_weekdays, taken=own_strength)
    level = 'intro' if state.facts['strength_8w'] == 0 else 'restart' if state.facts['strength_4w'] == 0 else 'regular'
    for index, d in enumerate(picked):
        plan_sessions.append(make_session(days[d], 'strength', 'strength', {'variant': 'AB'[index % 2], 'level': level},
                                          ctx, state, prefs, planned_total, index, len(picked)))
    plan_sessions.sort(key=lambda s: (s.day, s.session_type == 'strength'))
    # The rider's own rides are part of the week the notes and checks describe,
    # though only the generated sessions are saved.
    # One per ride (two on a day stay two), with each ride's own title and hardness.
    # Race days count as hard efforts in the week's checks and notes, whoever lists the rider's own rides.
    races = [{'day': d, 'minutes': 0, 'hard': True, 'title': race_days[d]} for d in sorted(race_only)]
    rides = own_rides + races if own_rides is not None else [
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
        coach_notes=coach_notes(whole_week, state, objective, label, ctx, test_note), state=state, test_note=test_note,
    )


def apply_review(plan, review):
    """A coach's second pass: replace or retune sessions by date and override
    notes. The coach's choices stand as given, including over the generated
    ride budget (the recomputed load checks show the effect). Load checks and
    notes are recomputed from the reviewed sessions plus the rider's own rides.
    That includes FTP tests: a coach may add, move or remove one (even next to a
    test already ridden), and the test notes follow the reviewed week."""
    ctx = targets_context(plan.state)
    had_test = any(s.session_type == 'ftp_test' for s in plan.sessions)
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
            new.why, new.limiter, new.limiter_how = matches[0].why, matches[0].limiter, matches[0].limiter_how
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
    if any(s.session_type == 'ftp_test' for s in plan.sessions):
        plan.test_note = None   # the reviewed week has a test, so no reason for a missing one
    elif had_test:
        plan.test_note = "No FTP test this week: your coach's review took it out."
    override = review.get('coach_notes') or {}
    plan.coach_notes = {**coach_notes(whole_week, plan.state, plan.objective, plan.objective_label, ctx, plan.test_note),
                        **override}
    if 'watch' in override:
        # The coach's own list, still with the FTP-test lines (how to use the result, or why there's no test).
        rides = [s for s in whole_week if s.session_type not in ('rest', 'strength')]
        plan.coach_notes['watch'] = list(override['watch']) + [
            line for line in _test_watch(rides, plan.test_note) if line not in override['watch']]
    return plan


def _parse_day(text):
    from datetime import date
    return text if isinstance(text, date) else date.fromisoformat(text)
