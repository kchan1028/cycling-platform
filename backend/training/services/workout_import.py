"""Read uploaded cycling workouts into the canonical workout structure."""
from math import isfinite
from pathlib import Path

from garmin_fit_sdk import Decoder, Profile, Stream

from .exporters.fit import HR_BPM_OFFSET, INTENSITY, POWER_WATTS_OFFSET
from .safe_xml import parse_untrusted_xml
from .workout_structure import MAX_STEPS, VERSION, StructureError, summary, validate_structure

MAX_FILE_BYTES = 1024 * 1024
MAX_ZWO_ELEMENTS = 4096
FIT_KINDS = {value: key for key, value in INTENSITY.items()}


class WorkoutImportError(ValueError):
    """A workout file that could not be imported, with a rider-facing reason."""


def _range(kind, start, end):
    if not isfinite(start) or not isfinite(end) or min(start, end) < 0:
        raise WorkoutImportError('The workout has an invalid power target.')
    return {'type': kind, 'low': min(start, end), 'high': max(start, end)}


def _time(seconds):
    return {'type': 'time', 'seconds': round(seconds)}


def _step(kind, duration, target=None, cadence=None, *, ramp=False, label='', instruction=''):
    return {'kind': kind, 'duration': duration, 'target': target, 'cadence': cadence,
            'ramp': ramp, 'label': label, 'instruction': instruction}


def _check_step_count(count):
    if count > MAX_STEPS:
        raise WorkoutImportError(f'Workouts are limited to {MAX_STEPS} steps.')


def _zwo_step(element):
    tag, attrs = element.tag, element.attrib
    cadence = None
    if 'Cadence' in attrs:
        rpm = int(attrs['Cadence'])
        cadence = {'low': rpm, 'high': rpm}

    if tag == 'IntervalsT':
        children = []
        for prefix, kind in (('On', 'work'), ('Off', 'recovery')):
            power = round(float(attrs[prefix + 'Power']) * 100, 8)
            children.append(_step(kind, _time(float(attrs[prefix + 'Duration'])),
                                  _range('power_ftp', power, power), cadence if prefix == 'On' else None))
        if 'CadenceResting' in attrs:
            rpm = int(attrs['CadenceResting'])
            children[1]['cadence'] = {'low': rpm, 'high': rpm}
        return {'kind': 'repeat', 'count': int(attrs['Repeat']), 'steps': children}

    duration = _time(float(attrs['Duration']))
    if tag in ('Warmup', 'Cooldown', 'Ramp'):
        start, end = (round(float(attrs[key]) * 100, 8) for key in ('PowerLow', 'PowerHigh'))
        kind = tag.lower() if tag != 'Ramp' else 'work'
        return _step(kind, duration, _range('power_ftp', start, end), cadence, ramp=start < end)
    if tag == 'SteadyState':
        power = round(float(attrs['Power']) * 100, 8)
        return _step('work', duration, _range('power_ftp', power, power), cadence)
    if tag in ('FreeRide', 'MaxEffort'):
        return _step('work', duration, cadence=cadence, label={'FreeRide': 'Free ride', 'MaxEffort': 'Max effort'}[tag])
    raise WorkoutImportError(f'Unsupported ZWO step type: {tag[:50]}.')


def _read_zwo(data):
    root = parse_untrusted_xml(data, MAX_ZWO_ELEMENTS, WorkoutImportError, 'ZWO')
    workouts = root.findall('workout')
    if root.tag != 'workout_file' or len(workouts) != 1:
        raise WorkoutImportError('The ZWO file must contain one workout.')
    steps, count = [], 0
    for element in workouts[0]:
        count += 3 if element.tag == 'IntervalsT' else 1
        _check_step_count(count)
        if any(child.tag != 'textevent' for child in element):
            raise WorkoutImportError('The ZWO workout contains an unsupported nested step.')
        steps.append(_zwo_step(element))
    return root.findtext('name'), steps


def _read_course(data, unit, target_type):
    header = False
    in_data = False
    ended = False
    name, previous, steps = None, None, []
    for raw in data.decode('utf-8-sig').splitlines():
        line = raw.strip()
        if not line or line.startswith(';'):
            continue
        if line.upper() == '[COURSE DATA]' and not in_data and not ended:
            if not header:
                raise WorkoutImportError(f'The course must use MINUTES {unit}.')
            in_data = True
        elif line.upper() == '[END COURSE DATA]' and in_data:
            in_data, ended = False, True
        elif in_data:
            minutes, value = map(float, line.split())
            if not isfinite(minutes) or not isfinite(value) or value < 0:
                raise WorkoutImportError('The course has an invalid time or power value.')
            if previous is None:
                if minutes != 0:
                    raise WorkoutImportError('The course must start at zero minutes.')
            else:
                last_minutes, last_value = previous
                if minutes < last_minutes:
                    raise WorkoutImportError('Course times must be in ascending order.')
                if minutes > last_minutes:
                    _check_step_count(len(steps) + 1)
                    steps.append(_step('work', _time((minutes - last_minutes) * 60),
                                       _range(target_type, last_value, value), ramp=last_value < value))
            previous = minutes, value
        elif not ended and line.upper().split() == ['MINUTES', unit]:
            header = True
        elif not ended and '=' in line:
            key, value = line.split('=', 1)
            if key.strip().upper() in ('DESCRIPTION', 'COURSE NAME'):
                name = value.strip() or name
    if not ended:
        raise WorkoutImportError('The course data is missing or incomplete.')
    return name, steps


def _fit_target(message):
    kind = message.get('target_type', 'open')
    if kind == 'open':
        return None, None
    if kind == 'cadence' and message.get('target_value') == 0:
        return None, {'low': message['custom_target_cadence_low'], 'high': message['custom_target_cadence_high']}
    if kind not in ('power', 'heart_rate'):
        raise WorkoutImportError('The FIT workout uses an unsupported target type.')

    field = 'power' if kind == 'power' else 'hr'
    zone = message['target_value']
    if zone:
        return {'type': f'{field}_zone', 'zone': zone}, None
    low, high = (message[f'custom_target_{kind}_{bound}'] for bound in ('low', 'high'))
    offset = POWER_WATTS_OFFSET if kind == 'power' else HR_BPM_OFFSET
    if high > offset:
        if 0 < low < offset:
            raise WorkoutImportError('A FIT target range mixes relative and absolute units.')
        target_type = 'power_watts' if kind == 'power' else 'hr_bpm'
        return {'type': target_type, 'low': max(0, low - offset), 'high': high - offset}, None
    target_type = 'power_ftp' if kind == 'power' else 'hr_max_pct'
    return {'type': target_type, 'low': low, 'high': high}, None


def _fit_step(message):
    duration_type = message['duration_type']
    if duration_type == 'time':
        duration = _time(message['duration_time'])
    elif duration_type == 'distance':
        duration = {'type': 'distance', 'meters': round(message['duration_distance'])}
    elif duration_type == 'open':
        duration = {'type': 'open'}
    else:
        raise WorkoutImportError('The FIT workout uses an unsupported step duration.')

    target, cadence = _fit_target(message)
    secondary = message.get('secondary_target_type', 'open')
    if secondary != 'open':
        if cadence or secondary != 'cadence' or message.get('secondary_target_value') != 0:
            raise WorkoutImportError('The FIT workout uses an unsupported secondary target.')
        cadence = {'low': message['secondary_custom_target_cadence_low'],
                   'high': message['secondary_custom_target_cadence_high']}
    kind = FIT_KINDS.get(message.get('intensity', 'active'))
    if kind is None:
        raise WorkoutImportError('The FIT workout uses an unsupported step intensity.')
    return _step(kind, duration, target, cadence, label=message.get('wkt_step_name', ''),
                 instruction=message.get('notes', ''))


def _decode_fit(data):
    decoder = Decoder(Stream.from_byte_array(bytearray(data)))
    numbers = Profile['mesg_num']
    kept = {numbers[key]: [] for key in ('FILE_ID', 'WORKOUT', 'WORKOUT_STEP')}

    def collect(number, message):
        if number in kept:
            kept[number].append(message)
            limit = MAX_STEPS if number == numbers['WORKOUT_STEP'] else 1
            if len(kept[number]) > limit:
                raise WorkoutImportError(
                    f'Workouts are limited to {MAX_STEPS} steps.' if limit == MAX_STEPS
                    else 'The FIT file must contain one workout.')
        # The SDK retains every decoded record by default. Keep only the bounded workout messages.
        for messages in decoder._messages.values():
            messages.clear()

    try:
        _, errors = decoder.read(merge_heart_rates=False, mesg_listener=collect)
    except WorkoutImportError:
        raise
    except Exception as exc:
        raise WorkoutImportError('That file isn’t a readable FIT workout.') from exc
    if errors:
        if isinstance(errors[0], WorkoutImportError):
            raise errors[0]
        raise WorkoutImportError('The FIT file is damaged or incomplete.')
    return (kept[numbers[key]] for key in ('FILE_ID', 'WORKOUT', 'WORKOUT_STEP'))


def _read_fit(data):
    files, workouts, messages = _decode_fit(data)
    if not files or files[0].get('type') != 'workout' or not workouts:
        raise WorkoutImportError('Choose a FIT workout file exported from a workout library.')
    workout = workouts[0]
    if workout.get('num_valid_steps') != len(messages):
        raise WorkoutImportError('The FIT file has an incorrect step count.')

    steps = []
    step_positions = {}
    for index, message in enumerate(messages):
        if message.get('message_index') != index:
            raise WorkoutImportError('The FIT file has missing or out-of-order steps.')
        if message['duration_type'] == 'repeat_until_steps_cmplt':
            start = step_positions.get(message['duration_step'])
            if start is None:
                raise WorkoutImportError('The FIT file has a repeat that overlaps another repeat or references a missing step.')
            steps[start:] = [{'kind': 'repeat', 'count': message['repeat_steps'], 'steps': steps[start:]}]
            # A later repeat may only use the plain steps after this block.
            step_positions.clear()
        else:
            step_positions[index] = len(steps)
            steps.append(_fit_step(message))
    return workout.get('wkt_name'), steps


def _workout_type(intensity):
    if intensity is None:
        return 'Endurance'
    for ceiling, kind in ((.55, 'Recovery'), (.75, 'Endurance'), (.87, 'Tempo'),
                          (.94, 'Sweet Spot'), (1.05, 'Threshold')):
        if intensity <= ceiling:
            return kind
    return 'VO2'


def read_workout_file(filename, data):
    """Return fields for a saved workout, or raise a rider-facing WorkoutImportError."""
    if len(data) > MAX_FILE_BYTES:
        raise WorkoutImportError('That file is larger than 1 MB.')
    path = Path(filename)
    extension = path.suffix.lower()
    try:
        if extension == '.zwo':
            name, steps = _read_zwo(data)
        elif extension == '.erg':
            name, steps = _read_course(data, 'WATTS', 'power_watts')
        elif extension == '.mrc':
            name, steps = _read_course(data, 'PERCENT', 'power_ftp')
        elif extension == '.fit':
            name, steps = _read_fit(data)
        else:
            raise WorkoutImportError('Choose a ZWO, ERG, MRC or FIT workout file.')
        structure = validate_structure({'version': VERSION, 'steps': steps})
    except WorkoutImportError:
        raise
    except StructureError as exc:
        raise WorkoutImportError(str(exc)) from exc
    except (KeyError, TypeError, ValueError, OverflowError) as exc:
        raise WorkoutImportError(f'The {extension[1:].upper()} workout has invalid or missing step data.') from exc

    minutes, intensity = summary(structure)
    name = ((name or '').strip() or path.stem)[:160]
    if '\x00' in name or any('\x00' in child[key] for step in structure['steps']
                             for child in (step['steps'] if step['kind'] == 'repeat' else [step])
                             for key in ('label', 'instruction')):
        raise WorkoutImportError('The workout contains invalid text.')
    return {'name': name, 'workout_type': _workout_type(intensity),
            'duration_minutes': minutes, 'target_intensity': intensity, 'structure': structure}
