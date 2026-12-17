"""Strava rides analysed soon after they arrive.

The Strava webhook queues a ride (`enqueue`), so it still answers Strava at once. The scheduled
`analyse_new_rides` command claims due rides one at a time (`claim`) and finds each one's best efforts, the
interval result of the structured workout it completed, and its climbs with the backfill's own steps
(`analyse_queued`). A manual workout match queues its ride too (`refresh_after_match`). A ride that fails waits longer before each retry and,
after MAX_ATTEMPTS, is left for the backfill. Rides already analysed (say, opened by the rider) cost nothing.
"""
from datetime import timedelta

import requests
from django.db import transaction

from training.models import Activity, Athlete, QueuedStravaRide

from django.utils import timezone

from .effort_backfill import (
    BackfillStopped, analyse_ride, claim_climb_scan, refresh_interval_result, rides_lacking_climbs,
    rides_lacking_interval_results, scan_climbs, unanalysed_rides,
)
from .strava import StravaStreamError, StravaUnavailable, sync_athlete_activities

# Strava doesn't sign webhook events, so forged ones for a linked rider can queue at most this many rides.
MAX_QUEUED_PER_ATHLETE = 50
MAX_ATTEMPTS = 5
RETRY_WAITS = (timedelta(minutes=5), timedelta(minutes=15), timedelta(hours=1), timedelta(hours=4))
# A run's claim on a ride. A run killed mid-ride leaves it to be taken again once this lapses.
LEASE = timedelta(minutes=15)
# A ride whose climb scan is under way from the ride page (views/climbs.py) is tried again after this.
BUSY_WAIT = timedelta(minutes=1)


# Set before each ride a run takes, so backfill_best_efforts doesn't start then: Strava's limits are shared. Never
# deleted, as overlapping runs share it; it lapses on its own, well after a ride's few 10-second Strava requests.
ACTIVE_KEY = 'analyse-new-rides-active'
ACTIVE_SECONDS = 300


class RateLimited(Exception):
    """Strava is limiting the app's requests: the run stops and the ride waits, without counting a failure."""


MAX_STRAVA_ID = 2 ** 63 - 1   # the column is a signed 64-bit integer


def enqueue(athlete, strava_id):
    """Queue a ride the webhook reported, once. Returns whether it is queued."""
    if not 0 < strava_id <= MAX_STRAVA_ID:
        return False
    with transaction.atomic():
        # Under the athlete row lock, so events arriving together can't pass the cap at once.
        locked = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        # Checked again here: consent may have been withdrawn, or Strava disconnected, since the event arrived.
        if (locked is None or not locked.has_health_consent or not locked.strava_refresh_token
                or locked.strava_athlete_id != athlete.strava_athlete_id):
            return False
        queued = locked.queued_strava_rides
        if queued.filter(strava_id=strava_id).exists():
            return True
        if queued.count() >= MAX_QUEUED_PER_ATHLETE:
            return False
        QueuedStravaRide.objects.create(athlete=locked, strava_id=strava_id)
    return True


def claim(now, queued_before=None):
    """The next due ride queued before `queued_before`, claimed for LEASE so a run started meanwhile skips it;
    None when nothing is due. The claim's expiry identifies it: every later write to the row checks it (`_mine`),
    so a run whose claim lapsed and was taken by another run changes nothing."""
    rows = QueuedStravaRide.objects.filter(next_attempt_at__lte=now)
    if queued_before is not None:
        rows = rows.filter(created_at__lt=queued_before)
    while True:
        with transaction.atomic():
            job = rows.select_for_update(skip_locked=True).order_by('next_attempt_at', 'id').first()
            if job is None:
                return None
            lease = now + LEASE
            # Conditional, so two runs on a database without row locks (SQLite in tests) can't both take it.
            if QueuedStravaRide.objects.filter(pk=job.pk, next_attempt_at=job.next_attempt_at).update(next_attempt_at=lease):
                job.next_attempt_at = lease
                return job


def _mine(job):
    """The claimed row, only while this run's claim on it holds."""
    return QueuedStravaRide.objects.filter(pk=job.pk, next_attempt_at=job.next_attempt_at)


def _rate_limited(exc):
    cause = exc.__cause__ if isinstance(exc, BackfillStopped) else exc
    if isinstance(cause, (StravaStreamError, StravaUnavailable)):
        return cause.status_code == 429
    return isinstance(cause, requests.HTTPError) and getattr(cause.response, 'status_code', None) == 429


def _import(athlete):
    """Import the rider's recent Strava rides, for a ride the webhook's own import missed. True on success."""
    try:
        result = sync_athlete_activities(athlete)
    except Exception as exc:   # noqa: BLE001 - a network or Strava failure is retried like any other
        if _rate_limited(exc):
            raise RateLimited() from exc
        return False
    if result.get('status') == 'error':
        if result.get('status_code') == 429:
            raise RateLimited()
        return False
    return True


def analyse_queued(job, imported, now):
    """Analyse one claimed ride. `imported` maps an athlete id to whether this run's import of their rides
    worked, so each rider's rides are imported at most once a run. Returns 'analysed', 'dropped' (no consent or
    Strava connection), 'busy', 'retry' or 'given_up'; raises RateLimited. The run
    takes only rides queued before it began, so a cached import always came after the ride was queued."""
    athlete = Athlete.objects.filter(pk=job.athlete_id).first()
    if athlete is None or not athlete.has_health_consent or not athlete.strava_refresh_token:
        _mine(job).delete()
        return 'dropped'
    ride = athlete.activities.filter(strava_id=job.strava_id).first()
    if ride is None:
        if athlete.pk not in imported:
            imported[athlete.pk] = _import(athlete)
        if not imported[athlete.pk]:
            return _failed(job, now)
        ride = athlete.activities.filter(strava_id=job.strava_id).first()
        if ride is None:   # not listed yet, older than the rider's recent rides, deleted, or never there: retried
            return _failed(job, now)
    outcomes, busy = [], False
    try:
        if unanalysed_rides(athlete).filter(pk=ride.pk).exists():
            outcomes.append(analyse_ride(ride))   # saves the interval result from the same streams
        # An analysed ride whose workout match changed (or that was analysed before results were saved).
        if 'failed' not in outcomes and rides_lacking_interval_results(athlete, timezone.now(), ride=ride):
            outcomes.append(refresh_interval_result(ride))
        if rides_lacking_climbs(athlete).filter(pk=ride.pk).exists():
            busy = not claim_climb_scan(ride)   # the ride page is scanning it, or its scan just failed
            if not busy:
                # Read again: the scan compares the ride's sensor corrections with those it was loaded with.
                ride = Activity.objects.filter(pk=ride.pk).first()
                outcomes.append(scan_climbs(ride) if ride else 'skipped')
    except BackfillStopped as exc:
        if _rate_limited(exc):
            raise RateLimited() from exc
        if not Athlete.objects.filter(pk=athlete.pk, health_data_consent_at__isnull=False).exists():
            _mine(job).delete()   # consent withdrawn mid-ride
            return 'dropped'
        return _failed(job, now)   # the Strava connection can't be used right now
    if 'failed' in outcomes:
        return _failed(job, now)
    if busy:
        _mine(job).update(next_attempt_at=now + BUSY_WAIT)
        return 'busy'
    _mine(job).delete()
    return 'analysed'


def refresh_after_match(ride):
    """After the rider changed which workout a ride completed: its interval result is worked out at once from a kept
    FIT file, else the ride is queued so the next run works it out from Strava (the backfill catches it otherwise)."""
    from training.models import SavedRecording
    from .interval_results import lacking, matched_workout
    athlete = ride.athlete
    workout = matched_workout(ride)
    if not athlete.has_health_consent or workout is None or not lacking(workout):
        return
    if SavedRecording.objects.filter(activity=ride).exists():
        if rides_lacking_interval_results(athlete, timezone.now(), ride=ride):
            try:
                refresh_interval_result(ride)
            except BackfillStopped:
                pass   # consent withdrawn meanwhile: nothing to save
    elif ride.source == 'strava' and ride.strava_id:
        enqueue(athlete, ride.strava_id)   # an unanalysed ride gets its result with its analysis


def _failed(job, now):
    """Count a failed try. After MAX_ATTEMPTS the ride leaves the queue: an imported ride is then found by the
    backfill or when the rider opens it; one never imported (Strava down for hours, or a forged event) is
    imported by the rider's next Strava sync (a later webhook event or Sync) and analysed the same ways."""
    attempts = job.attempts + 1
    if attempts >= MAX_ATTEMPTS:
        _mine(job).delete()
        return 'given_up'
    _mine(job).update(attempts=attempts, next_attempt_at=now + RETRY_WAITS[attempts - 1])
    return 'retry'


def release(job, until):
    """Hand a claimed ride back unchanged, due again at `until` (after a rate limit)."""
    _mine(job).update(next_attempt_at=until)
