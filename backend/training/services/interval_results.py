"""Time in target from a ride's interval analysis, kept on the planned workout it completed, so the calendars can
show how closely the intervals were held without fetching the recording again. Saved whenever the ride page
builds the analysis from the ride's own recording, with the workout start the rider sees."""
from django.utils import timezone

from training.models import Workout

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


def save(workout, ride, intervals, source, start_seconds):
    """Keeps the analysis on the workout, only while this ride is still the one that completed it (None clears
    an older result when the analysis has no time against a target)."""
    summary = summarize(intervals)
    result = summary and {**summary, 'ride_id': ride.id, 'source': source, 'start_seconds': start_seconds,
                          'saved_at': timezone.now().isoformat()}
    Workout.objects.filter(pk=workout.pk, completed_activity=ride).update(interval_result=result)


def current(workout):
    """The saved result when it belongs to the workout's completed ride, else None."""
    result = workout.interval_result
    if not result or not workout.completed_activity_id or result.get('ride_id') != workout.completed_activity_id:
        return None
    return result
