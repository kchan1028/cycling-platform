"""Canonical structured workout model and the single normalization layer.

Every exporter (FIT today; Garmin/Wahoo direct sync later) and the step
visualization read the canonical shape produced here, whatever the workout's
source: a stored `Workout.structure`, a plan item's step-builder `steps`, or a
legacy `notes` text. Nothing is invented: if a source can't be read fully the
result is `needs_details` with the lines/steps that couldn't be understood.

Canonical shape (version 1):
    {"version": 1, "steps": [Step | Repeat, ...]}
    Step   = {"kind": "warmup"|"work"|"recovery"|"rest"|"cooldown",
              "label": str,          # short step name (FIT wkt_step_name)
              "instruction": str,    # athlete instruction (FIT workout_step notes)
              "duration": {"type": "time", "seconds": int}
                        | {"type": "distance", "meters": int} | {"type": "open"},
              "target": {"type": "none"}
                      | {"type": "power_ftp"|"power_watts"|"hr_bpm"|"hr_max_pct", "low": num, "high": num}
                        # low == 0 means "below high", e.g. <60% FTP
                      | {"type": "power_zone"|"hr_zone", "zone": int},
              "cadence": {"low": int, "high": int} | None,
              "ramp": bool}          # ramp: power moves from low to high over the step
    Repeat = {"kind": "repeat", "count": int, "steps": [Step, ...]}  # one level only

Power stays percentage-based; watts are only computed by an exporter that needs them.
"""
import re

VERSION = 1
STEP_KINDS = ('warmup', 'work', 'recovery', 'rest', 'cooldown')
NO_DEVICE_WORKOUT_TYPES = ('Rest', 'Strength')

# (min for high, max). A low of 0 is always allowed and means "below high".
TARGET_RANGES = {
    'power_ftp': (1, 1000),     # % of FTP
    'power_watts': (1, 3000),
    'hr_bpm': (30, 250),
    'hr_max_pct': (1, 100),
}
ZONE_RANGES = {'power_zone': (1, 7), 'hr_zone': (1, 5)}
MAX_STEPS = 200
MAX_LABEL = 50
MAX_INSTRUCTION = 200


class StructureError(ValueError):
    pass


# ---------------------------------------------------------------- validation

def _num(value, lo, hi, what):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not lo <= value <= hi:
        raise StructureError(f'{what} must be a number between {lo} and {hi}.')
    return value


def _clean_step(step, path):
    if not isinstance(step, dict):
        raise StructureError(f'{path}: step must be an object.')
    kind = step.get('kind')
    if kind not in STEP_KINDS:
        raise StructureError(f'{path}: unknown step kind {kind!r}.')

    duration = step.get('duration') or {}
    dtype = duration.get('type')
    if dtype == 'time':
        clean_duration = {'type': 'time', 'seconds': int(_num(duration.get('seconds'), 1, 86400, f'{path}: duration'))}
    elif dtype == 'distance':
        clean_duration = {'type': 'distance', 'meters': int(_num(duration.get('meters'), 1, 1_000_000, f'{path}: distance'))}
    elif dtype == 'open':
        clean_duration = {'type': 'open'}
    else:
        raise StructureError(f'{path}: unknown duration type {dtype!r}.')

    target = step.get('target') or {'type': 'none'}
    ttype = target.get('type')
    if ttype == 'none':
        clean_target = {'type': 'none'}
    elif ttype in TARGET_RANGES:
        lo, hi = TARGET_RANGES[ttype]
        low = _num(target.get('low'), 0, hi, f'{path}: target low')
        high = _num(target.get('high'), lo, hi, f'{path}: target high')
        if low > high:
            raise StructureError(f'{path}: target low is above target high.')
        clean_target = {'type': ttype, 'low': low, 'high': high}
    elif ttype in ZONE_RANGES:
        lo, hi = ZONE_RANGES[ttype]
        clean_target = {'type': ttype, 'zone': int(_num(target.get('zone'), lo, hi, f'{path}: zone'))}
    else:
        raise StructureError(f'{path}: unknown target type {ttype!r}.')

    cadence = step.get('cadence')
    clean_cadence = None
    if cadence:
        low = int(_num(cadence.get('low'), 20, 200, f'{path}: cadence low'))
        high = int(_num(cadence.get('high'), 20, 200, f'{path}: cadence high'))
        if low > high:
            raise StructureError(f'{path}: cadence low is above cadence high.')
        clean_cadence = {'low': low, 'high': high}

    ramp = bool(step.get('ramp'))
    if ramp and ttype not in ('power_ftp', 'power_watts'):
        raise StructureError(f'{path}: a ramp needs a power range target.')

    return {
        'kind': kind,
        'label': str(step.get('label') or '')[:MAX_LABEL],
        'instruction': str(step.get('instruction') or '')[:MAX_INSTRUCTION],
        'duration': clean_duration,
        'target': clean_target,
        'cadence': clean_cadence,
        'ramp': ramp,
    }


def validate_structure(data):
    """Returns a cleaned canonical structure or raises StructureError."""
    if not isinstance(data, dict) or data.get('version') != VERSION:
        raise StructureError('Unsupported workout structure version.')
    steps = data.get('steps')
    if not isinstance(steps, list) or not steps:
        raise StructureError('A structured workout needs at least one step.')

    clean, total = [], 0
    for i, step in enumerate(steps, 1):
        if isinstance(step, dict) and step.get('kind') == 'repeat':
            count = int(_num(step.get('count'), 1, 100, f'Step {i}: repeat count'))
            children = step.get('steps')
            if not isinstance(children, list) or not children:
                raise StructureError(f'Step {i}: a repeat needs at least one step.')
            clean.append({'kind': 'repeat', 'count': count,
                          'steps': [_clean_step(c, f'Step {i}.{j}') for j, c in enumerate(children, 1)]})
            total += len(children) + 1
        else:
            clean.append(_clean_step(step, f'Step {i}'))
            total += 1
    if total > MAX_STEPS:
        raise StructureError(f'Workouts are limited to {MAX_STEPS} steps.')
    return {'version': VERSION, 'steps': clean}


# ------------------------------------------------------ source: step builder

def _kind_from_text(text, default='work'):
    t = (text or '').lower()
    if 'warm' in t:
        return 'warmup'
    if 'cool' in t:
        return 'cooldown'
    if any(w in t for w in ('recover', 'easy', 'rest', 'spin')):
        return 'recovery'
    return default


def _builder_seconds(value, unit):
    if value in (None, ''):
        return None
    return float(value) * (60 if unit == 'min' else 1)


def _builder_cadence(value):
    if value in (None, ''):
        return None
    rpm = int(float(value))
    return {'low': rpm, 'high': rpm}


def _builder_power(low, high=None):
    if low in (None, ''):
        return {'type': 'none'}
    high = low if high in (None, '') else high
    return {'type': 'power_ftp', 'low': float(low), 'high': float(high)}


def from_builder_steps(steps):
    """Converts the step builder's `WorkoutStep[]` (frontend + WorkoutTemplate.steps)
    into a validated canonical structure. Raises StructureError if anything can't map."""
    if not isinstance(steps, list) or not steps:
        raise StructureError('No steps to convert.')
    canonical = []
    try:
        for s in steps:
            stype = s.get('type')
            if stype == 'repeat':
                canonical.append({'kind': 'repeat', 'count': int(s.get('reps') or 0), 'steps': [
                    {'kind': 'work', 'label': s.get('onLabel') or 'Work',
                     'duration': {'type': 'time', 'seconds': _builder_seconds(s.get('onDurationVal'), s.get('onDurationUnit'))},
                     'target': _builder_power(s.get('onPwr')), 'cadence': _builder_cadence(s.get('cadence'))},
                    {'kind': 'recovery', 'label': s.get('offLabel') or 'Recovery',
                     'duration': {'type': 'time', 'seconds': _builder_seconds(s.get('offDurationVal'), s.get('offDurationUnit'))},
                     'target': _builder_power(s.get('offPwr')), 'cadence': None},
                ]})
            elif stype in ('steady', 'ramp', 'warmup', 'cooldown'):
                label = s.get('label') or ''
                default_kind = stype if stype in ('warmup', 'cooldown') else 'work'
                canonical.append({
                    'kind': _kind_from_text(label, default_kind), 'label': label,
                    'duration': {'type': 'time', 'seconds': _builder_seconds(s.get('durationVal'), s.get('durationUnit'))},
                    'target': _builder_power(s.get('pwrLow'), s.get('pwrHigh')),
                    'cadence': _builder_cadence(s.get('cadence')),
                    'ramp': stype == 'ramp',
                })
            else:
                raise StructureError(f'Unknown step type {stype!r}.')
    except (TypeError, ValueError, AttributeError) as exc:
        if isinstance(exc, StructureError):
            raise
        raise StructureError('A step has an invalid duration, power or cadence value.') from exc
    return validate_structure({'version': VERSION, 'steps': canonical})


# ------------------------------------------------------ source: legacy notes

_DURATION = re.compile(r'(\d+(?:\.\d+)?)\s*(min|sec|s)\b', re.IGNORECASE)
_RANGE = re.compile(r'(\d+)\s*-\s*(\d+)\s*%')
_SINGLE = re.compile(r'(\d+)\s*%')
_BELOW = re.compile(r'<\s*(\d+)\s*%')
_ZONE = re.compile(r'\bZ([1-7])\b', re.IGNORECASE)
_CADENCE = re.compile(r'(\d{2,3})\s*rpm', re.IGNORECASE)
_REPEAT = re.compile(r'^(\d+)\s*x\s*:\s*(.+?)\s*/\s*(.+)$', re.IGNORECASE)
_RAMP = re.compile(r'(?:build|ramp)\s*(\d+)\s*(?:->|→|to)\s*(\d+)\s*%', re.IGNORECASE)


def _notes_duration(text):
    m = _DURATION.search(text)
    if not m:
        return None
    return float(m.group(1)) * (60 if m.group(2).lower() == 'min' else 1)


def _notes_target(text):
    m = _BELOW.search(text)
    if m:
        return {'type': 'power_ftp', 'low': 0, 'high': float(m.group(1))}
    m = _RANGE.search(text)
    if m:
        return {'type': 'power_ftp', 'low': float(m.group(1)), 'high': float(m.group(2))}
    m = _SINGLE.search(text)
    if m:
        return {'type': 'power_ftp', 'low': float(m.group(1)), 'high': float(m.group(1))}
    m = _ZONE.search(text)
    if m:
        return {'type': 'power_zone', 'zone': int(m.group(1))}
    return {'type': 'none'}


def _notes_cadence(text):
    m = _CADENCE.search(text)
    return {'low': int(m.group(1)), 'high': int(m.group(1))} if m else None


_MULTI = re.compile(r'/|\d+\s*x\b|\bsets?\b|\[', re.IGNORECASE)


def _notes_step(text, default_kind):
    # Exactly one duration and no nested set/repeat syntax, otherwise it's
    # ambiguous (e.g. "2 sets of 10x [30s @ 125% / 15s rest]") and unreadable.
    if len(_DURATION.findall(text)) != 1 or _MULTI.search(text):
        return None
    seconds = _notes_duration(text)
    if not seconds:
        return None
    ramp = _RAMP.search(text)
    target = ({'type': 'power_ftp', 'low': float(ramp.group(1)), 'high': float(ramp.group(2))}
              if ramp else _notes_target(text))
    return {'kind': _kind_from_text(text, default_kind), 'label': text.strip()[:MAX_LABEL],
            'duration': {'type': 'time', 'seconds': seconds}, 'target': target,
            'cadence': _notes_cadence(text), 'ramp': bool(ramp)}


def _is_harder(a, b):
    ta, tb = a['target'], b['target']
    return ta['type'] == tb['type'] == 'power_ftp' and ta['high'] > tb['high'] and not _kind_hint(a['label'])


def _kind_hint(text):
    return _kind_from_text(text, None) is not None


def from_notes(notes):
    """Strictly parses legacy notes text. Returns (structure | None, unreadable_lines).
    Any line that isn't a recognisable step makes the whole workout unreadable,
    so a partly-parsed workout is never exported as if it were complete."""
    lines = [line.strip() for line in (notes or '').splitlines() if line.strip()]
    if not lines:
        return None, []
    steps, unreadable = [], []
    for line in lines:
        repeat = _REPEAT.match(line)
        if repeat:
            on = _notes_step(repeat.group(2), 'work')
            off = _notes_step(repeat.group(3), 'recovery')
            if on and off and off['kind'] == 'recovery' and _is_harder(off, on):
                off['kind'] = 'work'    # e.g. over-unders: the second half isn't a recovery
            if on and off:
                steps.append({'kind': 'repeat', 'count': int(repeat.group(1)), 'steps': [on, off]})
                continue
        else:
            step = _notes_step(line, 'work')
            if step:
                steps.append(step)
                continue
        unreadable.append(line)
    if unreadable:
        return None, unreadable
    try:
        return validate_structure({'version': VERSION, 'steps': steps}), []
    except StructureError as exc:
        return None, [str(exc)]


# -------------------------------------------------------------- normalization

def estimated_seconds(structure):
    """Total time of time-based steps, or None if any step is distance/open."""
    total = 0
    for step in structure['steps']:
        children, count = (step['steps'], step['count']) if step['kind'] == 'repeat' else ([step], 1)
        for child in children:
            if child['duration']['type'] != 'time':
                return None
            total += child['duration']['seconds'] * count
    return total


def _issue(code, message, severity='blocking'):
    return {'code': code, 'message': message, 'severity': severity}


def normalize(*, name, workout_type, notes, structure=None, builder_steps=None, scheduled_date=None, duration_minutes=None):
    """The one entry point used for workouts and plan items alike.

    Returns {"status": "ready"|"needs_details"|"not_applicable", "source": ..., "issues": [...],
             "workout": canonical workout or None}.
    """
    base = {'name': name, 'description': notes or '', 'sport': 'cycling',
            'scheduled_date': scheduled_date.isoformat() if scheduled_date else None}

    if workout_type in NO_DEVICE_WORKOUT_TYPES or duration_minutes == 0:
        return {'status': 'not_applicable', 'source': None, 'workout': None, 'issues': [
            _issue('not_a_ride', f'{workout_type or "This"} sessions have no bike-computer workout.', 'info')]}

    resolved, source, issues = None, None, []
    if structure:
        try:
            resolved, source = validate_structure(structure), 'structure'
        except StructureError as exc:
            issues.append(_issue('invalid_structure', f'Stored workout steps are invalid: {exc}'))
    if resolved is None and builder_steps:
        try:
            resolved, source = from_builder_steps(builder_steps), 'plan_steps'
        except StructureError as exc:
            issues.append(_issue('invalid_plan_steps', f'Plan steps could not be read: {exc}'))
    if resolved is None:
        resolved, unreadable = from_notes(notes)
        if resolved:
            source = 'notes'
        elif unreadable:
            issues.append(_issue('unreadable_notes',
                                 'These lines are not structured steps: ' + '; '.join(unreadable[:5])))
        else:
            issues.append(_issue('no_steps', 'This workout has no structured steps.'))

    if resolved is None:
        issues.append(_issue('needs_structure', 'Needs workout structure: add steps (a duration and target for '
                                                'each interval) in the workout editor to export it.'))
        return {'status': 'needs_details', 'source': None, 'workout': None, 'issues': issues}

    workout = {**base, 'estimated_duration_seconds': estimated_seconds(resolved), **resolved}
    return {'status': 'ready', 'source': source, 'workout': workout, 'issues': []}


def normalize_workout(workout):
    return normalize(name=workout.name, workout_type=workout.workout_type, notes=workout.notes,
                     structure=workout.structure, scheduled_date=workout.scheduled_date,
                     duration_minutes=workout.duration_minutes)


def normalize_plan_item(item):
    return normalize(name=item.title, workout_type=item.workout_type, notes=item.notes,
                     structure=item.structure, builder_steps=item.steps,
                     duration_minutes=item.duration_minutes)


def normalize_template(template):
    return normalize(name=template.title, workout_type=template.workout_type, notes=template.notes,
                     structure=template.structure, builder_steps=template.steps,
                     duration_minutes=template.duration_minutes)


def structure_of(normalized):
    """The storable canonical structure from a normalize() result, or None."""
    if normalized['status'] != 'ready':
        return None
    return {'version': VERSION, 'steps': normalized['workout']['steps']}


def summary(structure):
    """(duration_minutes | None, target_intensity | None) derived from the steps,
    so these are no longer typed in separately from the structure. Intensity is
    the time-weighted mean of %FTP targets (range midpoint; "below X" counts as X)
    and is None when no step has a %FTP target."""
    seconds = estimated_seconds(structure)
    weighted = timed = 0
    for step in structure['steps']:
        children, count = (step['steps'], step['count']) if step['kind'] == 'repeat' else ([step], 1)
        for child in children:
            target, duration = child['target'], child['duration']
            if target['type'] == 'power_ftp' and duration['type'] == 'time':
                mid = target['high'] if target['low'] == 0 else (target['low'] + target['high']) / 2
                weighted += mid / 100 * duration['seconds'] * count
                timed += duration['seconds'] * count
    minutes = round(seconds / 60) if seconds is not None else None
    intensity = round(weighted / timed, 2) if timed else None
    return minutes, intensity
