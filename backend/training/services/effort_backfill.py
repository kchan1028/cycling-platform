"""Analyse a rider's older Strava rides that have no saved best efforts yet.

The ride page analyses a ride when the rider opens it, and Performance Trends analyses
the rides in a comparison. Rides never opened keep no efforts, so a ride's highlights can
only prove a best since the latest of them. This works through them, newest first.
"""
from django.db import transaction

from training.models import Athlete

from .best_efforts import DENIED, UNAVAILABLE, strava_efforts
from .strava import StravaStreamError, get_activity_streams
from .trends import cycling_rides

STREAM_KEYS = 'time,watts,cadence,distance,moving,heartrate'


class BackfillStopped(Exception):
    """Strava can't serve more rides now (a rate limit, or no usable connection)."""


def unanalysed_rides(athlete):
    """Strava cycling rides without their own analysis, newest first. Rides with only the
    legacy power bests are included: they hold no cadence or durability."""
    return cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__isnull=True,
    ).order_by('-started_at', '-id')


def analyse_ride(ride):
    """Fetch one ride's streams from Strava and save its efforts.

    Returns 'analysed', 'no_data', 'unavailable', 'denied', 'failed' (Strava failed on it; a
    later run retries it) or 'skipped' (analysed elsewhere meanwhile, or Strava reconnected).
    Raises BackfillStopped when Strava rate-limits or the connection can't be used.
    """
    # Read fresh: the rider may have withdrawn consent or reconnected Strava since the run began.
    current = Athlete.objects.filter(pk=ride.athlete_id).values_list('health_data_consent_at', 'strava_refresh_token').first()
    if current is None or current[0] is None:
        raise BackfillStopped('Training data consent is required to save best efforts.')
    consent_at, grant = current
    try:
        streams = get_activity_streams(ride.athlete, ride.strava_id, keys=STREAM_KEYS)
    except StravaStreamError as exc:
        if exc.unavailable:
            streams, efforts, outcome = None, UNAVAILABLE, 'unavailable'
        elif exc.denied:
            streams, efforts, outcome = None, DENIED, 'denied'
        elif exc.status_code == 502:
            return 'failed'
        else:
            raise BackfillStopped(str(exc)) from exc
    else:
        if not isinstance(streams, (dict, list)):
            return 'failed'  # Not streams at all (say an error string): Strava may answer properly later.
        names = streams.keys() if isinstance(streams, dict) else [item.get('type') for item in streams if isinstance(item, dict)]
        if streams and 'time' not in names:
            return 'failed'  # An answer without a time stream, such as an error message: retried later.
        # An empty answer is a manual entry with no recording; it is analysed below as no data.
        try:
            from training.services.ride_zones import heart_rate_zones, ride_ftp
            efforts = strava_efforts(streams, zone_ftp=ride_ftp(ride.athlete, ride.started_at)[0],
                                     hr_zones=heart_rate_zones(ride.athlete, ride.started_at))
            zoned_heart_rate = sum((efforts.get('heart_rate_zones') or {}).get('seconds') or [0]) > 0
            outcome = 'analysed' if efforts.get('power') or efforts.get('cadence') or zoned_heart_rate else 'no_data'
        except ValueError:
            efforts, outcome = {}, 'no_data'  # No usable time stream: nothing continuous to measure.

    with transaction.atomic():
        # The same athlete lock as the ride page's analysis, so neither overwrites the other.
        athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
        if athlete is None or athlete.health_data_consent_at != consent_at:
            # Withdrawn, or withdrawn and given again, while Strava answered: the data was fetched under the old consent.
            raise BackfillStopped('Training data consent is required to save best efforts.')
        if efforts == DENIED and athlete.strava_refresh_token != grant:
            return 'skipped'  # Strava was reconnected meanwhile; the new grant may share this ride.
        saved = athlete.activities.filter(
            pk=ride.pk, source='strava', strava_id=ride.strava_id, best_efforts__isnull=True,
        ).update(best_efforts=efforts)
    return outcome if saved else 'skipped'
