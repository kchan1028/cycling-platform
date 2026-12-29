"""Structured workout generator: session type + parameters -> canonical
structure (training.services.workout_structure), title, summary and guidance.

Power targets are % of FTP inside the platform's zone model (Coggan-based, see
POWER_ZONES in frontend/src/public/training-data.ts: Z1 <55, Z2 55-75, Z3
75-90, Z4 90-105, Z5 105-120). When FTP isn't reliable the same intensities are
expressed as heart rate from the rider's Strava zones, or as RPE only.
Rebuilding from parameters is what lets an edited session re-export.
"""
from .types import IntensityTarget

POWER = {
    'easy': (0, 55),          # Z1
    'warmup': (50, 65),       # ramp
    'endurance': (60, 70),    # Z2
    'long': (55, 80),         # Z2, tempo on climbs
    'tempo': (76, 85),        # Z3
    'sweet_spot': (88, 93),   # upper Z3
    'threshold': (95, 100),   # Z4
    'vo2': (106, 115),        # Z5
    'anaerobic': (121, 150),  # Z6
    'sprint': (151, 250),     # Z7, all-out
}
RPE = {
    'easy': '1–2/10', 'warmup': '2–3/10', 'endurance': '3–4/10', 'long': '3–5/10, harder only on short efforts',
    'tempo': '5–6/10', 'sweet_spot': '6–7/10', 'threshold': '7–8/10', 'vo2': '8–9/10',
    'anaerobic': '9/10', 'sprint': '10/10, all-out',
}
TALK = {
    'easy': 'Easy conversation', 'warmup': 'Easy conversation', 'endurance': 'Conversational — full sentences',
    'long': 'Conversational except on short efforts', 'tempo': 'Short sentences', 'sweet_spot': 'A few words at a time',
    'threshold': 'A few words', 'vo2': 'No talking', 'anaerobic': 'No talking', 'sprint': 'No talking',
}
CADENCE_DRILL = {'low': 95, 'high': 105}
SPIN_UP_CADENCE = {'low': 100, 'high': 110}

INTERVALS = {
    # session_type: (intensity key, default reps, work min, recovery min, title, workout_type)
    'tempo': ('tempo', 2, 12, 5, 'Tempo', 'Tempo'),
    'sweet_spot': ('sweet_spot', 3, 10, 5, 'Sweet spot', 'Sweet Spot'),
    'threshold': ('threshold', 2, 12, 6, 'Threshold', 'Threshold'),
    'vo2': ('vo2', 5, 3, 3, 'VO2max', 'VO2'),
    'anaerobic': ('anaerobic', 6, 1, 4, 'Anaerobic', 'Anaerobic'),
    'sprint': ('sprint', 6, 0.25, 4.75, 'Sprints', 'Sprint'),
}
# How each interval is ridden, and the shortest work step (minutes) it allows.
INTERVAL_HOW = {'anaerobic': 'Hard from the start and hold it to the end.',
                'sprint': 'All-out from a rolling start, seated or standing.'}
MIN_WORK = {'sprint': 0.1}
# Efforts too short for heart rate to follow: guided by power or feel only.
SHORT_KEYS = ('vo2', 'anaerobic', 'sprint')
SESSION_TYPES = ('rest', 'recovery', 'endurance', 'endurance_cadence', 'long_controlled', *INTERVALS, 'ftp_test', 'strength')
HARD_TYPES = {'long_controlled', *INTERVALS, 'ftp_test'}
KEY_OF = {'recovery': 'easy', 'endurance': 'endurance', 'endurance_cadence': 'endurance', 'long_controlled': 'long',
          **{name: spec[0] for name, spec in INTERVALS.items()}, 'ftp_test': 'threshold'}
# The 20-minute FTP test: (warm-up, opener, easy, test, cool-down) minutes.
# FTP is about 95% of the test's average power.
FTP_TEST = (15, 5, 10, 20, 10)
FTP_TEST_FACTOR = 0.95
TEST_RPE = '9/10'
TEST_HOW = (f'Ride the 20 minutes as your best even effort; your FTP is about {FTP_TEST_FACTOR:.0%} of its average power. '
            'Keep the day before easy.')
PURPOSE = {
    'rest': 'Recovery', 'recovery': 'Recovery and riding frequency', 'endurance': 'Aerobic endurance and consistency',
    'endurance_cadence': 'Aerobic endurance and pedalling skill', 'long_controlled': 'Durability and group-ride skills',
    'tempo': 'Sustained aerobic power', 'sweet_spot': 'Sustained power below threshold',
    'threshold': 'FTP development', 'vo2': 'Aerobic capacity', 'anaerobic': 'Anaerobic capacity',
    'sprint': 'Sprint power', 'strength': 'General strength and injury resilience',
    'ftp_test': 'Measure your FTP',
}
MIN_STEP_SECONDS = 10


def hr_range(key, zones):
    """Bpm range for an intensity, from the rider's 5 HR zones."""
    if not zones:
        return None
    z1, z2, z3 = zones[0], zones[1], zones[2]
    return {
        'easy': (0, z1[1]),
        'warmup': (0, z2[0] + 7),
        'endurance': (z2[0], z2[0] + round(0.55 * (z2[1] - z2[0]))),
        'long': (z2[0], z3[0] + round(0.6 * (z3[1] - z3[0]))),
        'tempo': (z2[1] - 10, z3[0] + 5),
        'sweet_spot': (z3[0], z3[0] + round(0.6 * (z3[1] - z3[0]))),
        'threshold': (z3[0] + 5, z3[1]),
    }.get(key)   # SHORT_KEYS: HR lags short efforts, so RPE only


def intensity(key, ctx, offset=0):
    """IntensityTarget for an intensity key. offset shifts the range 5 points
    (power) or 5 bpm (HR) per step; a 'below X' range only moves its top."""
    mode = ctx['mode']
    if mode == 'power':
        low, high = POWER[key]
    elif mode == 'hr' and hr_range(key, ctx.get('hr_zones')):
        low, high = hr_range(key, ctx['hr_zones'])
    else:
        return IntensityTarget('rpe', rpe=RPE[key])
    shift = 5 * offset
    return IntensityTarget(mode, max(0, low + shift) if low else 0, high + shift, RPE[key])


def target_text(target: IntensityTarget):
    if target.mode == 'rpe':
        return f'RPE {target.rpe}'
    unit = '% FTP' if target.mode == 'power' else ' bpm'
    return (f'<{target.high:g}' if not target.low else f'{target.low:g}–{target.high:g}') + unit


def _step(kind, label, minutes, target, instruction='', cadence=None, ramp=False):
    return {'kind': kind, 'label': label[:50], 'instruction': instruction[:200],
            'duration': {'type': 'time', 'seconds': max(MIN_STEP_SECONDS, round(minutes * 60))},
            'target': target.canonical() if isinstance(target, IntensityTarget) else target,
            'cadence': cadence, 'ramp': ramp}


WARMUP_TEXT = f'Build gradually. RPE {RPE["warmup"]}.'
COOLDOWN_TEXT = 'Spin easy.'


def _warmup(ctx, minutes):
    if ctx['mode'] == 'power':
        low, high = POWER['warmup']
        return _step('warmup', 'Warm-up', minutes, {'type': 'power_ftp', 'low': low, 'high': high},
                     WARMUP_TEXT, ramp=True)
    return _step('warmup', 'Warm-up', minutes, intensity('warmup', ctx), WARMUP_TEXT)


def _cooldown(ctx, minutes):
    return _step('cooldown', 'Cool-down', minutes, intensity('easy', ctx), COOLDOWN_TEXT)


def _span(low, high, unit):
    return (f'<{high}' if not low else f'{low}–{high}') + unit


# Whose FTP the watts come from, as the session says it.
FTP_SOURCE = {'profile': 'your Profile FTP', 'this_week': 'your This Week FTP', 'strava': 'your Strava FTP'}


def power_text(key, ftp):
    """'76–85% FTP (171–191 W)': the power range for an intensity, in watts from the rider's FTP."""
    low, high = POWER[key]
    return f'{_span(low, high, "% FTP")} ({_span(round(low * ftp / 100), round(high * ftp / 100), " W")})'


def _instruction(key, ctx, extra=''):
    parts = [extra] if extra else []
    parts.append(f'RPE {RPE[key]}.')
    if ctx['mode'] != 'hr' and hr_range(key, ctx.get('hr_zones')):
        low, high = hr_range(key, ctx['hr_zones'])
        parts.append(f'HR {"<" + str(high) if not low else f"{low}–{high}"} bpm.')
    if ctx['mode'] != 'power' and key in POWER and ctx.get('ftp'):
        # Heart rate or feel leads, but the rider still sees the watts their FTP gives.
        low, high = POWER[key]
        watts = _span(round(low * ctx['ftp'] / 100), round(high * ctx['ftp'] / 100), ' W')
        parts.append(f'Power {watts} ({_span(low, high, "% FTP")})' + (' if it agrees with HR.' if ctx['mode'] == 'hr' else '.'))
    return ' '.join(parts)


def defaults(session_type):
    if session_type in INTERVALS:
        _, reps, work, rest, *_ = INTERVALS[session_type]
        return {'reps': reps, 'work_min': work, 'rest_min': rest, 'intensity': 0}
    return {
        'rest': {}, 'recovery': {'duration_min': 30, 'spin_ups': 0, 'intensity': 0},
        'endurance': {'duration_min': 60, 'intensity': 0},
        'endurance_cadence': {'duration_min': 60, 'reps': 6, 'intensity': 0},
        'long_controlled': {'duration_min': 120, 'intensity': 0},
        'ftp_test': {},
        'strength': {'variant': 'A', 'level': 'restart'},
    }[session_type]


def build(session_type, params, ctx):
    """-> (structure | None, title, workout_type, summary_line, params).
    `params` is completed with defaults and clamped, and returned so the
    stored copy always matches the structure it produced."""
    params = {**defaults(session_type), **(params or {})}
    offset = max(-3, min(2, int(params.get('intensity', 0))))
    if 'intensity' in params:
        params['intensity'] = offset

    if session_type == 'rest':
        return None, 'Rest day', 'Rest', 'Rest', params
    if session_type == 'strength':
        return None, *strength_title(params), params

    if session_type == 'ftp_test':
        warm, opener, easy, test, cool = FTP_TEST
        steps = [_warmup(ctx, warm),
                 _step('work', 'Opener', opener, intensity('threshold', ctx), _instruction('threshold', ctx, 'Hard but controlled; opens the legs.')),
                 _step('recovery', 'Easy', easy, intensity('easy', ctx), 'Easy spin; recover fully.'),
                 _step('work', '20-minute test', test, IntensityTarget('rpe', rpe=TEST_RPE),
                       f'Your best even effort for 20 minutes: start a little conservative, finish strong. RPE {TEST_RPE}.'),
                 _cooldown(ctx, cool)]
        return _structure(steps), 'FTP test — 20 minutes', 'Threshold', f'20 min best effort · RPE {TEST_RPE}', params

    key = KEY_OF[session_type]
    main = intensity(key, ctx, offset)
    if session_type == 'recovery':
        minutes = max(20, int(params['duration_min']))
        spin_ups = max(0, min(5, int(params.get('spin_ups', 0))))
        params.update(duration_min=minutes, spin_ups=spin_ups)
        steps = [_step('warmup', 'Easy spin', 5, intensity('easy', ctx), 'Very easy.')]
        easy_minutes = minutes - 5 - (2 * spin_ups if spin_ups else 0)
        steps.append(_step('recovery', 'Recovery spin', easy_minutes, main, _instruction('easy', ctx, 'Spin 85–95 rpm, no efforts.')))
        if spin_ups:
            steps.append({'kind': 'repeat', 'count': spin_ups, 'steps': [
                _step('work', 'Spin-up', 0.5, intensity('endurance', ctx), 'Quick legs, not hard.', SPIN_UP_CADENCE),
                _step('recovery', 'Easy', 1.5, intensity('easy', ctx), 'Back to easy spinning.'),
            ]})
        title = 'Recovery spin' + (' with spin-ups' if spin_ups else '')
        summary = f'Easy · {target_text(main)}' + (f' · {spin_ups} spin-ups' if spin_ups else '')
        return _structure(steps), title, 'Recovery', summary, params

    if session_type in ('endurance', 'long_controlled'):
        minutes = max(30, int(params['duration_min']))
        params['duration_min'] = minutes
        warm, cool = (20, 10) if session_type == 'long_controlled' else (10, 5)
        extra = ('Sit in on climbs; stay under the top of the range except brief efforts and skip the final surge.'
                 if session_type == 'long_controlled' else 'Steady; flat or rolling terrain.')
        steps = [_warmup(ctx, warm), _step('work', 'Group / long ride' if session_type == 'long_controlled' else 'Endurance',
                                           minutes - warm - cool, main, _instruction(key, ctx, extra)), _cooldown(ctx, cool)]
        title = 'Group / long ride — controlled' if session_type == 'long_controlled' else 'Endurance ride'
        return _structure(steps), title, 'Endurance', target_text(main), params

    if session_type == 'endurance_cadence':
        minutes = max(40, int(params['duration_min']))
        reps = max(1, min(10, int(params.get('reps', 6))))
        while reps > 1 and minutes - 15 - 5 * reps < 0:
            reps -= 1
        params.update(duration_min=minutes, reps=reps)
        steps = [_warmup(ctx, 10), {'kind': 'repeat', 'count': reps, 'steps': [
            _step('work', 'High cadence', 2, main, _instruction(key, ctx, 'Smooth, relaxed upper body; same effort, faster legs.'), CADENCE_DRILL),
            _step('recovery', 'Normal cadence', 3, main, 'Back to your normal cadence.'),
        ]}]
        rest = minutes - 15 - 5 * reps
        if rest >= 1:
            steps.append(_step('work', 'Endurance', rest, main, _instruction(key, ctx)))
        steps.append(_cooldown(ctx, 5))
        return (_structure(steps), 'Endurance + cadence drills', 'Endurance',
                f'{reps} × 2 min @ {CADENCE_DRILL["low"]}–{CADENCE_DRILL["high"]} rpm · {target_text(main)}', params)

    _, _, _, _, label, workout_type = INTERVALS[session_type]
    reps = max(1, min(12, int(params['reps'])))
    work = max(MIN_WORK.get(session_type, 1), min(40, float(params['work_min'])))
    rest = max(1, min(20, float(params['rest_min'])))
    params.update(reps=reps, work_min=work, rest_min=rest)
    steps = [_warmup(ctx, 15), {'kind': 'repeat', 'count': reps, 'steps': [
        _step('work', label, work, main, _instruction(key, ctx, INTERVAL_HOW.get(session_type, 'Even pacing.'))),
        _step('recovery', 'Recovery', rest, intensity('easy', ctx), 'Easy spin.'),
    ]}, _cooldown(ctx, 10)]
    length = f'{round(work * 60)} s' if work < 1 else f'{work:g} min'
    return (_structure(steps), f'{label} {reps} × {length}', workout_type,
            f'{reps} × {length} @ {target_text(main)}', params)


def _structure(steps):
    return {'version': 1, 'steps': steps}


def guidance(session_type, ctx):
    """Power / HR / RPE / talk-test guidance shown with the workout."""
    if session_type in ('rest', 'strength'):
        return {}
    if session_type == 'ftp_test':
        return {'primary': 'RPE (no device target)', 'power': f'No target in the test: ride your best even 20 minutes. FTP is about {FTP_TEST_FACTOR:.0%} of its average power.',
                'hr': 'Not used to pace a test', 'rpe': TEST_RPE, 'talk': 'No talking'}
    key = KEY_OF[session_type]
    source = FTP_SOURCE.get(ctx.get('ftp_source'), 'your FTP')
    power = (f'{power_text(key, ctx["ftp"])} from {source} of {ctx["ftp"]} W' if ctx.get('ftp')
             else 'No FTP set: add it in Profile')
    if ctx.get('ftp') and ctx.get('ftp_status') == 'possibly_stale':
        power += f' — reference only: {source} may be out of date'
    hr = hr_range(key, ctx.get('hr_zones'))
    return {
        'primary': {'power': 'Power (% FTP)', 'hr': 'Heart rate', 'rpe': 'RPE (no device target)'}[
            'hr' if ctx['mode'] == 'hr' and hr else 'rpe' if ctx['mode'] != 'power' else 'power'],
        'power': power,
        'hr': (f'{"<" + str(hr[1]) if not hr[0] else f"{hr[0]}–{hr[1]}"} bpm (from your heart-rate zones)' if hr
               else 'RPE only — heart rate lags short efforts' if key in SHORT_KEYS else 'No heart-rate zones'),
        'rpe': RPE[key],
        'talk': TALK[key],
    }


# ------------------------------------------------------------------ strength

STRENGTH = {
    'A': ('Strength A — legs & core', [
        ('Goblet squat', 8, '90 s'), ('Dumbbell Romanian deadlift', 8, '90 s'),
        ('Rear-foot-elevated split squat', '8 / leg', '60 s'), ('Standing calf raise', 12, '45 s'),
        ('Dead bug', '8 / side', '30 s'), ('Side plank', '30 s / side', '30 s'),
    ]),
    'B': ('Strength B — single-leg & upper body', [
        ('Step-up (knee height)', '8 / leg', '60 s'), ('Single-leg Romanian deadlift', '8 / leg', '60 s'),
        ('Push-up', 10, '60 s'), ('One-arm dumbbell row', '10 / side', '60 s'),
        ('Pallof press', '10 / side', '30 s'), ('Bird dog', '8 / side', '30 s'),
    ]),
}
# no_head_down: swaps for hinges and floor push-ups, for riders told to avoid
# bending over or straining (e.g. after some eye surgery) — set by a reviewer.
HEAD_UP_SWAPS = {
    'Dumbbell Romanian deadlift': 'Glute bridge (dumbbell on hips)',
    'Single-leg Romanian deadlift': 'Single-leg glute bridge',
    'Push-up': 'Incline push-up (hands on a bench)',
}
STRENGTH_LEVEL = {
    # level: (sets, RPE, approx minutes)
    'intro': (2, '6/10 (3–4 reps in reserve)', 30),
    'restart': (2, '6–7/10 (2–3 reps in reserve)', 35),
    'regular': (3, '7–8/10 (1–2 reps in reserve)', 45),
}


def strength_title(params):
    title, _ = STRENGTH[params.get('variant', 'A')]
    sets, rpe, minutes = STRENGTH_LEVEL[params.get('level', 'restart')]
    return title, 'Strength', f'6 exercises · {sets} sets · RPE {rpe.split(" ")[0]}'


def strength_session(params):
    """Exercise list + duration for a strength session. Not a device workout."""
    variant, level = params.get('variant', 'A'), params.get('level', 'restart')
    _, exercises = STRENGTH[variant]
    sets, rpe, minutes = STRENGTH_LEVEL[level]
    swaps = HEAD_UP_SWAPS if params.get('no_head_down') else {}
    rows = [{'name': swaps.get(name, name), 'sets': sets, 'reps': str(reps), 'rest': rest} for name, reps, rest in exercises]
    notes = '\n'.join(['Warm-up: 5 min easy spin or brisk walk, then 1 light set of the first exercise.']
                      + [f'{r["name"]} — {r["sets"]} × {r["reps"]}, rest {r["rest"]}' for r in rows]
                      + [f'Effort: RPE {rpe}. Breathe through every rep — no breath-holding, no lifting to failure.'])
    return {'exercises': rows, 'rpe': rpe, 'minutes': minutes, 'notes': notes}
