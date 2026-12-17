"""Time in target from a ride's interval analysis, kept on the planned workout it completed, so the calendars can
show how closely the intervals were held without fetching the recording again. Saved whenever the ride page
builds the analysis from the ride's own recording, with the workout start the rider sees."""
import hashlib
import json

from django.db import transaction
from django.utils import timezone

from training.models import Workout

from .ride_zones import heart_rate_zones, ride_ftp
from .sensor_corrections import correction_revision, recording_key

METRICS = ('power', 'heart_rate')   # power when the plan targets it; heart rate otherwise


def summarize(intervals):
    """{metric, within_seconds, targeted_seconds, intervals} over the intervals with recorded time against a
    target, for the first metric that has any; None when none does."""
    for metric in METRICS:
        rows = [interval['target_time'][metric] for interval in intervals
                if 'within_seconds' in (interval.get('target_time') or {}).get(metric, {})]
        targeted = sum(row['below_seconds'] + row['within_seconds'] + row['above_seconds'] for row in rows)
        if targeted > 0:
            return {'metric': metric, 'within_seconds': round(sum(row['within_seconds'] for row in rows)),
                    'targeted_seconds': round(targeted), 'intervals': len(rows)}
    return None


def _work_targets(intervals):
    work = [interval for interval in intervals if (interval.get('step') or {}).get('kind') == 'work']
    results = {}
    for metric in METRICS:
        targeted = [interval for interval in work if metric in (interval.get('target_bands') or {})]
        planned = sum(interval['step']['duration']['seconds'] for interval in targeted)
        recorded = [interval['target_time'][metric] for interval in targeted
                    if 'within_seconds' in interval['target_time'][metric]]
        if recorded:
            results[metric] = {
                'planned_seconds': planned,
                **{key: sum(row[key] for row in recorded)
                   for key in ('below_seconds', 'within_seconds', 'above_seconds')},
            }
    return results


def work_target(workout, metric):
    """Return work-step time against target with sufficient ride coverage."""
    result = workout.interval_result or {}
    row = (result.get('work_targets') or {}).get(metric)
    if not row:
        return None
    recorded = row['below_seconds'] + row['within_seconds'] + row['above_seconds']
    if recorded < max(60, .75 * row['planned_seconds']) or not current(workout):
        return None
    ride = workout.completed_activity
    if metric == 'power' and result.get('source') != 'fit' and not (
            ride.source == 'strava' and ride.avg_power_source == ride.PowerSource.MEASURED):
        return None
    return {**row, 'targeted_seconds': recorded}


def held_work_target(workout):
    """(metric, work_target row) for the first metric with usable work-step time against target: power when the
    plan targets it, heart rate otherwise. None when neither has enough."""
    for metric in METRICS:
        row = work_target(workout, metric)
        if row is not None:
            return metric, row
    return None


def below_work_target(workout):
    """Identify usable power or HR work steps with at least 60% of their time below target."""
    held = held_work_target(workout)
    if held is None:
        return None
    metric, row = held
    share = row['below_seconds'] / row['targeted_seconds']
    return (metric, round(share * 100)) if share >= .60 else None


def _recording(ride, source):
    return recording_key(ride) if source == 'strava' else f'fit:{ride.source_file_sha256}'


def fingerprint(workout, ride, source):
    """What the analysis depended on: the workout's steps, the recording and its sensor exclusions, and the FTP and
    heart-rate zones its targets were read with. A change to any of them makes a saved result stale."""
    key = _recording(ride, source)
    basis = [workout.structure, key, correction_revision(ride, key), ride_ftp(ride.athlete, ride.started_at)[0],
             heart_rate_zones(ride.athlete, ride.started_at)]
    return hashlib.sha256(json.dumps(basis, sort_keys=True, default=str).encode()).hexdigest()[:16]


def save(workout, ride, intervals, source, start_seconds, consent_at, started_at):
    """Keeps the analysis on the workout (one with no time against a target replaces an older result), only
    while this ride is still the one that completed it, the training data consent it was read under still holds,
    and no analysis started later has been saved already (`started_at`: when this one began)."""
    summary = summarize(intervals)
    # With no targeted time the result holds only its ride and start time: nothing to judge, but an older
    # analysis finishing later still can't put its result back.
    result = {'ride_id': ride.id, 'started_at': started_at.isoformat()}
    if summary:
        result.update(summary, source=source, start_seconds=start_seconds, fingerprint=fingerprint(workout, ride, source), work_targets=_work_targets(intervals))
    with transaction.atomic():
        locked = (Workout.objects.select_for_update()
                  .filter(pk=workout.pk, completed_activity=ride, athlete__health_data_consent_at=consent_at).first())
        if consent_at is None or locked is None:
            return
        previous = (locked.interval_result or {}).get('started_at')
        if previous and previous > started_at.isoformat():
            return   # a later analysis (another start, say) already saved its result
        Workout.objects.filter(pk=locked.pk).update(interval_result=result)


def current(workout):
    """The saved result while it still describes the workout's completed ride as it is now (same ride, steps,
    recording, sensor exclusions, FTP and zones), else None: the ride page saves a fresh one when opened."""
    result = workout.interval_result
    ride = workout.completed_activity
    if not result or 'targeted_seconds' not in result or ride is None or result.get('ride_id') != ride.id:
        return None
    return result if result.get('fingerprint') == fingerprint(workout, ride, result.get('source')) else None
