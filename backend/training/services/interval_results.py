"""Time in target from a ride's interval analysis, kept on the planned workout it completed, so the calendars, block
review and Lab can show how closely the intervals were held without fetching the recording again. Saved whenever the
ride page builds the analysis from the ride's own recording, with the workout start the rider sees, and (`refresh`)
whenever the ride is analysed from Strava or a kept FIT file: by the analysis queue, after a manual workout match and
by the backfill. One comparison (`compare`) serves all of them."""
import hashlib
import json

from django.db import transaction
from django.utils import timezone

from training.models import Workout

from .best_efforts import pause_intervals
from .fit_import import FitImportError
from .interval_analysis import (
    METRICS as SAMPLE_METRICS, IntervalAnalysisError, _append_sample, _Comparison, _timed_steps, read_fit_samples,
    read_strava_samples,
)
from .ride_zones import heart_rate_zones, ride_ftp
from .sensor_corrections import MAX_ELAPSED, correction_revision, recording_key
from .workout_start import find_workout_start

METRICS = ('power', 'heart_rate')   # power when the plan targets it; heart rate otherwise
# A workout's work steps count only with this share of their planned time recorded against a target, and at least
# this many seconds.
MIN_WORK_COVERAGE = .75
MIN_WORK_SECONDS = 60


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
    if recorded < max(MIN_WORK_SECONDS, MIN_WORK_COVERAGE * row['planned_seconds']) or not current(workout):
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


def save(workout, ride, intervals, source, start_seconds, consent_at, started_at, start_source=None):
    """Keeps the analysis on the workout (one with no time against a target replaces an older result), only
    while this ride is still the one that completed it, the training data consent it was read under still holds,
    and no analysis started later has been saved already (`started_at`: when this one began). `start_source`:
    how the start was set (compare's workout_start_source); a 'manual' one, from the ride page (the start the rider
    set or kept), is kept by a later analysis of the same ride."""
    summary = summarize(intervals)
    # With no targeted time the result holds no times: nothing to judge, but it still says which analysis it came
    # from, so it isn't worked out again until that changes, and an older analysis finishing later can't put its
    # result back.
    result = {'ride_id': ride.id, 'started_at': started_at.isoformat(), 'source': source,
              'fingerprint': fingerprint(workout, ride, source), 'start_seconds': start_seconds,
              'start_source': start_source}
    if summary:
        result.update(summary, work_targets=_work_targets(intervals))
    with transaction.atomic():
        locked = (Workout.objects.select_for_update()
                  .filter(pk=workout.pk, completed_activity=ride, athlete__health_data_consent_at=consent_at).first())
        if consent_at is None or locked is None:
            return
        previous = (locked.interval_result or {}).get('started_at')
        if previous and previous > started_at.isoformat():
            return   # a later analysis (another start, say) already saved its result
        Workout.objects.filter(pk=locked.pk).update(interval_result=result)


def up_to_date(workout):
    """Whether the saved result, with or without time against a target, was worked out from the workout's completed
    ride as it is now (same ride, steps, recording, sensor exclusions, FTP and zones)."""
    result = workout.interval_result
    ride = workout.completed_activity
    if not result or ride is None or result.get('ride_id') != ride.id or 'fingerprint' not in result:
        return False
    return result['fingerprint'] == fingerprint(workout, ride, result.get('source'))


def current(workout):
    """The saved result with time against a target while it is up to date, else None: the next analysis of the
    ride (the queue, the backfill or its ride page) saves a fresh one."""
    result = workout.interval_result
    return result if result and 'targeted_seconds' in result and up_to_date(workout) else None


def matched_workout(ride):
    """The planned workout the ride completed, as the ride page compares it."""
    return ride.planned_workouts.filter(athlete_id=ride.athlete_id, is_draft=False).order_by('pk').first()


def kept_start(workout, ride):
    """The workout start the ride page last saved for this ride, which a fresh analysis keeps; None lets it find
    the start again. A result saved before starts were labelled came only from the ride page, so its start is kept
    too."""
    result = workout.interval_result or {}
    if result.get('ride_id') == ride.id and result.get('start_source', 'manual') == 'manual':
        return result.get('start_seconds')
    return None


def compare(ride, steps, samples, complete_samples, pauses, elapsed, start=None, *, strava):
    """The interval comparison the ride page shows, and where the workout started in the ride: {intervals,
    workout_start_seconds, workout_start_source, workout_start_found}. `samples`: (second, values) with power,
    heart rate and cadence first; `complete_samples` adds a FIT session's closing reading. `start`: the rider's
    ('manual'); None finds it from a Strava ride's power ('found' or 'not_found') and starts a FIT ride, or a
    ride without timed steps, at its beginning ('ride_start')."""
    found = None
    if start is not None:
        source = 'manual'
    elif steps and strava:
        found = find_workout_start(ride, steps, [(second, values[0]) for second, values in samples], elapsed)
        source = 'found' if found else 'not_found'
        start = found['start_seconds'] if found else 0
    else:
        source, start = 'ride_start', 0
    if start >= elapsed:
        raise IntervalAnalysisError('Choose a workout start before the recording ends.')
    intervals = []
    if steps:
        comparison = _Comparison(steps, start)
        for second, values in samples:
            comparison.add(second, dict(zip(SAMPLE_METRICS, values)))
        # Targets are shown only for what the recording has.
        recorded = {metric for index, metric in enumerate(SAMPLE_METRICS)
                    if any(values[index] is not None for _, values in samples)}
        intervals = comparison.with_target_time(ride, complete_samples, pauses, elapsed, require_samples=False,
                                                visible_metrics=recorded)
    return {'intervals': intervals, 'workout_start_seconds': start, 'workout_start_source': source,
            'workout_start_found': found}


def _strava_samples(ride, streams):
    samples, timer_events = [], []

    def add(second, record):
        if 0 <= second <= MAX_ELAPSED:
            _append_sample(samples, second, record)
            if 'moving' in record:
                timer_events.append((second, record['moving'] is False))

    read_strava_samples(ride, add, extra_metrics={'moving': 'moving'}, streams=streams)
    return samples, samples, pause_intervals(timer_events), max(1, max((second for second, _ in samples), default=0))


def _fit_samples(ride, data):
    samples, session_end, timer_events = [], [], []

    def add(second, record):
        if 0 <= second <= MAX_ELAPSED:
            _append_sample(samples, second, record)

    elapsed = min(read_fit_samples(ride, data, add, lambda second, stopped: timer_events.append((second, stopped)),
                                   lambda second, record: _append_sample(session_end, second, record)), MAX_ELAPSED)
    return samples, samples + session_end, pause_intervals(timer_events), elapsed


def lacking(workout):
    """Whether the workout completed a ride and has timed steps to compare, but no up-to-date result."""
    if workout.completed_activity_id is None or up_to_date(workout):
        return False
    try:
        _timed_steps(workout)
    except FitImportError:
        return False
    return True


def refresh(ride, consent_at, began, *, streams=None, data=None):
    """Work out and save the interval result of the structured workout the ride completed, from Strava `streams`
    already fetched (empty: Strava has no recording) or the ride's own FIT `data`, unless its saved result is up
    to date. A result the ride page saved keeps its start. `consent_at`: the consent the recording was read under;
    `began`: when reading it began. Returns whether a result was saved."""
    workout = matched_workout(ride)
    if workout is None or not lacking(workout):
        return False
    source = 'strava' if data is None else 'fit'
    start = kept_start(workout, ride)
    # Kept with a result that has nothing to compare too, so a later analysis can still use it.
    unread = {'intervals': [], 'workout_start_seconds': start, 'workout_start_source': 'manual' if start is not None else None}
    if data is None and not streams:
        # No recording to compare: saved without time against a target, so it isn't fetched again.
        save(workout, ride, [], source, start, consent_at, began, unread['workout_start_source'])
        return True
    try:
        samples, complete, pauses, elapsed = _strava_samples(ride, streams) if data is None else _fit_samples(ride, data)
        analysis = compare(ride, _timed_steps(workout), samples, complete, pauses, elapsed,
                           start if start is not None and start < elapsed else None, strava=data is None)
    except (FitImportError, IntervalAnalysisError):
        # A recording this can't read (too many samples, say) won't read on a later run either, nor on the ride
        # page: kept without time against a target until it, or the workout, changes.
        analysis = unread
    save(workout, ride, analysis['intervals'], source, analysis['workout_start_seconds'], consent_at, began,
         analysis['workout_start_source'])
    return True
