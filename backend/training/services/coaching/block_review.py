"""Completed cycling weeks compared with their original saved plans."""
from collections import defaultdict, deque
from datetime import date, datetime, time, timedelta

from django.db.models import Q

from training.services.activity_load import unique_activity_loads
from training.services.interval_results import held_work_target, lacking as interval_results_lacking
from training.services.race_calendar import goal_race
from training.services.season_analysis import planned_load, positive, rider_zone
from training.services.trends import cycling_rides
from training.services.weekly_intensity import planned_level, ride_level

from . import season
from .adjustments import is_hard
from .persist import MANUAL_HARD_INTENSITY, week_start_for, zones_for
from .types import RIDE_SPORTS

BASELINE = 'block_review_baseline'
LEVEL_ORDER = ('easy', 'moderate', 'hard')
WEEK = timedelta(days=7)
MAX_WEEKS = 52
CYCLING_SPORTS = RIDE_SPORTS | {'EBikeRide'}


def _cycling_workout(workout):
    return workout.workout_type.lower() not in ('rest', 'strength')


def _signature(workout):
    return (workout.scheduled_date, workout.name, workout.workout_type, workout.duration_minutes,
            workout.target_intensity, workout.structure)


def _season_metadata(week):
    block = week.analysis.get('season')
    race_in_days = (week.analysis.get('facts') or {}).get('race_in_days')
    if not block or not isinstance(race_in_days, int) or race_in_days < 0:
        return None
    return {'key': block['block'], 'goal_date': (week.week_start + timedelta(days=race_in_days)).isoformat()}


def capture_baseline(week, workouts):
    cycling = [workout for workout in workouts if _cycling_workout(workout)]
    longest = max(cycling, key=lambda workout: (workout.duration_minutes, -workout.pk), default=None)
    metadata = _season_metadata(week)
    if metadata:
        race = goal_race(week.athlete, week.week_start)
        if race:
            metadata = {**metadata, 'goal_date': race.event_date.isoformat(),
                        'goal_end': (race.end_date or race.event_date).isoformat()}
    return {
        'saved_at': week.updated_at.isoformat(),
        'season': metadata,
        'sessions': [{
            'id': workout.pk,
            'title': workout.name,
            'date': workout.scheduled_date.isoformat(),
            'seconds': workout.duration_minutes * 60,
            'load': round(planned_load(workout.duration_minutes, workout.target_intensity, workout.workout_type), 3),
            'key': workout == longest or (bool((workout.plan or {}).get('hard')) if workout.training_week_id
                                         else (workout.target_intensity or 0) >= MANUAL_HARD_INTENSITY),
        } for workout in sorted(cycling, key=lambda item: (item.scheduled_date, item.pk))],
    }


def follow_regeneration(baseline, removed, created):
    """Same prescriptions can be recreated with new IDs and still fulfill the original plan."""
    links = dict(baseline.get('session_links', {}))
    previous_ids = {links.get(str(item['id']), item['id']): str(item['id']) for item in baseline['sessions']}
    old_by_day = defaultdict(deque)
    for workout in sorted(removed, key=lambda item: item.pk):
        original_id = previous_ids.get(workout.pk)
        if original_id is not None:
            old_by_day[workout.scheduled_date].append((original_id, workout))
    for workout in created:
        candidates = old_by_day[workout.scheduled_date]
        match = next(((original_id, previous) for original_id, previous in candidates
                      if _signature(previous) == _signature(workout)), None)
        if match:
            links[match[0]] = workout.pk
            candidates.remove(match)
    return {**baseline, 'session_links': links}


def _completed_blocks(athlete, current):
    bounds = {}
    recent = athlete.training_weeks.filter(week_start__gte=current - 104 * WEEK, week_start__lt=current)
    for week in recent.only('week_start', 'analysis'):
        baseline = week.analysis.get(BASELINE)
        metadata = baseline.get('season') if baseline is not None else _season_metadata(week)
        if metadata:
            key = metadata['goal_date'], metadata['key']
            race_end = date.fromisoformat(metadata.get('goal_end', metadata['goal_date']))
            first_saved, last_race_day = bounds.get(key, (week.week_start, race_end))
            bounds[key] = (min(first_saved, week.week_start), max(last_race_day, race_end))

    blocks = []
    for (goal_date, key), (first_saved, race_end) in bounds.items():
        race_week = week_start_for(date.fromisoformat(goal_date))
        for index, (threshold, kind, label, _, _) in enumerate(season.BLOCKS):
            if key != kind:
                continue
            end = week_start_for(race_end) if kind == 'taper' else race_week - threshold * WEEK
            start = race_week - (season.BLOCKS[index - 1][0] - 1) * WEEK if index else first_saved
            if start <= end < current:
                blocks.append({'label': label, 'goal_date': goal_date,
                               'start': max(start, end - (MAX_WEEKS - 1) * WEEK).isoformat(), 'end': end.isoformat()})
            break
    return sorted(blocks, key=lambda block: (block['end'], block['start'], block['goal_date']), reverse=True)


def _requested_window(first, last, current, blocks):
    if not first and not last:
        if blocks:
            return date.fromisoformat(blocks[0]['start']), date.fromisoformat(blocks[0]['end'])
        return current - 4 * WEEK, current - WEEK
    try:
        start = week_start_for(date.fromisoformat(first))
        end = week_start_for(date.fromisoformat(last))
    except (TypeError, ValueError, OverflowError):
        raise ValueError('Choose a date in the first and last weeks to review.') from None
    if start < date(2000, 1, 1) or end < start or end >= current or end - start >= MAX_WEEKS * WEEK:
        raise ValueError('Choose up to 52 completed weeks, in date order, from 2000 onward.')
    return start, end


def _ride_json(ride, zone):
    return {'id': ride.pk, 'title': ride.name, 'date': ride.started_at.astimezone(zone).date().isoformat(),
            'seconds': ride.duration_seconds}


def _linked_ride(workout):
    ride = workout.completed_activity if workout else None
    return ride if ride and ride.sport_type in CYCLING_SPORTS and ride.athlete_id == workout.athlete_id else None


def _interval_time(workout):
    """A key session's work-step time below, within and above target from its saved interval result (worked out
    when the ride is analysed; power first, then heart rate): 'recorded' with the times, 'no_usable_time' when the
    ride was analysed with too little time against a target, or None while its analysis for the ride as it is now
    is still waiting (a new ride, or a changed workout, FTP or zones, until the next analysis run)."""
    held = held_work_target(workout)
    if held is not None:
        metric, row = held
        return {'status': 'recorded', 'metric': metric,
                **{name: round(row[name]) for name in ('below_seconds', 'within_seconds', 'above_seconds')}}
    # Waiting only while an analysis can still give one: a workout without timed steps never has target time.
    return None if interval_results_lacking(workout) else {'status': 'no_usable_time'}


def _execution(workout, zones, zone):
    """How a ridden planned session was executed: a key session's (is_hard) interval time in target, and an easy
    session's recorded intensity against the easy level it was planned at (the weekly intensity rule)."""
    ride = _linked_ride(workout)
    if ride is None:
        return {}
    result = {}
    if is_hard(workout):
        result['intervals'] = _interval_time(workout)
    if planned_level(workout.target_intensity, workout.workout_type) == 'easy':
        level, reason = ride_level(ride, zones, zone)
        result['easy'] = {'level': level, 'reason': reason,
                          'harder': level in LEVEL_ORDER and LEVEL_ORDER.index(level) > 0}
    return result


def _week_execution(rows, unlinked):
    """Totals over the planned sessions ridden in the week (each counted in the week its ride was recorded)."""
    key = [row['intervals'] for row in rows if 'intervals' in row]
    held = [row for row in key if row and row['status'] == 'recorded']
    easy = [row['easy'] for row in rows if 'easy' in row]
    return {
        'key_rides': len(key), 'key_rides_with_intervals': len(held),
        'key_rides_without_target_time': sum(bool(row) and row['status'] == 'no_usable_time' for row in key),
        **{name: sum(row[name] for row in held) for name in ('below_seconds', 'within_seconds', 'above_seconds')},
        'easy_rides': len(easy), 'easy_harder': sum(row['harder'] for row in easy),
        'easy_unknown': sum(row['level'] == 'unknown' for row in easy),
        'unlinked_rides': unlinked,
    }


def _review_session(item, workout, zone, today):
    ride = _linked_ride(workout)
    actual = _ride_json(ride, zone) if ride else None
    scheduled = workout.scheduled_date.isoformat() if workout else None
    moved = bool(scheduled and scheduled != item['date'] or actual and actual['date'] != item['date'])
    if actual:
        status = 'completed'
    elif not workout:
        status = 'removed'
    elif workout.completion_confirmed:
        status = 'marked_complete'
    else:
        status = 'scheduled' if workout.scheduled_date >= today else 'missed'
    return {**item, 'status': status, 'moved': moved, 'workout_id': workout.pk if workout else None,
            'scheduled_date': scheduled, 'ride': actual}


def block_review(athlete, first, last, now):
    zone = rider_zone(athlete)
    today = now.astimezone(zone).date()
    current = week_start_for(today)
    blocks = _completed_blocks(athlete, current)
    start, end = _requested_window(first, last, current, blocks)
    weeks = {week.week_start: week.analysis.get(BASELINE) for week in athlete.training_weeks.filter(
        week_start__range=(start, end)).only('week_start', 'analysis')}
    baselines = [baseline for baseline in weeks.values() if baseline is not None]

    def current_id(baseline, item):
        return baseline.get('session_links', {}).get(str(item['id']), item['id'])

    saved_ids = {current_id(baseline, item) for baseline in baselines for item in baseline['sessions']}
    rides = list(cycling_rides(athlete, 'all').filter(
        started_at__gte=datetime.combine(start, time.min, zone),
        started_at__lt=datetime.combine(end + WEEK, time.min, zone),
    ).only('started_at', 'duration_seconds', 'training_load', 'name').order_by('started_at', 'pk'))
    workouts = athlete.workouts.filter(
        Q(pk__in=saved_ids) | Q(completed_activity_id__in=[ride.pk for ride in rides]), is_draft=False,
    ).exclude(workout_type__iexact='Rest').exclude(workout_type__iexact='Strength')
    current_workouts = {workout.pk: workout for workout in workouts.select_related('completed_activity').defer(
        'completed_activity__best_efforts', 'completed_activity__power_bests',
        'completed_activity__import_context',
    )}
    for workout in current_workouts.values():
        # The interval result's fingerprint reads the rider's zones; set only on the rider's own rides, so
        # _linked_ride still drops a ride that belongs to someone else.
        if workout.completed_activity_id and workout.completed_activity.athlete_id == athlete.pk:
            workout.completed_activity.athlete = athlete
    zones = zones_for(athlete)
    executions = {}

    def executed(workout):
        if workout is None:
            return {}
        if workout.pk not in executions:
            executions[workout.pk] = _execution(workout, zones, zone)
        return executions[workout.pk]
    linked = {}
    for workout in sorted(current_workouts.values(), key=lambda item: item.pk):
        if workout.completed_activity_id:
            started = workout.completed_activity.started_at
            # Prefer the link that fulfills a baseline when duplicate imports are both matched.
            if started not in linked or workout.pk in saved_ids:
                linked[started] = workout

    by_week = defaultdict(list)
    load_rows = ((ride.started_at, ride.training_load if positive(ride.training_load) else 0, ride) for ride in rides)
    for _, _, ride in unique_activity_loads(load_rows):
        by_week[week_start_for(ride.started_at.astimezone(zone).date())].append(ride)

    reviewed = []
    day = start
    while day <= end:
        baseline = weeks.get(day)
        recorded = by_week[day]
        loads = [ride.training_load for ride in recorded if positive(ride.training_load)]
        sessions = []
        for item in baseline['sessions'] if baseline is not None else []:
            workout = current_workouts.get(current_id(baseline, item))
            sessions.append({**_review_session(item, workout, zone, today), **executed(workout)})
        extra = []
        ridden = []   # how each planned session ridden this week went, by the week of its ride
        for ride in recorded:
            workout = linked.get(ride.started_at)
            ridden.append(executed(workout))
            if not workout or workout.pk not in saved_ids:
                status = 'unplanned' if not workout else 'added' if baseline is not None else 'linked'
                extra.append({'ride': _ride_json(ride, zone), 'status': status, **executed(workout)})
        reviewed.append({
            'start': day.isoformat(), 'end': (day + WEEK - timedelta(days=1)).isoformat(),
            'planned': {'seconds': sum(item['seconds'] for item in sessions),
                        'load': round(sum(item['load'] for item in sessions), 1),
                        'saved_at': baseline['saved_at']} if baseline is not None else None,
            'actual': {'seconds': sum(ride.duration_seconds for ride in recorded),
                       'load': round(sum(loads), 1) if loads or not recorded else None,
                       'rides': len(recorded), 'rides_with_load': len(loads)},
            'sessions': sessions, 'extra_rides': extra,
            'execution': _week_execution(ridden, sum(item['status'] == 'unplanned' for item in extra)),
        })
        day += WEEK
    return {'start': start.isoformat(), 'end': end.isoformat(),
            'latest_completed_date': (current - timedelta(days=1)).isoformat(),
            'blocks': blocks, 'weeks': reviewed}
