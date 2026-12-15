"""How closely a completed workout followed its plan, for the calendars' colours: the recorded ride's time and
training load against the planned ones, with the reason in words. One rule for every viewer (rider and coach)."""
from .challenges import athlete_today
from .interval_results import current as interval_result
from .season_analysis import planned_load

ON_PLAN = (0.8, 1.2)    # within 20% of the plan
PARTLY = (0.5, 1.5)     # within half of it either way
# Share of the targeted interval time held within the target: on plan from 70%, partly from 40%.
IN_TARGET_ON_PLAN, IN_TARGET_PARTLY = 0.7, 0.4
MIN_TARGETED_SECONDS = 60   # less targeted time than this says too little to judge
RANK = {'on_plan': 0, 'partly': 1, 'off_plan': 2}


def _grade(ratio):
    if ON_PLAN[0] <= ratio <= ON_PLAN[1]:
        return 'on_plan'
    return 'partly' if PARTLY[0] <= ratio <= PARTLY[1] else 'off_plan'


def _percent(ratio):
    return f'{round(ratio * 100)}%'


def compliance(workout, today=None):
    """{'state', 'reason'} for a planned workout, or None when there's nothing to judge yet (a rest day, or a
    workout today or later that isn't done). States: 'on_plan', 'partly', 'off_plan', 'missed' (its day passed
    with no ride) and 'done' (marked done with no recorded ride to compare)."""
    today = today or athlete_today(workout.athlete)
    if (workout.workout_type or '').lower() == 'rest' or workout.is_draft or workout.scheduled_date > today:
        return None   # a future workout stays unmarked, even one already matched or ticked off
    ride = workout.completed_activity
    if ride is None:
        if workout.status == 'completed':
            return {'state': 'done', 'reason': 'Marked done, with no recorded ride to compare.'}
        if workout.scheduled_date < today:
            return {'state': 'missed', 'reason': 'No ride was recorded for this workout.'}
        return None
    planned_minutes = workout.duration_minutes or 0
    ridden_minutes = round((ride.duration_seconds or 0) / 60)
    checks = []
    if planned_minutes > 0:
        ratio = (ride.duration_seconds or 0) / (planned_minutes * 60)   # exact; rounded only for the words
        checks.append((_grade(ratio), f'{ridden_minutes} of {planned_minutes} planned minutes ({_percent(ratio)})'))
    load = planned_load(planned_minutes, workout.target_intensity, workout.workout_type or '')
    if load > 0 and (ride.training_load or 0) > 0 and (workout.workout_type or '').lower() != 'strength':
        ratio = ride.training_load / load
        checks.append((_grade(ratio), f'training load {round(ride.training_load)} of {round(load)} planned ({_percent(ratio)})'))
    held = interval_result(workout)
    if held and held['targeted_seconds'] >= MIN_TARGETED_SECONDS:
        share = held['within_seconds'] / held['targeted_seconds']
        grade = 'on_plan' if share >= IN_TARGET_ON_PLAN else 'partly' if share >= IN_TARGET_PARTLY else 'off_plan'
        what = 'power' if held['metric'] == 'power' else 'heart rate'
        checks.append((grade, f"{_percent(share)} of interval time in the {what} target "
                              f"({round(held['targeted_seconds'] / 60)} min across {held['intervals']} intervals)"))
    if not checks:
        return {'state': 'done', 'reason': 'Ridden; the plan has no time or load to compare.'}
    state = max((grade for grade, _ in checks), key=RANK.get)
    reason = '; '.join(text for _, text in checks)
    return {'state': state, 'reason': reason[0].upper() + reason[1:] + '.'}
