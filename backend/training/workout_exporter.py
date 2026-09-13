import re
import xml.etree.ElementTree as ET
from xml.dom import minidom


def parse_workout_notes_to_steps(notes, default_intensity=0.65, default_duration=60):
    """
    Parses structured text notes into structured workout steps.
    Supports formats like:
      - 10 min Z2 55-70% FTP
      - 3 min build 70 -> 85%
      - 3x: 30 sec high cadence 105 rpm / 60 sec easy
      - 2 min easy
    """
    steps = []
    if not notes or not notes.strip():
        return steps

    lines = [line.strip() for line in notes.strip().split('\n') if line.strip()]

    for line in lines:
        # Check for repeat sets, e.g. 3x: 30 sec 110% / 60 sec 55%
        repeat_match = re.search(r'(\d+)\s*x:\s*(.*?)/(.*)', line, re.IGNORECASE)
        if repeat_match:
            reps = int(repeat_match.group(1))
            on_part = repeat_match.group(2)
            off_part = repeat_match.group(3)

            on_dur = parse_duration_to_sec(on_part) or 30
            off_dur = parse_duration_to_sec(off_part) or 60

            on_pwr = parse_power_intensity(on_part) or 1.10
            off_pwr = parse_power_intensity(off_part) or 0.55

            cadence_match = re.search(r'(\d{2,3})\s*rpm', line, re.IGNORECASE)
            cadence = int(cadence_match.group(1)) if cadence_match else None

            steps.append({
                'type': 'repeat',
                'reps': reps,
                'on_duration': on_dur,
                'off_duration': off_dur,
                'on_power': on_pwr,
                'off_power': off_pwr,
                'cadence': cadence
            })
            continue

        # Check for build / ramp, e.g. 3 min build 70 -> 85%
        ramp_match = re.search(r'(\d+)\s*(min|sec)\s*(?:build|ramp)\s*(\d+)\s*->\s*(\d+)%', line, re.IGNORECASE)
        if ramp_match:
            dur = int(ramp_match.group(1)) * (60 if ramp_match.group(2).lower() == 'min' else 1)
            p_low = float(ramp_match.group(3)) / 100.0
            p_high = float(ramp_match.group(4)) / 100.0
            steps.append({
                'type': 'ramp',
                'duration': dur,
                'power_low': p_low,
                'power_high': p_high
            })
            continue

        # Check for steady / Z2 step, e.g. 10 min Z2 55-70% FTP or 2 min easy
        dur = parse_duration_to_sec(line)
        if dur:
            pwr = parse_power_intensity(line) or default_intensity
            is_warmup = 'warmup' in line.lower()
            is_cooldown = 'cooldown' in line.lower()

            steps.append({
                'type': 'warmup' if is_warmup else ('cooldown' if is_cooldown else 'steady'),
                'duration': dur,
                'power': pwr
            })

    return steps


def parse_duration_to_sec(text):
    m_min = re.search(r'(\d+(?:\.\d+)?)\s*min', text, re.IGNORECASE)
    if m_min:
        return int(float(m_min.group(1)) * 60)
    m_sec = re.search(r'(\d+)\s*sec', text, re.IGNORECASE)
    if m_sec:
        return int(m_sec.group(1))
    return None


def parse_power_intensity(text):
    # Match range e.g. 55-70%
    m_range = re.search(r'(\d+)\s*-\s*(\d+)%', text)
    if m_range:
        avg_pct = (float(m_range.group(1)) + float(m_range.group(2))) / 2.0
        return round(avg_pct / 100.0, 2)
    # Match single e.g. 110%
    m_single = re.search(r'(\d+)%', text)
    if m_single:
        return round(float(m_single.group(1)) / 100.0, 2)
    if 'easy' in text.lower() or 'spin' in text.lower():
        return 0.55
    return None


def generate_zwo_xml(workout, ftp=250):
    """
    Generates Zwift .ZWO workout XML structure for Garmin, Wahoo, Hammerhead & Zwift import.
    """
    workout_file = ET.Element('workout_file')

    author = ET.SubElement(workout_file, 'author')
    author.text = 'SurgeIQ Lab Adaptive Coach'

    name = ET.SubElement(workout_file, 'name')
    name.text = workout.name

    description = ET.SubElement(workout_file, 'description')
    description.text = workout.notes or f"{workout.workout_type} session target intensity {int(workout.target_intensity * 100)}% FTP"

    sport_type = ET.SubElement(workout_file, 'sportType')
    sport_type.text = 'bike'

    tags = ET.SubElement(workout_file, 'tags')
    tag = ET.SubElement(tags, 'tag')
    tag.set('name', workout.workout_type)

    workout_node = ET.SubElement(workout_file, 'workout')

    parsed_steps = parse_workout_notes_to_steps(workout.notes, default_intensity=workout.target_intensity)

    if parsed_steps:
        for s in parsed_steps:
            if s['type'] == 'repeat':
                inv = ET.SubElement(workout_node, 'IntervalsT')
                inv.set('Repeat', str(s['reps']))
                inv.set('OnDuration', str(s['on_duration']))
                inv.set('OffDuration', str(s['off_duration']))
                inv.set('OnPower', str(s['on_power']))
                inv.set('OffPower', str(s['off_power']))
                if s.get('cadence'):
                    inv.set('Cadence', str(s['cadence']))
            elif s['type'] == 'ramp':
                ramp = ET.SubElement(workout_node, 'Ramp')
                ramp.set('Duration', str(s['duration']))
                ramp.set('PowerLow', str(s['power_low']))
                ramp.set('PowerHigh', str(s['power_high']))
            elif s['type'] == 'warmup':
                w = ET.SubElement(workout_node, 'Warmup')
                w.set('Duration', str(s['duration']))
                w.set('PowerLow', '0.45')
                w.set('PowerHigh', str(s['power']))
            elif s['type'] == 'cooldown':
                c = ET.SubElement(workout_node, 'Cooldown')
                c.set('Duration', str(s['duration']))
                c.set('PowerLow', str(s['power']))
                c.set('PowerHigh', '0.45')
            else:
                st = ET.SubElement(workout_node, 'SteadyState')
                st.set('Duration', str(s['duration']))
                st.set('Power', str(s['power']))
    else:
        duration_sec = workout.duration_minutes * 60
        target_pwr = workout.target_intensity

        if workout.workout_type == 'Rest' or duration_sec == 0:
            rest = ET.SubElement(workout_node, 'FreeRide')
            rest.set('Duration', '1800')
            rest.set('FlatRoad', '1')
        elif workout.workout_type in ['Sweet Spot', 'VO2', 'Threshold']:
            warmup_sec = min(900, int(duration_sec * 0.2))
            cooldown_sec = min(900, int(duration_sec * 0.2))
            main_sec = duration_sec - warmup_sec - cooldown_sec

            warmup = ET.SubElement(workout_node, 'Warmup')
            warmup.set('Duration', str(warmup_sec))
            warmup.set('PowerLow', '0.45')
            warmup.set('PowerHigh', '0.70')

            reps = 4
            on_sec = int((main_sec * 0.7) / reps)
            off_sec = int((main_sec * 0.3) / reps)

            intervals = ET.SubElement(workout_node, 'IntervalsT')
            intervals.set('Repeat', str(reps))
            intervals.set('OnDuration', str(on_sec))
            intervals.set('OffDuration', str(off_sec))
            intervals.set('OnPower', str(round(target_pwr, 2)))
            intervals.set('OffPower', '0.55')

            cooldown = ET.SubElement(workout_node, 'Cooldown')
            cooldown.set('Duration', str(cooldown_sec))
            cooldown.set('PowerLow', '0.70')
            cooldown.set('PowerHigh', '0.45')
        else:
            warmup_sec = min(600, int(duration_sec * 0.15))
            cooldown_sec = min(600, int(duration_sec * 0.15))
            steady_sec = duration_sec - warmup_sec - cooldown_sec

            warmup = ET.SubElement(workout_node, 'Warmup')
            warmup.set('Duration', str(warmup_sec))
            warmup.set('PowerLow', '0.40')
            warmup.set('PowerHigh', str(round(target_pwr, 2)))

            steady = ET.SubElement(workout_node, 'SteadyState')
            steady.set('Duration', str(steady_sec))
            steady.set('Power', str(round(target_pwr, 2)))

            cooldown = ET.SubElement(workout_node, 'Cooldown')
            cooldown.set('Duration', str(cooldown_sec))
            cooldown.set('PowerLow', str(round(target_pwr, 2)))
            cooldown.set('PowerHigh', '0.40')

    raw_xml = ET.tostring(workout_file, encoding='utf-8')
    parsed = minidom.parseString(raw_xml)
    return parsed.toprettyxml(indent="  ")


def generate_erg_text(workout, ftp=250):
    lines = [
        "[COURSE HEADER]",
        f"VERSION = 2",
        f"UNITS = ENGLISH",
        f"DESCRIPTION = {workout.notes or workout.name}",
        f"FILE NAME = {workout.name.replace(' ', '_')}",
        f"FTP = {ftp}",
        "MINUTES WATTS",
        "[COURSE DATA]"
    ]

    parsed_steps = parse_workout_notes_to_steps(workout.notes, default_intensity=workout.target_intensity)
    curr_min = 0.0

    if parsed_steps:
        for s in parsed_steps:
            if s['type'] == 'repeat':
                for _ in range(s['reps']):
                    on_m = s['on_duration'] / 60.0
                    off_m = s['off_duration'] / 60.0
                    lines.append(f"{round(curr_min, 2)}\t{int(ftp * s['on_power'])}")
                    curr_min += on_m
                    lines.append(f"{round(curr_min, 2)}\t{int(ftp * s['off_power'])}")
                    curr_min += off_m
            elif s['type'] == 'ramp':
                dur_m = s['duration'] / 60.0
                lines.append(f"{round(curr_min, 2)}\t{int(ftp * s['power_low'])}")
                curr_min += dur_m
                lines.append(f"{round(curr_min, 2)}\t{int(ftp * s['power_high'])}")
            else:
                dur_m = s['duration'] / 60.0
                w = int(ftp * s['power'])
                lines.append(f"{round(curr_min, 2)}\t{w}")
                curr_min += dur_m
                lines.append(f"{round(curr_min, 2)}\t{w}")
    else:
        target_watts = int(ftp * workout.target_intensity)
        duration_min = workout.duration_minutes
        if duration_min == 0:
            lines.append("0.0\t0")
            lines.append("30.0\t0")
        else:
            lines.append(f"0.0\t{int(ftp * 0.50)}")
            lines.append(f"10.0\t{int(ftp * 0.70)}")
            lines.append(f"10.0\t{target_watts}")
            lines.append(f"{max(10.0, duration_min - 10.0)}\t{target_watts}")
            lines.append(f"{duration_min}.0\t{int(ftp * 0.50)}")

    lines.append("[END COURSE DATA]")
    return "\n".join(lines)


def generate_device_json(workout, ftp=250):
    parsed_steps = parse_workout_notes_to_steps(workout.notes, default_intensity=workout.target_intensity)
    steps_json = []

    if parsed_steps:
        for s in parsed_steps:
            if s['type'] == 'repeat':
                steps_json.append({
                    "stepType": "REPEAT",
                    "numberOfIterations": s['reps'],
                    "onStep": {
                        "durationSeconds": s['on_duration'],
                        "targetPowerPercentFtp": int(s['on_power'] * 100),
                        "targetPowerWatts": int(ftp * s['on_power']),
                        "targetCadenceRpm": s.get('cadence')
                    },
                    "offStep": {
                        "durationSeconds": s['off_duration'],
                        "targetPowerPercentFtp": int(s['off_power'] * 100),
                        "targetPowerWatts": int(ftp * s['off_power'])
                    }
                })
            elif s['type'] == 'ramp':
                steps_json.append({
                    "stepType": "RAMP",
                    "durationSeconds": s['duration'],
                    "startPowerPercentFtp": int(s['power_low'] * 100),
                    "endPowerPercentFtp": int(s['power_high'] * 100)
                })
            else:
                steps_json.append({
                    "stepType": "INTERVAL",
                    "durationSeconds": s['duration'],
                    "targetPowerPercentFtp": int(s['power'] * 100),
                    "targetPowerWatts": int(ftp * s['power'])
                })
    else:
        duration_sec = workout.duration_minutes * 60
        target_watts = int(ftp * workout.target_intensity)
        steps_json = [
            {
                "stepType": "WARMUP",
                "durationSeconds": min(600, int(duration_sec * 0.15)),
                "targetType": "POWER_ZONE",
                "targetPowerLowWatts": int(ftp * 0.45),
                "targetPowerHighWatts": int(ftp * 0.70)
            },
            {
                "stepType": "INTERVAL",
                "durationSeconds": max(300, duration_sec - min(1200, int(duration_sec * 0.3))),
                "targetType": "POWER_WATTS",
                "targetPowerWatts": target_watts,
                "targetPowerPercentFtp": int(workout.target_intensity * 100)
            },
            {
                "stepType": "COOLDOWN",
                "durationSeconds": min(600, int(duration_sec * 0.15)),
                "targetType": "POWER_ZONE",
                "targetPowerLowWatts": int(ftp * 0.65),
                "targetPowerHighWatts": int(ftp * 0.45)
            }
        ]

    return {
        "workoutName": workout.name,
        "description": workout.notes or f"SurgeIQ Lab Workout - {workout.workout_type}",
        "sport": "CYCLING",
        "estimatedDurationSeconds": workout.duration_minutes * 60,
        "targetFtp": ftp,
        "steps": steps_json
    }
