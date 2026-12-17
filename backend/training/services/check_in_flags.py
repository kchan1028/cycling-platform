"""Sustained changes in a rider's daily check-ins, flagged to their coach.

A change counts as sustained when the rider's last few readings of a measure
(all within the last few days) are all past a threshold. A check-in that leaves
a measure blank is skipped for that measure, so a missed reading neither starts
nor breaks a run. Resting heart rate and HRV are
compared with the rider's own usual level, the median of their earlier
check-ins; sleep and soreness use fixed thresholds. A sick or injured check-in
is flagged at once.
"""
from datetime import timedelta
from statistics import median

SUSTAINED = 3                 # readings in a row past the threshold
RECENT_DAYS = 5               # ...all within this many days, today included
BASELINE_DAYS = (6, 35)       # usual level: check-ins this many days back
BASELINE_MIN = 5              # check-ins needed for a usual level
RESTING_HR_RISE = 5           # bpm above usual
HRV_DROP = 0.15               # fraction below usual
SHORT_SLEEP_HOURS = 6
HIGH_SORENESS = 4
ILLNESS_DAYS = 2              # a sick or injured check-in this recent is flagged
RETURN_DAYS = 14              # a graded return follows a spell that ended this recently


def _values(rows, field):
    return [getattr(row, field) for row in rows if getattr(row, field) is not None]


def _sustained(rows, field, past):
    """The last SUSTAINED logged values of a field, if every one is past the threshold."""
    values = _values(rows, field)[:SUSTAINED]
    return values if len(values) == SUSTAINED and all(past(value) for value in values) else None


def check_ins_for(athlete, first, last):
    """The check-ins that judging every day from first to last needs, newest first: those days plus the
    baseline before the first."""
    since = first - timedelta(days=BASELINE_DAYS[1])
    return list(athlete.check_ins.filter(date__gt=since, date__lte=last).order_by('-date'))


def usual_level(rows, field, today):
    """The rider's usual level of a measure as known on a day: the median of their check-ins BASELINE_DAYS back,
    or None with fewer than BASELINE_MIN. rows: check-ins newest first, as from check_ins_for."""
    values = _values([row for row in rows if today - timedelta(days=BASELINE_DAYS[1]) < row.date
                      <= today - timedelta(days=BASELINE_DAYS[0])], field)
    return median(values) if len(values) >= BASELINE_MIN else None


def flags_on(rows, today):
    """Flags for the coach on a day, newest concern first, each {'kind', 'message'}. rows: check-ins newest
    first covering that day and its baseline, as from check_ins_for."""
    recent = [row for row in rows if today - timedelta(days=RECENT_DAYS) < row.date <= today]
    flags = []

    latest = recent[0] if recent else None
    if latest and latest.status != 'well' and latest.date > today - timedelta(days=ILLNESS_DAYS):
        flags.append({'kind': latest.status, 'message': f"Marked {latest.status} on {latest.date.isoformat()}."})

    usual = usual_level(rows, 'resting_hr', today)
    if usual is not None:
        values = _sustained(recent, 'resting_hr', lambda value: value >= usual + RESTING_HR_RISE)
        if values:
            flags.append({'kind': 'resting_hr', 'message': (
                f"Resting heart rate {', '.join(map(str, values))} bpm on the last {SUSTAINED} readings, "
                f"against a usual {usual:g} bpm.")})

    usual = usual_level(rows, 'hrv_ms', today)
    if usual is not None:
        values = _sustained(recent, 'hrv_ms', lambda value: value <= usual * (1 - HRV_DROP))
        if values:
            flags.append({'kind': 'hrv', 'message': (
                f"HRV {', '.join(map(str, values))} ms on the last {SUSTAINED} readings, against a usual {usual:g} ms.")})

    if _sustained(recent, 'sleep_hours', lambda value: value < SHORT_SLEEP_HOURS):
        flags.append({'kind': 'sleep', 'message': f"Under {SHORT_SLEEP_HOURS} hours' sleep on the last {SUSTAINED} readings."})

    if _sustained(recent, 'soreness', lambda value: value >= HIGH_SORENESS):
        flags.append({'kind': 'soreness', 'message': f"Soreness {HIGH_SORENESS} or higher on the last {SUSTAINED} readings."})
    return flags


def check_in_flags(athlete, today):
    """Flags for the coach, newest concern first, each {'kind', 'message'}."""
    return flags_on(check_ins_for(athlete, today, today), today)


def starts_in(rows, first, last):
    """Flags that appeared on each day from first to last, oldest first, as [(day, flag)]: raised that day and
    not the day before, so a sustained change counts once. rows: as from check_ins_for(first - 1 day, last)."""
    before = {flag['kind'] for flag in flags_on(rows, first - timedelta(days=1))}
    starts = []
    for n in range((last - first).days + 1):
        day = first + timedelta(days=n)
        flags = flags_on(rows, day)
        starts += [(day, flag) for flag in flags if flag['kind'] not in before]
        before = {flag['kind'] for flag in flags}
    return starts


def flag_starts(athlete, first, last):
    """Flags that appeared on each day from first to last, oldest first, as [(day, flag)] (see starts_in)."""
    return starts_in(check_ins_for(athlete, first - timedelta(days=1), last), first, last)


def illness(athlete, today):
    """An open pause or its 14-day return, as known on the given date."""
    check_ins = athlete.check_ins.filter(date__lte=today)
    latest = check_ins.exclude(status='well').order_by('-date').values_list('date', 'status').first()
    if latest is None:
        return None
    last, status = latest
    ended = check_ins.filter(date__gt=last, status='well').order_by('date').values_list('date', flat=True).first()
    if ended and ended <= today - timedelta(days=RETURN_DAYS):
        return None
    before = check_ins.filter(date__lt=last, status='well').order_by('-date').values_list('date', flat=True).first()
    spell = check_ins.filter(date__lte=last).exclude(status='well')
    if before:
        spell = spell.filter(date__gt=before)
    first = spell.order_by('date').values_list('date', flat=True).first()
    return {'status': status, 'first': first, 'last': last, 'ended': ended, 'days': (last - first).days + 1,
            'current': ended is None}
