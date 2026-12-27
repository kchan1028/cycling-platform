"""Save analytics produced from the same recording and correction revision."""
from bisect import bisect_left, bisect_right

from django.db import transaction
from django.utils import timezone

from training.models import Activity, Athlete

from . import interval_results
from .interval_analysis import IntervalAnalysisError

from .best_efforts import MAX_SAMPLE_GAP, pause_check
from .recorded_intervals import summarize_samples
from .ride_zones import heart_rate_record_current, w_prime_record
from .sensor_corrections import canonical_recording, correction_revision, recording_key


@transaction.atomic
def save_corrected_analysis(ride, analysis, zone_records):
    key, revision, samples, pauses, efforts = analysis
    athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
    locked = Activity.objects.select_for_update().filter(pk=ride.pk).first()
    if (athlete is None or locked is None or athlete.health_data_consent_at != ride.athlete.health_data_consent_at
            or key.startswith('strava:') and key != recording_key(locked)
            or correction_revision(locked, key) != revision):
        return False
    state = locked.sensor_corrections[key]
    if canonical_recording(locked, key):
        sensors = sorted({entry['sensor'] for entry in state['exclusions']})
        if sensors:
            efforts['corrected_sensors'] = sensors
        zones = {name: record for name, record in zone_records.items()
                 if record and (not name.endswith('_zones') or sum(record['seconds']))}
        if 'heart_rate_zones' in zones and not heart_rate_record_current(athlete, ride.started_at, zones['heart_rate_zones']):
            zones.pop('heart_rate_zones')
        locked.best_efforts = {**efforts, **zones,
                               'zones_refreshed': True, 'after_kj_unavailable': 'after_kj' not in efforts}
    intervals = locked.recorded_intervals.filter(sensor_revision__lt=revision)
    if key.startswith('strava:'):
        intervals = intervals.filter(source='strava')
    else:
        intervals = intervals.filter(source='fit', fit_sha256=key.removeprefix('fit:'))
    changes = []
    seconds = [second for second, _ in samples]
    paused = pause_check(pauses)
    for interval in intervals:
        first = bisect_left(seconds, interval.start_seconds - MAX_SAMPLE_GAP)
        last = bisect_right(seconds, interval.end_seconds + MAX_SAMPLE_GAP)
        interval.metrics = summarize_samples(samples[first:last], paused, interval.start_seconds, interval.end_seconds)
        interval.sensor_revision = revision
        changes.append(interval)
    intervals.bulk_update(changes, ['metrics', 'sensor_revision'])
    state['analysed_revision'] = revision
    locked.save(update_fields=['sensor_corrections', 'best_efforts'])
    return True


def refresh_corrected_strava(ride):
    """Let the existing effort queue refresh a corrected Strava recording."""
    from .ride_timeline import build_timeline

    workout = interval_results.matched_workout(ride)
    consent_at, began = ride.athlete.health_data_consent_at, timezone.now()
    # The start the ride page saved for this ride is kept; otherwise (or when the recording now ends before it) it is
    # found from the power again.
    start = interval_results.kept_start(workout, ride) if workout else None
    try:
        timeline = build_timeline(ride, workout, None, start)
    except IntervalAnalysisError:
        if start is None:
            raise
        timeline = build_timeline(ride, workout)
    zones = timeline['time_in_zones']
    records = {
        'power_zones': zones['power'].get('record'),
        'heart_rate_zones': (zones.get('heart_rate') or {}).get('record'),
        'w_prime_low': w_prime_record(timeline.get('w_prime_balance')),
        'repeatability': timeline.get('_repeatability'),
        'power_at_heart_rate': timeline.get('_power_at_heart_rate'),
        'ride_conditions': timeline.get('_ride_conditions'),
        'pedalling': timeline.get('_pedalling'),
        'drag_runs': timeline.get('_drag_runs'),
    }
    analysis = timeline.get('_correction_analysis')
    saved = bool(analysis and save_corrected_analysis(ride, analysis, records))
    if saved and workout is not None:
        # The time in target from the corrected recording, as the ride page would save it.
        interval_results.save(workout, ride, timeline['intervals'], 'strava', timeline['workout_start_seconds'],
                              consent_at, began, timeline['workout_start_source'])
    return saved
