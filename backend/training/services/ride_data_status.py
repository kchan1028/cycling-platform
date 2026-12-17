"""Why a ride's analysis or a recording stream is missing, for the Activities analysis filter.

Read only, from state the app already keeps: the Strava analysis queue (`QueuedStravaRide`), the ride's saved
analysis (`Activity.best_efforts` with its UNAVAILABLE, DENIED and `sensor_refresh_pending` markers), a kept FIT
file, the import summary (average heart rate) and the import's GPS flag (`import_context['gps']`).

Each cycling ride gets one state:
- 'queued': in the Strava analysis queue, tried `attempts` times so far.
- 'retry': not analysed yet and can be analysed again now (`reason` says how: 'not_analysed' needs a retry,
  'open_ride' opening the ride with its kept FIT file, 'strava_denied' Strava reconnected first).
- 'needs_fit': can't be analysed without the original FIT file ('strava_unavailable', 'wahoo_summary',
  'not_analysed').
- 'missing': analysed, and at least one stream in `missing` was not recorded.
- 'unknown': nothing known missing, but too little is known about a stream in `unknown` (reason 'saved_file':
  only the rider's kept FIT file holds the recording, and nothing saved says which sensors it has).
- 'complete': analysed, and every expected stream was recorded.
"""
from training.models import Activity, QueuedStravaRide, SavedRecording

from .best_efforts import DENIED, UNAVAILABLE
from .trends import cycling_rides

STREAMS = ('power', 'heart_rate', 'cadence', 'gps')


def _streams(ride, efforts):
    """(missing, unknown) streams of an analysed ride. A stream counts as missing only when neither the saved
    analysis nor the import summary shows it: samples too short or sparse for a best effort still give the
    summary an average. A sensor the rider excluded was recorded."""
    excluded = set(efforts.get('corrected_sensors') or ())
    missing, unknown = [], []
    # Power: Strava's estimate (no power meter) is no recording; an average from an unknown source can't tell.
    if not (efforts.get('power') or 'power' in excluded):
        if ride.avg_power is None or ride.avg_power_source == Activity.PowerSource.ESTIMATED:
            missing.append('power')
        elif ride.avg_power_source != Activity.PowerSource.MEASURED and ride.source != 'fit':
            unknown.append('power')
    # Zone seconds need the rider's heart-rate zones; the import's average needs only the stream.
    if not (efforts.get('heart_rate_zones') or ride.avg_hr is not None or 'heart_rate' in excluded):
        missing.append('heart_rate')
    if not (efforts.get('cadence') or ride.avg_cadence is not None or 'cadence' in excluded):
        missing.append('cadence')
    indoor = ride.is_indoor is True or ride.sport_type == 'VirtualRide'
    if not indoor:   # an indoor ride has no route to record
        gps = (ride.import_context or {}).get('gps')
        if gps is False:
            missing.append('gps')
        elif gps is not True:   # imported before the app kept this
            unknown.append('gps')
    return missing, unknown


def _saved_file():
    return {'state': 'unknown', 'reason': 'saved_file', 'missing': [], 'unknown': list(STREAMS)}


def status(ride, queued, saved):
    """One ride's status (see the module docstring). `queued` maps a Strava id to its queue row; `saved` is
    whether the rider kept the ride's FIT file."""
    efforts = ride.best_efforts
    from_strava = ride.source == 'strava' and ride.strava_id is not None
    job = queued.get(ride.strava_id) if from_strava else None
    if job is not None:
        return {'state': 'queued', 'attempts': job.attempts}
    pending = isinstance(efforts, dict) and bool(efforts.get('sensor_refresh_pending'))
    if from_strava:
        if efforts == DENIED:
            return {'state': 'retry', 'reason': 'strava_denied'}
        if efforts == UNAVAILABLE:
            # The ride page analyses the kept file, but nothing saved says which sensors it holds.
            return _saved_file() if saved else {'state': 'needs_fit', 'reason': 'strava_unavailable'}
        if efforts is None or pending:
            return {'state': 'retry', 'reason': 'not_analysed'}
    elif pending:
        # Sensor exclusions wait for the recording to be read again: the ride page reopens a kept file.
        return {'state': 'retry', 'reason': 'open_ride'} if saved else {'state': 'needs_fit', 'reason': 'not_analysed'}
    elif not isinstance(efforts, dict) or efforts in (DENIED, UNAVAILABLE):
        if saved:
            return _saved_file()
        return {'state': 'needs_fit', 'reason': 'wahoo_summary' if ride.source == 'wahoo' else 'not_analysed'}
    missing, unknown = _streams(ride, efforts)
    if missing:
        return {'state': 'missing', 'missing': missing, 'unknown': unknown}
    if unknown:
        return {'state': 'unknown', 'missing': [], 'unknown': unknown}
    return {'state': 'complete', 'missing': [], 'unknown': []}


def ride_statuses(athlete):
    """{'rides': {ride id: status}, 'waiting_to_import': n} for the rider's cycling rides, and how many rides
    Strava reported that are queued but not imported yet."""
    queued = {job.strava_id: job for job in QueuedStravaRide.objects.filter(athlete=athlete)}
    rides = list(cycling_rides(athlete, 'all').only(
        'id', 'source', 'strava_id', 'best_efforts', 'avg_hr', 'avg_power', 'avg_power_source', 'avg_cadence', 'is_indoor', 'sport_type', 'import_context'))
    saved = set(SavedRecording.objects.filter(activity__athlete=athlete).values_list('activity_id', flat=True))
    imported = {ride.strava_id for ride in athlete.activities.filter(strava_id__in=queued).only('strava_id')}
    return {
        'rides': {ride.id: status(ride, queued, ride.id in saved) for ride in rides},
        'waiting_to_import': len(set(queued) - imported),
    }
