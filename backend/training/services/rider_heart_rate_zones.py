"""Heart-rate zones worked out from the threshold heart rate a rider enters in Profile, for riders whose zones don't
come from Strava. Saved in Athlete.training_zones in the same shape as Strava's, so everything that reads zones
(time in zones, workout targets, the weekly plan) works the same. The rider's own zones come ahead of Strava's."""
from .analysis_rules import RIDER_HR_ZONE_STARTS

RIDER = 'rider'
MIN_THRESHOLD_HR, MAX_THRESHOLD_HR = 100, 210   # as on the public heart rate zone calculator


def zones_from_threshold(threshold_hr):
    """Five [min, max] zones in whole bpm (inclusive, the last open) from a threshold heart rate."""
    # Half a beat rounds up, as in the public calculator (Python's round would go to the even number).
    starts = [0, *((threshold_hr * percent + 50) // 100 for percent in RIDER_HR_ZONE_STARTS)]
    return [[start, following - 1] for start, following in zip(starts, starts[1:])] + [[starts[-1], None]]


def is_rider_zones(training_zones):
    """Whether the rider entered these zones: the marker counts only with the threshold Profile saves beside it."""
    if not isinstance(training_zones, dict) or training_zones.get('hr_zone_source') != RIDER:
        return False
    entered = training_zones.get('threshold_hr')
    return type(entered) is int and MIN_THRESHOLD_HR <= entered <= MAX_THRESHOLD_HR


def threshold_hr(athlete):
    """The threshold heart rate the rider entered, or None."""
    return athlete.training_zones.get('threshold_hr') if is_rider_zones(athlete.training_zones) else None


def with_threshold(training_zones, value):
    """training_zones with the rider's zones for `value`, or back to Strava's zones (if any) for None. Strava's are
    held in 'strava_hr_zones' while the rider's are in use; anything else (Strava's FTP) is kept as it is."""
    held = training_zones or {}
    rest = {key: item for key, item in held.items()
            if key not in ('hr_zones', 'hr_zone_source', 'threshold_hr', 'strava_hr_zones')}
    strava = held.get('strava_hr_zones') if is_rider_zones(held) else \
        {key: held[key] for key in ('hr_zones', 'hr_zone_source') if key in held}
    if value is None:
        return {**rest, **(strava or {})} or None
    return {**rest, **({'strava_hr_zones': strava} if strava else {}),
            'hr_zones': zones_from_threshold(value), 'hr_zone_source': RIDER, 'threshold_hr': value}


def rider_zones_only(training_zones):
    """What stays of training_zones when Strava's data goes: the rider's own zones, or None."""
    return with_threshold(None, training_zones['threshold_hr']) if is_rider_zones(training_zones) else None
