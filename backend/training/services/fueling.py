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


# Carbohydrate burned, estimated from the ride's measured power. Work done (kJ) is about a quarter of the
# energy spent (gross efficiency about 23.5%), so energy in kcal is close to the kJ of work. The share of
# that energy from carbohydrate rises with intensity (the ride's normalized power against the FTP in force
# that day), following the usual substrate-use curves: about 45% at an easy 0.5, 85% near threshold.
GROSS_EFFICIENCY = 0.235
KJ_PER_KCAL = 4.184
KCAL_PER_GRAM_CARB = 4.0
CARB_SHARE = ((0.5, 0.45), (0.65, 0.55), (0.75, 0.70), (0.85, 0.85), (1.0, 0.95))
UNKNOWN_INTENSITY_SHARE = 0.6   # no FTP for the day: a moderate ride's share, and the estimate says so


def carb_share(intensity):
    """The share of energy from carbohydrate at this intensity (normalized power over FTP)."""
    if intensity <= CARB_SHARE[0][0]:
        return CARB_SHARE[0][1]
    for (low, low_share), (high, high_share) in zip(CARB_SHARE, CARB_SHARE[1:]):
        if intensity <= high:
            return low_share + (high_share - low_share) * (intensity - low) / (high - low)
    return CARB_SHARE[-1][1]


def carbs_burned(ride):
    """{'grams', 'per_hour', 'g_per_kg', 'intensity', 'weight_kg'} estimated from measured power, or None
    without it (no power, or power not known to be measured). intensity is None without an FTP for the day."""
    from training.services.ride_zones import ride_ftp
    power, seconds = ride.avg_power, ride.duration_seconds or 0
    # Only power known to be measured: Strava's estimate, or power of unknown origin, would make a guess look exact.
    if not power or power <= 0 or seconds <= 0 or ride.avg_power_source != ride.PowerSource.MEASURED:
        return None
    work_kj = power * seconds / 1000
    kcal = work_kj / GROSS_EFFICIENCY / KJ_PER_KCAL
    athlete = ride.athlete
    ftp, _ = ride_ftp(athlete, ride.started_at)
    ratio = (ride.normalized_power or power) / ftp if ftp else None
    grams = kcal * (carb_share(ratio) if ratio is not None else UNKNOWN_INTENSITY_SHARE) / KCAL_PER_GRAM_CARB
    intensity = round(ratio, 2) if ratio is not None else None
    weight = athlete.setting_on('weight_kg', ride.started_at)[0] if athlete.performance_data_confirmed else None
    return {'grams': round(grams / 5) * 5, 'per_hour': round(grams / (seconds / 3600)), 'intensity': intensity,
            'weight_kg': weight, 'g_per_kg': round(grams / weight, 1) if weight else None}


def linked_workout(ride):
    """The planned workout this ride completed, or None; uses prefetched workouts when there are any."""
    workouts = [workout for workout in ride.planned_workouts.all()
                if workout.athlete_id == ride.athlete_id and not workout.is_draft]
    return min(workouts, key=lambda workout: workout.pk, default=None)


def carbs_per_hour(carbs_g, duration_seconds):
    """Logged carbohydrate as whole grams an hour of the ride's moving time, or None without a log or a duration."""
    hours = (duration_seconds or 0) / 3600
    return round(carbs_g / hours) if carbs_g is not None and hours else None


def ride_fueling(ride, logged=None):
    """What the rider took on a ride beside its planned target, or None for a ride too short to fuel.

    {'target': {'per_hour', 'total'} or None, 'carbs_g': grams or None when not logged,
    'per_hour': grams an hour or None, 'burned': carbs_burned() or None}. A logged 0 is a real record of taking nothing.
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
    per_hour = carbs_per_hour(carbs_g, ride.duration_seconds)
    # Estimated from the ride's measured power and labelled as an estimate; None without power.
    return {'target': target, 'carbs_g': carbs_g, 'per_hour': per_hour, 'burned': carbs_burned(ride)}
