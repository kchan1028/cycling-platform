"""Analyse a rider's older Strava rides that have no saved best efforts yet.

The ride page analyses a ride when the rider opens it, and Performance Trends analyses
the rides in a comparison. Rides never opened keep no efforts, so a ride's highlights can
only prove a best since the latest of them. This works through them, newest first.
"""
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from training.models import Activity, Athlete, Workout

from . import interval_results
from .analysis_rules import INTERVAL_EXECUTION_DAYS
from .best_efforts import (
    DECOUPLING, DENIED, PEDALLING, POWER_AT_HEART_RATE, REPEATABILITY, RIDE_CONDITIONS, UNAVAILABLE, strava_efforts,
)
from .power_at_heart_rate import excludes_power_or_heart_rate, first_day
from .strava import StravaStreamError, get_activity_streams
from .trends import cycling_rides

STREAM_KEYS = 'time,watts,cadence,distance,moving,heartrate,temp,altitude'


class BackfillStopped(Exception):
    """Strava can't serve more rides now (a rate limit, or no usable connection)."""


def unanalysed_rides(athlete):
    """Strava cycling rides without their own analysis, newest first. Rides with only the
    legacy power bests are included: they hold no cadence or durability."""
    return cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False,
    ).filter(Q(best_efforts__isnull=True) | Q(best_efforts__sensor_refresh_pending=True)).order_by('-started_at', '-id')


# Set on an analysed ride once its zone records were refreshed from its streams, so a ride without
# power or heart rate isn't fetched again on every run.
ZONES_REFRESHED = 'zones_refreshed'
# Set instead when Strava refused the refresh; reconnecting Strava clears it, so the ride is queued again.
ZONES_DENIED = 'zones_refresh_denied'
# Analysed rides this recent are refreshed for the zone comparisons on the ride page (90 days) and the weekly
# time in zone, which goes back up to 24 weeks.
REFRESH_DAYS = 24 * 7
ZONE_KEYS = ('power_zones', 'heart_rate_zones')


def rides_lacking_zone_records(athlete, now, before=None):
    """Analysed Strava rides from the last REFRESH_DAYS with neither zone record, newest first,
    that haven't been refreshed (or refused) yet, and only those started before `before` when given.
    A provider marker (unavailable, denied) is left alone."""
    from datetime import timedelta
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__isnull=False,
        started_at__gte=now - timedelta(days=REFRESH_DAYS), started_at__lte=now,
    ).order_by('-started_at', '-id')
    if before is not None:
        rows = rows.filter(started_at__lt=before)
    return [ride for ride in rows if isinstance(ride.best_efforts, dict)
            and ride.best_efforts not in (UNAVAILABLE, DENIED)
            and not ride.best_efforts.get(ZONES_REFRESHED) and not ride.best_efforts.get(ZONES_DENIED)
            # Only rides analysed before zone records existed: a ride with either record was analysed
            # since, so a refresh could only replace a record worked out the same way (or under other settings).
            and not any(key in ride.best_efforts for key in ZONE_KEYS)]


def rides_lacking_season_zones(athlete, now, before=None):
    """Analysed Strava rides older than REFRESH_DAYS that the season comparison could count towards Efficiency Factor
    if their power zones were saved, newest first; only those started before `before` when given. Rides that fail
    another part of the steady-ride rule aren't worth a Strava request, and rides with sensor exclusions get their
    zones from their corrected analysis, never from the raw streams."""
    from datetime import timedelta
    from .aerobic_progress import lacks_only_zones
    from .block_response import EF_WINDOW
    from .ride_zones import ride_ftp
    from .season_analysis import rider_zone
    from .season_comparison import compared_from
    zone = rider_zone(athlete)
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__has_key='power',
        started_at__gte=compared_from(now.astimezone(zone).date(), zone) - EF_WINDOW,
        started_at__lt=now - timedelta(days=REFRESH_DAYS),
    ).exclude(best_efforts__has_key=ZONES_REFRESHED).exclude(best_efforts__has_key=ZONES_DENIED).exclude(
        best_efforts__has_key='corrected_sensors').exclude(
        best_efforts__has_key='sensor_refresh_pending').order_by('-started_at', '-id')
    if before is not None:
        rows = rows.filter(started_at__lt=before)
    return [ride for ride in rows if lacks_only_zones(
        ride.duration_seconds, ride.avg_power, ride.normalized_power, ride.avg_hr, ride.avg_power_source,
        ride.best_efforts, ride_ftp(athlete, ride.started_at)[0])]


# Analysed rides this recent are refreshed for the aerobic progress chart's decoupling, which covers a year.
DECOUPLING_DAYS = 365
# Set when a refresh found no recording to work decoupling out from (Strava no longer has it, or it has no power),
# so the ride isn't fetched again for it and isn't shown as having no steady hour.
DECOUPLING_UNAVAILABLE = 'decoupling_unavailable'


def rides_lacking_decoupling(athlete, now, before=None):
    """Analysed Strava rides with power from the last DECOUPLING_DAYS, long enough to count as a steady ride, whose
    aerobic decoupling was never worked out (analysed before it was saved), newest first; only those started before
    `before` when given. Rides Strava refused wait for a reconnect; rides with sensor exclusions get it from their
    corrected analysis when opened, never from the raw streams."""
    from datetime import timedelta
    from .analysis_rules import STEADY_MIN_MINUTES
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__has_key='power', avg_hr__isnull=False,
        duration_seconds__gte=STEADY_MIN_MINUTES * 60, started_at__gte=now - timedelta(days=DECOUPLING_DAYS),
        started_at__lte=now,
    ).exclude(best_efforts__has_key=DECOUPLING).exclude(best_efforts__has_key=DECOUPLING_UNAVAILABLE).exclude(
        best_efforts__has_key=ZONES_DENIED).exclude(
        best_efforts__has_key='corrected_sensors').exclude(best_efforts__has_key='sensor_refresh_pending').exclude(
        avg_power_source='estimated').order_by('-started_at', '-id')
    return rows.filter(started_at__lt=before) if before is not None else rows


# Set when a refresh found no recording with power and heart rate to work watts at each heart rate out from, so the ride
# isn't fetched again for it.
POWER_AT_HEART_RATE_UNAVAILABLE = 'power_at_heart_rate_unavailable'


def rides_lacking_power_at_heart_rate(athlete, now, before=None):
    """Analysed Strava rides with power and heart rate from the months the power at the same heart rate chart covers,
    newest first, whose watts at each heart rate were never worked out (analysed before they were saved); only those
    started before `before` when given. Rides Strava refused wait for a reconnect; rides with power or heart rate
    excluded get it from their corrected analysis, never from the raw streams (excluding cadence alone changes nothing
    here)."""
    from datetime import datetime, time
    from .season_analysis import rider_zone
    zone = rider_zone(athlete)
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__has_key='power', avg_hr__isnull=False,
        started_at__gte=datetime.combine(first_day(now.astimezone(zone).date()), time.min, zone), started_at__lte=now,
    ).exclude(best_efforts__has_key=POWER_AT_HEART_RATE).exclude(
        best_efforts__has_key=POWER_AT_HEART_RATE_UNAVAILABLE).exclude(best_efforts__has_key=ZONES_DENIED).filter(
        Q(best_efforts__corrected_sensors__isnull=True) | Q(best_efforts__corrected_sensors=['cadence'])).exclude(best_efforts__has_key='sensor_refresh_pending').exclude(
        avg_power_source='estimated').order_by('-started_at', '-id')
    return rows.filter(started_at__lt=before) if before is not None else rows


# Analysed rides this recent are refreshed for their temperature, altitude and pedalling.
CONDITIONS_DAYS = 365
# Set when a refresh found no recording with power to work a ride's conditions and pedalling out from, so the ride isn't
# fetched again for them.
CONDITIONS_UNAVAILABLE = 'ride_conditions_unavailable'


def rides_lacking_conditions(athlete, now, before=None):
    """Analysed Strava rides with power from the last CONDITIONS_DAYS, newest first, whose average temperature and
    altitude were never worked out (analysed before they were saved, which is also when pedalling was); only those
    started before `before` when given. Rides Strava refused wait for a reconnect. Rides with sensor exclusions
    count too: temperature and altitude depend on none of those sensors, and refresh_zone_records leaves out whatever
    does."""
    from datetime import timedelta
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__has_key='power',
        started_at__gte=now - timedelta(days=CONDITIONS_DAYS), started_at__lte=now,
    ).exclude(
        best_efforts__has_key=RIDE_CONDITIONS).exclude(best_efforts__has_key=CONDITIONS_UNAVAILABLE).exclude(
        best_efforts__has_key=ZONES_DENIED).exclude(best_efforts__has_key='sensor_refresh_pending').exclude(
        avg_power_source='estimated').order_by('-started_at', '-id')
    return rows.filter(started_at__lt=before) if before is not None else rows


# Set when a refresh found no recording with power to work repeatability out from (Strava no longer has the
# ride, or it has no power), so the ride isn't fetched again for it.
REPEATABILITY_UNAVAILABLE = 'repeatability_unavailable'


def lacks_cp(record):
    """A saved repeatability result worked out without critical power (so with no hard efforts counted)."""
    return isinstance(record, dict) and record.get('cp_watts') is None


def rides_lacking_repeatability(athlete, now, before=None):
    """Analysed Strava rides with power from the last REPEATABILITY_DAYS, newest first, whose hard efforts and time to
    exhaustion were never worked out (analysed before they were saved), or were worked out without critical power that
    the rider has for that date now (say, once older rides were analysed); only those started before `before` when
    given. Rides Strava refused wait for a reconnect; rides with sensor exclusions get it from their corrected
    analysis, never from the raw streams."""
    from datetime import timedelta
    from .analysis_rules import REPEATABILITY_DAYS
    from .season_analysis import ride_power_model
    rows = cycling_rides(athlete, 'all').filter(
        source='strava', strava_id__isnull=False, best_efforts__has_key='power',
        started_at__gte=now - timedelta(days=REPEATABILITY_DAYS), started_at__lte=now,
    ).filter(Q(best_efforts__repeatability__isnull=True) | Q(best_efforts__repeatability__cp_watts=None)).exclude(
        best_efforts__has_key=REPEATABILITY_UNAVAILABLE).exclude(
        best_efforts__has_key=ZONES_DENIED).exclude(best_efforts__has_key='corrected_sensors').exclude(
        best_efforts__has_key='sensor_refresh_pending').order_by('-started_at', '-id')
    if before is not None:
        rows = rows.filter(started_at__lt=before)
    return [ride for ride in rows if REPEATABILITY not in ride.best_efforts
            or lacks_cp(ride.best_efforts[REPEATABILITY]) and ride_power_model(athlete, ride.started_at)]


def _fetch_streams(ride):
    """(consent_at, grant, streams, outcome, began) from one fetch of the ride's Strava streams: `streams` is
    UNAVAILABLE or DENIED when Strava has no recording or refused it, and None (with outcome 'failed') when there's
    nothing to save this time; `began` is when the fetch started. Raises BackfillStopped as analyse_ride documents."""
    # Read fresh: the rider may have withdrawn consent or reconnected Strava since the run began.
    current = Athlete.objects.filter(pk=ride.athlete_id).values_list('health_data_consent_at', 'strava_refresh_token').first()
    if current is None or current[0] is None:
        raise BackfillStopped('Training data consent is required to save best efforts.')
    consent_at, grant = current
    began = timezone.now()
    try:
        streams = get_activity_streams(ride.athlete, ride.strava_id, keys=STREAM_KEYS)
    except StravaStreamError as exc:
        if exc.unavailable:
            return consent_at, grant, UNAVAILABLE, 'unavailable', began
        if exc.denied:
            return consent_at, grant, DENIED, 'denied', began
        if exc.status_code == 502:
            return None, None, None, 'failed', began
        raise BackfillStopped(str(exc)) from exc
    if not isinstance(streams, (dict, list)):
        return None, None, None, 'failed', began  # Not streams at all (say an error string): Strava may answer properly later.
    names = streams.keys() if isinstance(streams, dict) else [item.get('type') for item in streams if isinstance(item, dict)]
    if streams and 'time' not in names:
        return None, None, None, 'failed', began  # An answer without a time stream, such as an error message: retried later.
    return consent_at, grant, streams, 'analysed', began


def _save_interval_result(ride, consent_at, streams, began):
    """The interval result of the structured workout the ride completed, from the streams just fetched (none when
    Strava no longer has the recording), so it never needs a fetch of its own."""
    if streams is DENIED or streams is None:
        return
    interval_results.refresh(ride, consent_at, began, streams=[] if streams is UNAVAILABLE else streams)


def _fetch_efforts(ride):
    """(consent_at, grant, efforts, outcome) from the ride's Strava streams, or (None, None, None, outcome)
    when there's nothing to save this time ('failed'), saving the interval result of the workout it completed
    from the same streams. Raises BackfillStopped as analyse_ride documents."""
    consent_at, grant, streams, outcome, began = _fetch_streams(ride)
    _save_interval_result(ride, consent_at, streams, began)
    if streams is None or streams is UNAVAILABLE or streams is DENIED:
        return consent_at, grant, streams, outcome
    # An empty answer is a manual entry with no recording; it is analysed below as no data.
    try:
        from training.services.repeatability import ride_thresholds
        from training.services.ride_zones import heart_rate_zones
        ftp, model = ride_thresholds(ride.athlete, ride.started_at)
        efforts = strava_efforts(streams, zone_ftp=ftp, hr_zones=heart_rate_zones(ride.athlete, ride.started_at),
                                 power_model=model)
    except ValueError:
        # No usable time stream: nothing continuous to measure, and nothing to refresh later.
        return consent_at, grant, {ZONES_REFRESHED: True}, 'no_data'
    zoned_heart_rate = sum((efforts.get('heart_rate_zones') or {}).get('seconds') or [0]) > 0
    outcome = 'analysed' if efforts.get('power') or efforts.get('cadence') or zoned_heart_rate else 'no_data'
    # A fresh analysis already worked out whatever zone records the ride can have.
    return consent_at, grant, {**efforts, ZONES_REFRESHED: True}, outcome


def _locked_athlete(ride, consent_at):
    # The same athlete lock as the ride page's analysis, so neither overwrites the other.
    athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
    if athlete is None or athlete.health_data_consent_at != consent_at:
        # Withdrawn, or withdrawn and given again, while Strava answered: the data was fetched under the old consent.
        raise BackfillStopped('Training data consent is required to save best efforts.')
    return athlete


def analyse_ride(ride):
    """Fetch one ride's streams from Strava and save its efforts.

    Returns 'analysed', 'no_data', 'unavailable', 'denied', 'failed' (Strava failed on it; a
    later run retries it) or 'skipped' (analysed elsewhere meanwhile, or Strava reconnected).
    Raises BackfillStopped when Strava rate-limits or the connection can't be used.
    """
    if (ride.best_efforts or {}).get('sensor_refresh_pending'):
        from .correction_refresh import refresh_corrected_strava
        from .interval_analysis import IntervalAnalysisError
        consent_at = ride.athlete.health_data_consent_at
        if consent_at is None or not Athlete.objects.filter(pk=ride.athlete_id, health_data_consent_at=consent_at).exists():
            raise BackfillStopped('Training data consent is required to save best efforts.')
        try:
            return 'analysed' if refresh_corrected_strava(ride) else 'skipped'
        except IntervalAnalysisError:
            return 'failed'
        except StravaStreamError as exc:
            if exc.unavailable:
                return 'unavailable'
            if exc.denied:
                return 'denied'
            if exc.status_code == 502:
                return 'failed'
            raise BackfillStopped(str(exc)) from exc
    consent_at, grant, efforts, outcome = _fetch_efforts(ride)
    if efforts is None:
        return outcome
    with transaction.atomic():
        athlete = _locked_athlete(ride, consent_at)
        if efforts == DENIED and athlete.strava_refresh_token != grant:
            return 'skipped'  # Strava was reconnected meanwhile; the new grant may share this ride.
        saved = athlete.activities.filter(
            pk=ride.pk, source='strava', strava_id=ride.strava_id, best_efforts__isnull=True,
        ).update(best_efforts=efforts)
    return outcome if saved else 'skipped'


def refresh_zone_records(ride):
    """Fetch an analysed ride's streams again and add its power and heart-rate zone records, its aerobic decoupling
    (None when it has no steady hour), its watts at each heart rate, its average temperature and altitude, its
    pedalling (seconds at each torque and cadence) and its repeatability (hard efforts and time to exhaustion), leaving its saved efforts, and any of those already saved, as they are. A ride whose recording can't give decoupling (gone
    from Strava, or without power) is marked DECOUPLING_UNAVAILABLE, one that can't give watts at each heart rate
    POWER_AT_HEART_RATE_UNAVAILABLE, one that can't give conditions CONDITIONS_UNAVAILABLE, and one that can't give
    repeatability REPEATABILITY_UNAVAILABLE. Returns 'refreshed', 'no_data' (nothing zoned), 'unavailable',
    'denied', 'failed' or 'skipped' (its analysis changed meanwhile); raises BackfillStopped like
    analyse_ride. Every outcome except 'failed' and 'skipped' marks the ride so it isn't fetched again;
    a denial's marker is cleared when the rider reconnects Strava."""
    consent_at, grant, efforts, outcome = _fetch_efforts(ride)
    if efforts is None:
        return outcome
    zones = {key: efforts[key] for key in ZONE_KEYS if isinstance(efforts, dict) and efforts.get(key)}
    with transaction.atomic():
        athlete = _locked_athlete(ride, consent_at)
        if efforts == DENIED and athlete.strava_refresh_token != grant:
            return 'skipped'  # Strava was reconnected meanwhile; the new grant may share this ride.
        match = athlete.activities.filter(pk=ride.pk, source='strava', strava_id=ride.strava_id)
        current = match.values_list('best_efforts', flat=True).first()
        if current != ride.best_efforts:
            # Saved again while Strava answered (say, the ride page's own analysis): that is newer.
            return 'skipped'
        # A refusal is kept apart from a refresh: reconnecting clears it, so the ride is tried again.
        marker = ZONES_DENIED if efforts == DENIED else ZONES_REFRESHED
        excluded = set(current.get('corrected_sensors') or ())
        # Zones from the raw streams would bring back a sensor the rider excluded.
        records = {key: record for key, record in zones.items() if key.removesuffix('_zones') not in excluded}
        # Never over a saved decoupling or a complete repeatability result, and never from the raw streams of a ride
        # with sensor exclusions: its corrected analysis saves them.
        if efforts != DENIED and DECOUPLING not in current and not current.get('corrected_sensors'):
            if DECOUPLING in efforts:
                records[DECOUPLING] = efforts[DECOUPLING]
            else:
                records[DECOUPLING_UNAVAILABLE] = True
        # The same for its watts at each heart rate.
        if efforts != DENIED and POWER_AT_HEART_RATE not in current and not excludes_power_or_heart_rate(current):
            if efforts.get(POWER_AT_HEART_RATE) is not None:
                records[POWER_AT_HEART_RATE] = efforts[POWER_AT_HEART_RATE]
            else:
                records[POWER_AT_HEART_RATE_UNAVAILABLE] = True
        # Its conditions don't depend on a sensor the rider can exclude; its pedalling needs power and cadence.
        if efforts != DENIED and current.get('power') is not None and RIDE_CONDITIONS not in current:
            if RIDE_CONDITIONS in efforts:
                records[RIDE_CONDITIONS] = efforts[RIDE_CONDITIONS]
            else:
                records[CONDITIONS_UNAVAILABLE] = True
        if PEDALLING in efforts and PEDALLING not in current and not {'power', 'cadence'} & excluded:
            records[PEDALLING] = efforts[PEDALLING]
        # A result saved without critical power is replaced by one with it, and kept otherwise: the ride is listed
        # again only once critical power covers its date.
        if (efforts != DENIED and current.get('power') is not None and not current.get('corrected_sensors')
                and (REPEATABILITY not in current or lacks_cp(current[REPEATABILITY]))):
            fresh = efforts.get(REPEATABILITY)
            if REPEATABILITY not in current:
                if fresh:
                    records[REPEATABILITY] = fresh
                else:
                    records[REPEATABILITY_UNAVAILABLE] = True   # no recording with power to work it out from
            elif fresh and not lacks_cp(fresh):
                records[REPEATABILITY] = fresh
            elif not fresh:
                records[REPEATABILITY_UNAVAILABLE] = True   # the recording is gone: keep the result, stop fetching
        match.update(best_efforts={**current, **records, marker: True})
    if outcome in ('unavailable', 'denied'):
        return outcome
    saved = any(key in records for key in ZONE_KEYS) or records.get(DECOUPLING) or records.get(POWER_AT_HEART_RATE) or RIDE_CONDITIONS in records
    return 'refreshed' if saved or REPEATABILITY in records else 'no_data'


# Rides this recent that completed a structured workout get its interval result (time below, within and above each
# target) worked out, for block review and Lab's interval execution card.
INTERVAL_RESULT_DAYS = INTERVAL_EXECUTION_DAYS


def rides_lacking_interval_results(athlete, now, before=None, ride=None):
    """Analysed cycling rides from the last INTERVAL_RESULT_DAYS that completed a planned workout with timed steps
    but have no up-to-date interval result (analysed before results were saved at analysis, or their workout, FTP,
    zones or sensor exclusions changed since), newest first; only those started before `before` when given. Each can
    be read again: a kept FIT file, or Strava streams (rides Strava refused wait for a reconnect). Rides not analysed
    yet, or waiting for a sensor refresh, get theirs from that analysis. `ride`: only that ride, when given."""
    from datetime import timedelta
    rides = cycling_rides(athlete, 'all').filter(
        best_efforts__isnull=False, started_at__gte=now - timedelta(days=INTERVAL_RESULT_DAYS), started_at__lte=now,
    ).filter(Q(saved_recording__isnull=False) | Q(source='strava', strava_id__isnull=False)).exclude(
        best_efforts__has_key=ZONES_DENIED).exclude(best_efforts__has_key='sensor_refresh_pending')
    if before is not None:
        rides = rides.filter(started_at__lt=before)
    if ride is not None:
        rides = rides.filter(pk=ride.pk)
    workouts = Workout.objects.filter(athlete=athlete, is_draft=False, completed_activity__in=rides).select_related(
        'completed_activity__athlete').order_by('-completed_activity__started_at', '-completed_activity_id', 'pk')
    lacking, seen = [], set()
    for workout in workouts:
        ride = workout.completed_activity
        # The ride page compares a ride with the first workout it completed (ordered by pk): only that one counts.
        if ride.pk not in seen and interval_results.lacking(workout):
            lacking.append(ride)
        seen.add(ride.pk)
    return lacking


def refresh_interval_result(ride):
    """Work out the interval result of the structured workout an analysed ride completed, from its kept FIT file,
    else from one fetch of its Strava streams, leaving its saved analysis as it is. Returns 'refreshed', 'no_data'
    (Strava has no recording), 'denied' (held back until Strava is reconnected), 'failed' (Strava failed on it; a
    later run retries it) or 'skipped' (its result was saved meanwhile); raises BackfillStopped like analyse_ride."""
    from .saved_recordings import data_for
    # Read before the file, so a consent withdrawn (or given again) while it is read stops the save.
    consent_at = Athlete.objects.filter(pk=ride.athlete_id).values_list('health_data_consent_at', flat=True).first()
    began = timezone.now()
    data = data_for(ride)
    if data is not None:
        if consent_at is None:
            raise BackfillStopped('Training data consent is required to save interval results.')
        return 'refreshed' if interval_results.refresh(ride, consent_at, began, data=data) else 'skipped'
    consent_at, grant, streams, outcome, began = _fetch_streams(ride)
    if streams is None:
        return outcome
    if streams is DENIED:
        with transaction.atomic():
            athlete = _locked_athlete(ride, consent_at)
            if athlete.strava_refresh_token != grant:
                return 'skipped'  # Strava was reconnected meanwhile; the new grant may share this ride.
            match = athlete.activities.filter(pk=ride.pk, best_efforts__isnull=False)
            current = match.values_list('best_efforts', flat=True).first()
            if isinstance(current, dict):
                # The same marker a zone refresh leaves: reconnecting Strava clears it, so the ride is tried again.
                match.update(best_efforts={**current, ZONES_DENIED: True})
        return 'denied'
    if not interval_results.refresh(ride, consent_at, began, streams=[] if streams is UNAVAILABLE else streams):
        return 'skipped'
    return 'no_data' if streams is UNAVAILABLE or not streams else 'refreshed'


CLIMB_KEYS = 'time,distance,altitude,latlng,watts,heartrate'
# A ride's climb scan from the ride page or the analysis queue holds this long, so the two never fetch the same
# ride at once, and a failed scan is tried again at most this often.
SCAN_RETRY_SECONDS = 60


def claim_climb_scan(ride):
    """Whether no other climb scan of the ride started in the last SCAN_RETRY_SECONDS; if so, this one holds it."""
    return cache.add(f'climb-scan:{ride.pk}', 1, SCAN_RETRY_SECONDS)


def rides_lacking_climbs(athlete, before=None):
    """Outdoor cycling rides not yet scanned for climbs that can be read again, newest first: from Strava, or
    with a kept FIT file. Rides Strava refused to share wait until Strava is reconnected."""
    rows = cycling_rides(athlete, 'outdoor').filter(climbs_checked=False).filter(
        Q(saved_recording__isnull=False) | Q(source='strava', strava_id__isnull=False, climbs_denied=False),
    ).order_by('-started_at', '-id')
    return rows.filter(started_at__lt=before) if before is not None else rows


def scan_climbs(ride, data=None):
    """Read one ride's distance, altitude and position (`data`, the FIT file it was just imported from, else its
    kept FIT file, else Strava streams) and save its climb efforts. Returns 'scanned', 'unavailable' (marked scanned with none), 'denied' (held back until
    Strava is reconnected), 'failed' (a later run retries it) or 'skipped' (the ride is gone, or Strava was
    reconnected meanwhile); raises BackfillStopped like analyse_ride."""
    from .climbs import fit_samples, save_ride_climbs, strava_samples
    from .fit_import import FitImportError
    from .saved_recordings import data_for
    consent_at, grant = Athlete.objects.filter(pk=ride.athlete_id).values_list(
        'health_data_consent_at', 'strava_refresh_token').first() or (None, None)
    if consent_at is None:
        raise BackfillStopped('Training data consent is required to save climbs.')
    outcome = 'scanned'
    if data is None:
        data = data_for(ride)
    if data is not None:
        try:
            samples = fit_samples(ride, data)
        except FitImportError:
            samples = []   # A file that doesn't read as this ride won't on a later run either.
    else:
        try:
            streams = get_activity_streams(ride.athlete, ride.strava_id, keys=CLIMB_KEYS)
        except StravaStreamError as exc:
            if exc.denied:
                # Only under the grant Strava refused: a new connection may share the ride.
                with transaction.atomic():
                    athlete = Athlete.objects.select_for_update().filter(pk=ride.athlete_id).first()
                    held = (athlete is not None and athlete.strava_refresh_token == grant
                            and Activity.objects.filter(pk=ride.pk).update(climbs_denied=True))
                return 'denied' if held else 'skipped'
            if not exc.unavailable:
                if exc.status_code == 502:
                    return 'failed'
                raise BackfillStopped(str(exc)) from exc
            streams, outcome = [], 'unavailable'
        try:
            samples = strava_samples(ride, streams) if streams else []   # empty: a manual entry, no recording
        except ValueError:
            return 'failed'   # An answer without a time stream, such as an error message: retried later.
    saved = save_ride_climbs(ride, samples, consent_at)
    if saved is None:
        if not Athlete.objects.filter(pk=ride.athlete_id, health_data_consent_at=consent_at).exists():
            raise BackfillStopped('Training data consent is required to save climbs.')
        return 'skipped'
    return outcome
