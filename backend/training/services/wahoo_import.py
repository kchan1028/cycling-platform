"""Import recent completed Wahoo cycling summaries without downloading FIT files."""
from math import isfinite

from django.db import transaction
from django.utils.dateparse import parse_datetime
from django.utils.timezone import is_aware

from training.models import Activity, Athlete
from . import wahoo
from .activity_matching import nearby_ride
from .strava import calculate_training_load

PAGE_SIZE = 30
MAX_PAGES = 3
# https://cloud-api.wahooligan.com/#workout-types (cycling plus FE_BIKE).
RIDE_TYPES = dict.fromkeys((0, 11, 13, 14, 15, 16, 64, 70), 'Ride') | dict.fromkeys((12, 21, 49, 61, 68), 'VirtualRide')


class WahooImportConsentRequired(wahoo.WahooError):
    pass


def _number(value):
    if isinstance(value, bool):
        return None
    try:
        result = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return result if isfinite(result) and 0 <= result <= 1_000_000_000 else None


def _summary(record):
    if not isinstance(record, dict):
        return None
    workout_id, workout_type = record.get('id'), record.get('workout_type_id')
    if type(workout_id) is not int or not 0 < workout_id < 2**63 or type(workout_type) is not int:
        return None
    sport = RIDE_TYPES.get(workout_type)
    summary = record.get('workout_summary')
    if not sport or not isinstance(summary, dict) or not isinstance(record.get('starts'), str):
        return None
    try:
        started = parse_datetime(record['starts'])
    except (ValueError, OverflowError):
        return None
    active = _number(summary.get('duration_active_accum'))
    if active is None:
        active = _number(summary.get('duration_total_accum'))
    if not started or not is_aware(started) or active is None or not 0 < round(active) < 2**31:
        return None
    name = summary.get('name') or record.get('name')
    label = name.strip()[:255] if isinstance(name, str) else ''
    context = {field: summary[field] for field in ('manual', 'edited') if type(summary.get(field)) is bool}
    app = summary.get('fitness_app_id')
    if type(app) is int and 0 < app < 2**31:
        context['fitness_app_id'] = app
    return {
        'wahoo_activity_id': workout_id,
        'source': 'wahoo',
        'import_context': context,
        'name': label or 'Wahoo ride',
        'sport_type': sport,
        'started_at': started,
        'duration_seconds': round(active),
        'distance_km': round((_number(summary.get('distance_accum')) or 0) / 1000, 2),
        'avg_power': _number(summary.get('power_avg')),
        'normalized_power': _number(summary.get('power_bike_np_last')),
        'avg_hr': _number(summary.get('heart_rate_avg')),
        'avg_cadence': _number(summary.get('cadence_avg')),
        'elevation_m': _number(summary.get('ascent_accum')),
        'training_load': _number(summary.get('power_bike_tss_last')),
    }


def sync_recent(athlete):
    if not athlete.has_health_consent:
        raise WahooImportConsentRequired('Turn on consent for training and heart-rate data in Profile before importing rides.')
    token = wahoo.valid_token(athlete)
    recent = []
    try:
        for page in range(1, MAX_PAGES + 1):
            data = wahoo._call('GET', wahoo.WORKOUTS_URL, token, params={'page': page, 'per_page': PAGE_SIZE})
            if not isinstance(data, dict) or not isinstance(data.get('workouts'), list):
                raise wahoo.WahooError('Wahoo sent an unreadable workout list.')
            workouts = data['workouts']
            recent.extend(workouts)
            total = data.get('total')
            if len(workouts) < PAGE_SIZE or (isinstance(total, int) and page * PAGE_SIZE >= total):
                break
    except wahoo.WahooAuthLost:
        wahoo._disconnect_if_current(athlete, token)
        raise
    return _save_recent(athlete, recent)


@transaction.atomic
def _save_recent(athlete, records):
    locked = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
    if not locked or locked.wahoo_user_id != athlete.wahoo_user_id or not wahoo.is_connected(locked):
        raise wahoo.WahooAuthLost('The Wahoo connection changed. Connect again and retry.')
    if not locked.has_health_consent:
        raise WahooImportConsentRequired('Turn on consent for training and heart-rate data in Profile before importing rides.')
    imported = duplicates = 0
    for record in records:
        ride = _summary(record)
        if ride is None:
            continue
        existing = Activity.objects.filter(wahoo_activity_id=ride['wahoo_activity_id']).first()
        if existing:
            if existing.athlete_id == locked.pk and existing.source == 'wahoo' and ride['import_context']:
                context = {**existing.import_context, **ride['import_context']}
                if context != existing.import_context:
                    existing.import_context = context
                    existing.save(update_fields=['import_context'])
            duplicates += 1
            continue
        if nearby_ride(locked.activities.exclude(source='wahoo'), ride['started_at'], ride['sport_type']):
            duplicates += 1
            continue
        if ride['training_load'] is None:
            ride['training_load'] = calculate_training_load(
                ride['duration_seconds'], ride['avg_power'], ride['normalized_power'], ftp=locked.ftp,
            )
        Activity.objects.create(athlete=locked, **ride)
        imported += 1
    return {'imported': imported, 'duplicates': duplicates}
