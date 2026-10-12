"""FITWorkoutExporter: canonical workout -> FIT *Workout* file (file type
`workout`), encoded with Garmin's official Python FIT SDK (`garmin-fit-sdk`,
which includes an Encoder). This is a plan to follow, not a FIT *Activity*
(a ride recording, which is what `fit/upload/` receives).

Spec: https://developer.garmin.com/fit/file-types/workout
      https://developer.garmin.com/fit/cookbook/encoding-workout-files
Message order: File Id, Workout (num_valid_steps), Workout Step 0..n-1.
Relative targets are native (power 0-1000 = % FTP, HR 0-100 = % max HR), so the
device applies the rider's own FTP/max HR and no athlete values are needed here.
"""
from datetime import datetime, timezone

from garmin_fit_sdk import Encoder, Profile

KEY = 'fit'
EXTENSION = 'fit'
CONTENT_TYPE = 'application/vnd.ant.fit'

INTENSITY = {'warmup': 'warmup', 'work': 'active', 'recovery': 'recovery', 'rest': 'rest', 'cooldown': 'cooldown'}
POWER_WATTS_OFFSET = 1000   # absolute watts are offset by 1000 (0-1000 is reserved for % FTP)
HR_BPM_OFFSET = 100         # absolute bpm are offset by 100 (0-100 is reserved for % max HR)


def iter_steps(steps):
    for step in steps:
        yield from (step['steps'] if step['kind'] == 'repeat' else [step])


def check(workout, athlete=None):
    """Nothing is dropped: what FIT can't express exactly is reported."""
    issues = []
    for step in iter_steps(workout['steps']):
        if step['ramp']:
            target = step['target']
            unit = '% FTP' if target['type'] == 'power_ftp' else ' W'
            issues.append({'code': 'ramp_as_range', 'severity': 'warning',
                           'message': f'FIT has no ramp step: "{step["label"] or step["kind"]}" is exported '
                                      f'as a steady {target["low"]:g}–{target["high"]:g}{unit} range.'})
    return issues


def build_steps(workout):
    """The workout_step messages, in order, before binary encoding."""
    fit_steps = []
    for step in workout['steps']:
        if step['kind'] == 'repeat':
            start = len(fit_steps)
            fit_steps.extend(_step_mesg(child) for child in step['steps'])
            fit_steps.append({
                'duration_type': 'repeat_until_steps_cmplt',
                'duration_value': start,            # message_index to repeat from
                'target_type': 'open',
                'target_value': step['count'],      # number of repetitions
            })
        else:
            fit_steps.append(_step_mesg(step))
    return [{'message_index': index, **mesg} for index, mesg in enumerate(fit_steps)]


def render(workout, athlete=None, *, serial_number=None):
    encoder = Encoder()
    encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {
        'type': 'workout',
        'manufacturer': 'development',
        'product': 0,
        'serial_number': serial_number,
        'time_created': datetime.now(tz=timezone.utc),
    })
    fit_steps = build_steps(workout)
    encoder.on_mesg(Profile['mesg_num']['WORKOUT'], {
        'sport': 'cycling', 'num_valid_steps': len(fit_steps), 'wkt_name': workout['name'][:40],
    })
    for mesg in fit_steps:
        encoder.on_mesg(Profile['mesg_num']['WORKOUT_STEP'], mesg)
    return encoder.close()


def _step_mesg(step):
    mesg = {'intensity': INTENSITY[step['kind']]}
    if step['label']:
        mesg['wkt_step_name'] = step['label']
    if step.get('instruction'):
        mesg['notes'] = step['instruction']

    duration = step['duration']
    if duration['type'] == 'time':
        mesg.update(duration_type='time', duration_value=int(duration['seconds'] * 1000))    # ms
    elif duration['type'] == 'distance':
        mesg.update(duration_type='distance', duration_value=int(duration['meters'] * 100))  # cm
    else:
        mesg.update(duration_type='open')   # until the lap button is pressed

    primary = _target_fields(step['target'])
    cadence = step['cadence']
    if primary is None and cadence:
        primary = {'target_type': 'cadence', 'target_value': 0,
                   'custom_target_value_low': cadence['low'], 'custom_target_value_high': cadence['high']}
        cadence = None
    mesg.update(primary or {'target_type': 'open'})
    if cadence:
        mesg.update(secondary_target_type='cadence', secondary_target_value=0,
                    secondary_custom_target_value_low=cadence['low'],
                    secondary_custom_target_value_high=cadence['high'])
    return mesg


def _target_fields(target):
    ttype = target['type']
    if ttype == 'none':
        return None
    if ttype == 'power_zone':
        return {'target_type': 'power', 'target_value': target['zone']}
    if ttype == 'hr_zone':
        return {'target_type': 'heart_rate', 'target_value': target['zone']}
    if ttype == 'power_ftp':
        low, high, kind = round(target['low']), round(target['high']), 'power'
    elif ttype == 'power_watts':
        low, high, kind = round(target['low']) + POWER_WATTS_OFFSET, round(target['high']) + POWER_WATTS_OFFSET, 'power'
    elif ttype == 'hr_max_pct':
        low, high, kind = round(target['low']), round(target['high']), 'heart_rate'
    elif ttype == 'hr_bpm':
        low, high, kind = round(target['low']) + HR_BPM_OFFSET, round(target['high']) + HR_BPM_OFFSET, 'heart_rate'
    else:
        raise ValueError(f'Unsupported target type {ttype!r}')
    # target_value 0 = use the custom low/high range.
    return {'target_type': kind, 'target_value': 0, 'custom_target_value_low': low, 'custom_target_value_high': high}
