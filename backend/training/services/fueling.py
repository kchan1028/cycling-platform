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
