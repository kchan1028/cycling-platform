"""Time in target on key sessions over the season, for Lab's interval execution card: each key session's work-step
time within target from its saved interval result (interval_results.held_work_target, the rule block review uses)."""
from datetime import timedelta

from django.db.models import Exists, OuterRef

from training.models import SavedRecording, Workout

from . import analysis_rules as rules
from .coaching.adjustments import is_hard
from .coaching.persist import MANUAL_HARD_INTENSITY
from .interval_results import MIN_WORK_COVERAGE, held_work_target, lacking, up_to_date
from .trends import cycling_rides


def _share(rides):
    """Rides and the share of their summed work time within target (time-weighted), or None without rides."""
    targeted = sum(ride['targeted_seconds'] for ride in rides)
    if not targeted:
        return None
    return {'rides': len(rides), 'within_pct': round(100 * sum(ride['within_seconds'] for ride in rides) / targeted)}


def interval_execution_season(athlete, now):
    """Key sessions ridden in the last INTERVAL_EXECUTION_DAYS, oldest first, each with its ride and work-step time
    below, within and above target; the share within target over the latest INTERVAL_EXECUTION_RECENT_DAYS and before
    them; and counts of key sessions left out and why (still waiting for analysis, too little time against a
    target, or a FIT ride whose file wasn't kept, so it needs the file on its ride page). Each ride counts once, with the first workout it completed, as on its ride page."""
    from .challenges import athlete_zone
    zone = athlete_zone(athlete)
    season = cycling_rides(athlete, 'all').filter(
        started_at__gte=now - timedelta(days=rules.INTERVAL_EXECUTION_DAYS), started_at__lte=now)
    kept_file = SavedRecording.objects.filter(activity=OuterRef('completed_activity'))
    workouts = Workout.objects.filter(athlete=athlete, is_draft=False, completed_activity__in=season).select_related(
        'completed_activity__athlete').annotate(has_kept_file=Exists(kept_file)).order_by('completed_activity__started_at', 'completed_activity_id', 'pk')
    today = now.astimezone(zone).date()
    rides, seen, waiting, no_time, needs_file = [], set(), 0, 0, 0
    for workout in workouts:
        ride = workout.completed_activity
        ride.has_kept_file = workout.has_kept_file
        if ride.pk in seen:
            continue
        seen.add(ride.pk)
        if not is_hard(workout):
            continue
        held = held_work_target(workout)
        if held is None:
            if lacking(workout) and not ride.has_kept_file and not (ride.source == 'strava' and ride.strava_id):
                needs_file += 1   # a FIT ride whose file wasn't kept: only its ride page, with the file, can read it
            elif lacking(workout):
                waiting += 1
            elif up_to_date(workout):
                no_time += 1
            continue   # otherwise a workout without timed steps: nothing to compare
        metric, row = held
        day = ride.started_at.astimezone(zone).date()
        rides.append({
            'id': ride.pk, 'name': ride.name or 'Ride', 'workout': workout.name, 'date': day.isoformat(),
            'metric': metric, 'within_pct': round(100 * row['within_seconds'] / row['targeted_seconds']),
            'targeted_seconds': round(row['targeted_seconds']),
            **{name: round(row[name]) for name in ('below_seconds', 'within_seconds', 'above_seconds')},
            'recent': (today - day).days < rules.INTERVAL_EXECUTION_RECENT_DAYS,
        })
    return {
        'today': today.isoformat(), 'rides': rides,
        'recent': _share([ride for ride in rides if ride['recent']]),
        'earlier': _share([ride for ride in rides if not ride['recent']]),
        'left_out': {'waiting': waiting, 'no_usable_time': no_time, 'needs_file': needs_file},
        'rules': {'days': rules.INTERVAL_EXECUTION_DAYS, 'recent_days': rules.INTERVAL_EXECUTION_RECENT_DAYS,
                  'coverage_pct': round(100 * MIN_WORK_COVERAGE), 'own_hard_pct': round(100 * MANUAL_HARD_INTENSITY),
                  'confirmed': rules.confirmed('interval_execution')},
    }
