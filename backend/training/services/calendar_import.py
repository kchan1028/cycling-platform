"""Read dated workout rows from a calendar CSV."""
import csv
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from io import StringIO

MAX_CALENDAR_BYTES = 1024 * 1024
MAX_CALENDAR_ROWS = 1000

CSV_COLUMNS = ('scheduled_date', 'name', 'workout_type', 'duration_minutes')
TRAININGPEAKS_COLUMNS = ('workoutday', 'title', 'workouttype', 'plannedduration')


class CalendarImportError(ValueError):
    """An upload or row error safe to show to the rider."""


def _date(value, trainingpeaks):
    try:
        if len(value) == 10 and value[4] == '-':
            return date.fromisoformat(value)
        if trainingpeaks:
            return datetime.strptime(value, '%m/%d/%Y').date()
    except ValueError:
        pass
    if trainingpeaks:
        raise CalendarImportError('Use a workout date in YYYY-MM-DD or M/D/YYYY.')
    raise CalendarImportError('Use a workout date in YYYY-MM-DD.')


def _number(value, label, minimum, maximum):
    try:
        number = Decimal(value)
        if number.is_finite() and minimum <= number <= maximum:
            return number
    except InvalidOperation:
        pass
    raise CalendarImportError(f'{label} must be a number between {minimum} and {maximum}.')


def _workout(row, trainingpeaks):
    columns = TRAININGPEAKS_COLUMNS if trainingpeaks else CSV_COLUMNS
    day, name, workout_type, duration = (row[key] for key in columns)
    if not name or len(name) > 160:
        raise CalendarImportError('Enter a workout name of 1 to 160 characters.')
    if not workout_type or len(workout_type) > 80:
        raise CalendarImportError('Enter a workout type of 1 to 80 characters.')

    if workout_type.casefold() in ('rest', 'day off'):
        workout_type = 'Rest'
    if workout_type.casefold() == 'strength':
        workout_type = 'Strength'
    if trainingpeaks:
        if workout_type.casefold() in ('bike', 'cycling', 'mtb'):
            workout_type = 'Ride'
        elif workout_type not in ('Rest', 'Strength'):
            raise CalendarImportError('This TrainingPeaks row is not a bike, strength, or rest session.')
        if not duration and workout_type != 'Rest':
            raise CalendarImportError('This row has no planned duration.')
        hours = _number(duration or '0', 'Planned hours', 0, 24)
        minutes = int((hours * 60).to_integral_value(rounding=ROUND_HALF_UP))
    else:
        minutes = _number(duration, 'Duration in minutes', 0, 1440)
        if minutes != int(minutes):
            raise CalendarImportError('Use whole minutes for duration.')
        minutes = int(minutes)
    if minutes == 0 and workout_type != 'Rest':
        raise CalendarImportError('A workout needs at least one planned minute.')

    notes = row.get('workoutdescription' if trainingpeaks else 'notes', '')
    intensity = row.get('target_intensity', '') if not trainingpeaks else ''
    return {
        'scheduled_date': _date(day, trainingpeaks),
        'name': name,
        'workout_type': workout_type,
        'duration_minutes': minutes,
        'target_intensity': float(_number(intensity or '0.65', 'Target intensity', 0, 10)),
        'notes': notes,
    }


def read_calendar_csv(data):
    """Return valid (line, fields) pairs and skipped rows. Reject malformed files before writing."""
    if len(data) > MAX_CALENDAR_BYTES:
        raise CalendarImportError('The calendar file is larger than 1 MB.')
    try:
        contents = data.decode('utf-8-sig')
    except UnicodeError as exc:
        raise CalendarImportError('Save the calendar as a UTF-8 CSV file.') from exc
    if '\x00' in contents:
        raise CalendarImportError('The calendar file contains invalid text.')

    reader = csv.reader(StringIO(contents, newline=''), strict=True)
    try:
        headers = [header.strip().casefold() for header in next(reader, [])]
        trainingpeaks = set(TRAININGPEAKS_COLUMNS).issubset(headers)
        if not trainingpeaks and not set(CSV_COLUMNS).issubset(headers):
            raise CalendarImportError('Use a TrainingPeaks Workout Summary CSV or the calendar CSV columns shown.')
        if len(headers) != len(set(headers)):
            raise CalendarImportError('The calendar CSV has duplicate column headers.')

        workouts, skipped = [], []
        while True:
            line = reader.line_num + 1
            values = next(reader, None)
            if values is None:
                break
            if not any(value.strip() for value in values):
                continue
            if len(workouts) + len(skipped) >= MAX_CALENDAR_ROWS:
                raise CalendarImportError(f'Import up to {MAX_CALENDAR_ROWS:,} calendar rows at a time.')
            try:
                if len(values) != len(headers):
                    raise CalendarImportError('The row has a different number of columns from the header.')
                row = dict(zip(headers, (value.strip() for value in values)))
                workouts.append((line, _workout(row, trainingpeaks)))
            except CalendarImportError as exc:
                skipped.append({'row': line, 'reason': str(exc)})
    except csv.Error as exc:
        raise CalendarImportError(f'The calendar CSV could not be read near row {reader.line_num}.') from exc
    if not workouts and not skipped:
        raise CalendarImportError('The calendar file has no workout rows.')
    return workouts, skipped
