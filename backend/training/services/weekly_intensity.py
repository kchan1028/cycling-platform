"""Hours ridden each week split into easy, moderate and hard riding, beside the
hours planned at each intensity, for the rider's own weeks (Monday to Sunday in
their time zone)."""
from datetime import datetime, time, timedelta

from training.services.coaching.metrics import classify_ride, week_start_of
from training.services.coaching.persist import zones_for
from training.services.coaching.types import RIDE_SPORTS, ActivityRecord

WEEKS = 12
LEVELS = ('easy', 'moderate', 'hard', 'unknown')
NOT_RIDES = ('Rest', 'Strength')
# A workout's type says what it is for: a 2x12-minute tempo session is hard even
# though its warm-up and recoveries pull the average target below tempo.
LEVEL_OF_TYPE = {
    'Recovery': 'easy', 'Endurance': 'easy', 'Durability': 'moderate',
    'Tempo': 'hard', 'Sweet Spot': 'hard', 'Threshold': 'hard', 'VO2': 'hard',
    'Anaerobic': 'hard', 'Sprint': 'hard', 'Repeatability': 'hard',
}
# Other types fall back to the target, a share of FTP for the work, so it sits higher
# than a ride's average power, which includes coasting: tempo (0.8) is hard,
# long controlled riding (0.7) moderate, endurance (0.65) easy.
PLANNED_HARD = 0.8
PLANNED_MODERATE = 0.7


def planned_level(target_intensity, workout_type=''):
    if workout_type in LEVEL_OF_TYPE:
        return LEVEL_OF_TYPE[workout_type]
    if target_intensity >= PLANNED_HARD:
        return 'hard'
    return 'moderate' if target_intensity >= PLANNED_MODERATE else 'easy'


def _record(ride, zone):
    return ActivityRecord(
        id=ride.id, strava_id=ride.strava_id, name=ride.name, sport_type=ride.sport_type,
        started_at=ride.started_at.astimezone(zone), moving_seconds=ride.duration_seconds,
        avg_watts=ride.avg_power, avg_hr=ride.avg_hr, relative_effort=ride.relative_effort,
        description=ride.description or '')


def ride_level(ride, zones, zone):
    """('easy' | 'moderate' | 'hard' | 'unknown', reason) for a recorded ride, by the same rule as the weekly hours."""
    return classify_ride(_record(ride, zone), zones)


def _hours(seconds):
    return round(seconds / 3600, 2)


def weekly_intensity(athlete, today, zone, weeks=WEEKS):
    """The last `weeks` weeks, oldest first, ending with the current week."""
    first = week_start_of(today) - timedelta(weeks=weeks - 1)
    end = first + timedelta(weeks=weeks)
    starts = [first + timedelta(weeks=i) for i in range(weeks)]
    ridden = {start: dict.fromkeys(LEVELS, 0) for start in starts}
    planned = {start: dict.fromkeys(LEVELS[:3], 0) for start in starts}

    zones = zones_for(athlete)
    rides = athlete.activities.filter(
        sport_type__in=set(RIDE_SPORTS) | {'EBikeRide'}, duplicate_of__isnull=True,
        started_at__gte=datetime.combine(first, time.min, zone), started_at__lt=datetime.combine(end, time.min, zone))
    for ride in rides:
        level, _ = ride_level(ride, zones, zone)
        ridden[week_start_of(ride.started_at.astimezone(zone).date())][level] += ride.duration_seconds

    workouts = athlete.workouts.filter(is_draft=False, scheduled_date__gte=first, scheduled_date__lt=end) \
        .exclude(workout_type__in=NOT_RIDES)
    for workout in workouts:
        planned[week_start_of(workout.scheduled_date)][planned_level(workout.target_intensity, workout.workout_type)] += workout.duration_minutes * 60

    return {
        'today': today.isoformat(),
        'weeks': [{'week_start': start.isoformat(),
                   'ridden': {level: _hours(ridden[start][level]) for level in LEVELS},
                   'planned': {level: _hours(planned[start][level]) for level in LEVELS[:3]}}
                  for start in starts],
    }
