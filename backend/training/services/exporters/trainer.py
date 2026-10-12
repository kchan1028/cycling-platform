"""Smart-trainer app files (.zwo for Zwift, .erg for ERG-mode apps) rendered
from the same canonical workout as FIT. Both are time/power only, so HR targets
and distance/open durations are reported as unsupported instead of dropped.
Watts are only computed here, at export time, from the athlete's confirmed FTP.
"""
import xml.etree.ElementTree as ET
from xml.dom import minidom

from .fit import iter_steps


def _issue(code, message, severity='blocking'):
    return {'code': code, 'message': message, 'severity': severity}


def _ftp(athlete):
    """The athlete's FTP only if they've confirmed their performance data;
    the model's default value is never used as if it were real."""
    return athlete.ftp if athlete and athlete.performance_data_confirmed and athlete.ftp else None


FTP_REQUIRED = _issue('ftp_required', 'FTP required: this export needs watts. Add and confirm your FTP in '
                                      'your profile before exporting.')


def _common_issues(workout, label, *, needs_ftp_for_watts, athlete):
    issues, warned_range = [], False
    for step in iter_steps(workout['steps']):
        name = step['label'] or step['kind']
        target = step['target']
        if step['duration']['type'] != 'time':
            issues.append(_issue('unsupported_duration', f'{label} files only support timed steps; "{name}" '
                                                         f'uses a {step["duration"]["type"]} duration.'))
        if target['type'] in ('hr_bpm', 'hr_max_pct', 'hr_zone', 'power_zone'):
            issues.append(_issue('unsupported_target', f'{label} files only support power targets; "{name}" '
                                                       f'uses a {target["type"].replace("_", " ")} target.'))
        if target['type'] == 'power_watts' and needs_ftp_for_watts and not _ftp(athlete):
            issues.append(FTP_REQUIRED)
        if target['type'] in ('power_ftp', 'power_watts') and not step['ramp'] \
                and target['low'] != target['high'] and not warned_range:
            warned_range = True
            issues.append(_issue('range_as_midpoint', f'{label} files hold a single power per step: ranges are '
                                                      'exported at their midpoint ("below X" at X).', 'warning'))
    return _dedupe(issues)


def _dedupe(issues):
    seen, result = set(), []
    for issue in issues:
        if issue['message'] not in seen:
            seen.add(issue['message'])
            result.append(issue)
    return result


def _fraction(target, ftp):
    """Power as a fraction of FTP (range midpoint; below-X at X)."""
    def pct(value):
        return value if target['type'] == 'power_ftp' else value / ftp * 100
    low, high = pct(target['low']), pct(target['high'])
    mid = high if target['low'] == 0 else (low + high) / 2
    return round(mid / 100, 3)


class Zwo:
    key, extension, content_type = 'zwo', 'zwo', 'application/xml'

    @staticmethod
    def check(workout, athlete):
        return _common_issues(workout, 'Zwift (.zwo)', needs_ftp_for_watts=True, athlete=athlete)

    @staticmethod
    def render(workout, athlete, **_):
        ftp = _ftp(athlete)
        root = ET.Element('workout_file')
        ET.SubElement(root, 'author').text = 'SurgeIQ Lab'
        ET.SubElement(root, 'name').text = workout['name']
        ET.SubElement(root, 'description').text = workout['description']
        ET.SubElement(root, 'sportType').text = 'bike'
        body = ET.SubElement(root, 'workout')

        def emit(step):
            seconds = str(step['duration']['seconds'])
            target = step['target']
            if target['type'] == 'none':
                el = ET.SubElement(body, 'FreeRide', Duration=seconds)
            elif step['ramp']:
                tag = {'warmup': 'Warmup', 'cooldown': 'Cooldown'}.get(step['kind'], 'Ramp')
                lo = _fraction({**target, 'high': target['low']}, ftp)
                hi = _fraction({**target, 'low': target['high']}, ftp)
                el = ET.SubElement(body, tag, Duration=seconds, PowerLow=str(lo), PowerHigh=str(hi))
            else:
                el = ET.SubElement(body, 'SteadyState', Duration=seconds, Power=str(_fraction(target, ftp)))
            if step['cadence']:
                el.set('Cadence', str(step['cadence']['low']))
            if step.get('instruction'):
                ET.SubElement(el, 'textevent', timeoffset='0', message=step['instruction'])

        for step in workout['steps']:
            if step['kind'] == 'repeat':
                children = step['steps']
                simple_pair = (len(children) == 2 and all(c['target']['type'] in ('power_ftp', 'power_watts')
                                                          and not c['ramp'] for c in children))
                if simple_pair:
                    on, off = children
                    el = ET.SubElement(body, 'IntervalsT', Repeat=str(step['count']),
                                       OnDuration=str(on['duration']['seconds']),
                                       OffDuration=str(off['duration']['seconds']),
                                       OnPower=str(_fraction(on['target'], ftp)),
                                       OffPower=str(_fraction(off['target'], ftp)))
                    if on['cadence']:
                        el.set('Cadence', str(on['cadence']['low']))
                else:
                    # .zwo has no general repeat block; repeat the children in order.
                    for _ in range(step['count']):
                        for child in children:
                            emit(child)
            else:
                emit(step)
        return minidom.parseString(ET.tostring(root, encoding='utf-8')).toprettyxml(indent='  ').encode()


class Erg:
    key, extension, content_type = 'erg', 'erg', 'text/plain'

    @staticmethod
    def check(workout, athlete):
        issues = _common_issues(workout, 'ERG', needs_ftp_for_watts=False, athlete=athlete)
        if any(s['target']['type'] == 'none' for s in iter_steps(workout['steps'])):
            issues.append(_issue('unsupported_target', 'ERG files need a power target on every step.'))
        if not _ftp(athlete):
            issues.append(FTP_REQUIRED)
        return _dedupe(issues)

    @staticmethod
    def render(workout, athlete, **_):
        ftp = _ftp(athlete)
        lines = ['[COURSE HEADER]', 'VERSION = 2', 'UNITS = ENGLISH',
                 f'DESCRIPTION = {workout["description"] or workout["name"]}',
                 f'FILE NAME = {workout["name"].replace(" ", "_")}', f'FTP = {ftp}',
                 'MINUTES WATTS', '[COURSE DATA]']
        minute = 0.0

        def emit(step):
            nonlocal minute
            target = step['target']
            if step['ramp']:
                start = round(ftp * _fraction({**target, 'high': target['low']}, ftp))
                end = round(ftp * _fraction({**target, 'low': target['high']}, ftp))
            else:
                start = end = round(ftp * _fraction(target, ftp))
            lines.append(f'{round(minute, 2)}\t{start}')
            minute += step['duration']['seconds'] / 60
            lines.append(f'{round(minute, 2)}\t{end}')

        for step in workout['steps']:
            for _ in range(step['count'] if step['kind'] == 'repeat' else 1):
                for child in (step['steps'] if step['kind'] == 'repeat' else [step]):
                    emit(child)
        lines.append('[END COURSE DATA]')
        return '\n'.join(lines).encode()
