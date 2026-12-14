"""How much carbohydrate to take on a planned ride, in grams per hour.

The target rises with the ride's length and how hard it is, following the usual
sports-nutrition guidance: rides under an hour need none, rides of one to two
hours 30 to 60 g an hour, and long or hard rides 60 to 90 g (90 g needs a
glucose and fructose mix the rider has practised with).
"""
SHORTEST_FUELED_MINUTES = 60
# Grams per hour by duration band (lower bound in minutes) and planned level.
TARGETS = (
    (180, {'easy': 75, 'moderate': 90, 'hard': 90}),
    (120, {'easy': 60, 'moderate': 60, 'hard': 75}),
    (60, {'easy': 30, 'moderate': 45, 'hard': 60}),
)


def carb_target(workout_type, duration_minutes, target_intensity):
    """{'per_hour', 'total'} in grams for a ride, or None when it needs no fuel."""
    # Imported here: weekly_intensity imports the coaching package, which uses this module.
    from training.services.weekly_intensity import NOT_RIDES, planned_level
    if workout_type in NOT_RIDES or not duration_minutes or duration_minutes < SHORTEST_FUELED_MINUTES:
        return None
    level = planned_level(target_intensity or 0, workout_type)
    per_hour = next(targets[level] for minutes, targets in TARGETS if duration_minutes >= minutes)
    return {'per_hour': per_hour, 'total': round(per_hour * duration_minutes / 60 / 5) * 5}


def linked_workout(ride):
    """The planned workout this ride completed, or None; uses prefetched workouts when there are any."""
    workouts = [workout for workout in ride.planned_workouts.all()
                if workout.athlete_id == ride.athlete_id and not workout.is_draft]
    return min(workouts, key=lambda workout: workout.pk, default=None)


def ride_fueling(ride, logged=None):
    """What the rider took on a ride beside its planned target, or None for a ride too short to fuel.

    {'target': {'per_hour', 'total'} or None, 'carbs_g': grams or None when not logged,
    'per_hour': grams an hour or None}. A logged 0 is a real record of taking nothing.
    `logged` asks about a new entry instead of the saved one: is this ride one that takes a log?
    """
    from training.services.coaching.types import RIDE_SPORTS
    if ride.sport_type not in RIDE_SPORTS | {'EBikeRide'}:
        return None
    carbs_g = ride.carbs_g if logged is None else logged
    workout = linked_workout(ride)
    target = workout and carb_target(workout.workout_type, workout.duration_minutes, workout.target_intensity)
    long_ride = (ride.duration_seconds or 0) >= SHORTEST_FUELED_MINUTES * 60
    if not (long_ride or target or (logged is None and carbs_g is not None)):
        return None
    hours = (ride.duration_seconds or 0) / 3600
    per_hour = round(carbs_g / hours) if carbs_g is not None and hours else None
    return {'target': target, 'carbs_g': carbs_g, 'per_hour': per_hour}
