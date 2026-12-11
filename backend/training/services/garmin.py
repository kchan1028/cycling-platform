"""Garmin Connect Developer Program: OAuth 2.0 (PKCE) and the Training API,
which sends a structured workout to the rider's Garmin Connect calendar so it
syncs to their watch or Edge.

Garmin's specs sit behind the developer-portal login. Every URL and field name
Garmin defines is kept in this module so they can be checked against the
"OAuth2 PKCE" and "Training API" PDFs in one place.

Workout payload: canonical workout (training.services.workout_structure) ->
Training API workout JSON. Power is sent in watts from the rider's confirmed
FTP, the same rule as the .zwo export, so nothing depends on how Garmin spells
a percent-of-FTP target.
"""
import base64
import hashlib
import secrets
from datetime import timedelta
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.db import models, transaction
from django.utils import timezone

from .exporters.fit import iter_steps
from .exporters.trainer import FTP_REQUIRED, _ftp

AUTHORIZE_URL = 'https://connect.garmin.com/oauth2Confirm'
TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token'
API_BASE = 'https://apis.garmin.com'
USER_ID_URL = API_BASE + '/wellness-api/rest/user/id'
REGISTRATION_URL = API_BASE + '/wellness-api/rest/user/registration'
WORKOUT_URL = API_BASE + '/training-api/workout'
SCHEDULE_URL = API_BASE + '/training-api/schedule'

PROVIDER = 'SurgeIQ Lab'
REFRESH_MARGIN = timedelta(seconds=600)   # Garmin asks for a refresh at least 10 minutes before expiry
TIMEOUT = 15
MAX_STEPS = 100                           # Training API limit per workout, repeats included

INTENSITY = {'warmup': 'WARMUP', 'work': 'ACTIVE', 'recovery': 'RECOVERY', 'rest': 'REST', 'cooldown': 'COOLDOWN'}
OPEN_LOW = {'POWER': 1, 'HEART_RATE': 30}  # "below X" targets need a low end


class GarminError(Exception):
    """A message safe to show the rider."""


class GarminAuthLost(GarminError):
    """The grant is gone (revoked or expired); the rider must connect again."""


def is_configured():
    return bool(settings.GARMIN_CLIENT_ID and settings.GARMIN_CLIENT_SECRET)


def is_connected(athlete):
    return bool(athlete and athlete.garmin_access_token)


# ------------------------------------------------------------------ OAuth

def new_pkce_pair():
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    return verifier, challenge


def auth_url(state, code_challenge):
    return AUTHORIZE_URL + '?' + urlencode({
        'client_id': settings.GARMIN_CLIENT_ID,
        'response_type': 'code',
        'redirect_uri': settings.GARMIN_REDIRECT_URI,
        'state': state,
        'code_challenge': code_challenge,
        'code_challenge_method': 'S256',
    })


def _token_request(fields):
    response = requests.post(TOKEN_URL, data={
        **fields, 'client_id': settings.GARMIN_CLIENT_ID, 'client_secret': settings.GARMIN_CLIENT_SECRET,
    }, timeout=TIMEOUT)
    if response.status_code in (400, 401):
        raise GarminAuthLost('Garmin no longer accepts this connection. Connect Garmin again.')
    response.raise_for_status()
    data = response.json()
    if not data.get('access_token'):
        raise GarminError('Garmin returned an incomplete token response.')
    return data


def _store_tokens(athlete, data):
    athlete.garmin_access_token = data['access_token']
    athlete.garmin_refresh_token = data.get('refresh_token') or athlete.garmin_refresh_token
    athlete.garmin_token_expires_at = timezone.now() + timedelta(seconds=int(data.get('expires_in') or 3600))


def exchange_code(code, code_verifier):
    return _token_request({'grant_type': 'authorization_code', 'code': code,
                           'code_verifier': code_verifier, 'redirect_uri': settings.GARMIN_REDIRECT_URI})


def fetch_user_id(access_token):
    response = requests.get(USER_ID_URL, headers={'Authorization': f'Bearer {access_token}'}, timeout=TIMEOUT)
    response.raise_for_status()
    user_id = response.json().get('userId')
    if not user_id:
        raise GarminError('Garmin did not return a user id.')
    return str(user_id)


def connect(athlete, code, code_verifier):
    """Exchanges the code and links the Garmin user. Returns False if that
    Garmin user is already linked to another SurgeIQ Lab account."""
    from ..models import Athlete
    data = exchange_code(code, code_verifier)
    user_id = fetch_user_id(data['access_token'])
    if Athlete.objects.filter(garmin_user_id=user_id).exclude(pk=athlete.pk).exists():
        return False
    # Under the athlete lock every Garmin exchange takes (_locked_step), so an
    # account switch can't interleave with a send.
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if locked.garmin_user_id and locked.garmin_user_id != user_id:
            # A different Garmin account: links and queued removals belong to the
            # old one, which this token can't reach.
            purge_garmin_data(locked)
        locked.garmin_user_id = user_id
        _store_tokens(locked, data)
        locked.save(update_fields=['garmin_user_id', 'garmin_access_token', 'garmin_refresh_token',
                                   'garmin_token_expires_at'])
    for field in ('garmin_user_id', 'garmin_access_token', 'garmin_refresh_token', 'garmin_token_expires_at'):
        setattr(athlete, field, getattr(locked, field))
    return True


def _fresh(athlete):
    expires = athlete.garmin_token_expires_at
    return bool(expires and expires - REFRESH_MARGIN > timezone.now())


def valid_token(athlete):
    if not is_connected(athlete):
        raise GarminAuthLost('Garmin is not connected.')
    if _fresh(athlete):
        return athlete.garmin_access_token
    from ..models import Athlete
    # Garmin rotates the refresh token on every use, so two requests refreshing
    # at once would make the second look revoked. The row lock serializes them.
    lost = False
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not _fresh(locked):
            try:
                data = _token_request({'grant_type': 'refresh_token', 'refresh_token': locked.garmin_refresh_token})
            except GarminAuthLost:
                lost = True
            else:
                _store_tokens(locked, data)
                locked.save(update_fields=['garmin_access_token', 'garmin_refresh_token', 'garmin_token_expires_at'])
    if lost:
        purge_garmin_data(athlete)
        raise GarminAuthLost('Garmin no longer accepts this connection. Connect Garmin again.')
    athlete.garmin_access_token = locked.garmin_access_token
    athlete.garmin_refresh_token = locked.garmin_refresh_token
    athlete.garmin_token_expires_at = locked.garmin_token_expires_at
    return athlete.garmin_access_token


def deregister(athlete):
    """Ends the grant on Garmin's side. Best effort, like Strava's deauthorize:
    local data is removed regardless."""
    if not is_connected(athlete):
        return
    try:
        requests.delete(REGISTRATION_URL, headers={'Authorization': f'Bearer {athlete.garmin_access_token}'},
                        timeout=TIMEOUT)
    except requests.RequestException:
        pass


def purge_garmin_data(athlete):
    athlete.workouts.filter(models.Q(garmin_workout_id__gt='') | models.Q(garmin_out_of_date=True)) \
        .update(garmin_workout_id='', garmin_schedule_id='', garmin_out_of_date=False)
    # Queued removals are kept: each names its Garmin account and runs again if
    # that account reconnects (other accounts' entries are never sent or counted).
    athlete.garmin_user_id = None
    athlete.garmin_access_token = None
    athlete.garmin_refresh_token = None
    athlete.garmin_token_expires_at = None
    athlete.save(update_fields=['garmin_user_id', 'garmin_access_token', 'garmin_refresh_token',
                                'garmin_token_expires_at'])


# ------------------------------------------------------- workout payload

def _issue(code, message, severity='blocking'):
    return {'code': code, 'message': message, 'severity': severity}


def _step_count(steps):
    return sum(1 + len(step['steps']) if step['kind'] == 'repeat' else 1 for step in steps)


def check(workout, athlete):
    issues = []
    if _step_count(workout['steps']) > MAX_STEPS:
        issues.append(_issue('too_many_steps', f'Garmin accepts up to {MAX_STEPS} steps per workout.'))
    needs_ftp = False
    for step in iter_steps(workout['steps']):
        target = step['target']
        if target['type'] == 'hr_max_pct':
            issues.append(_issue('unsupported_target', f'Garmin needs heart rate in bpm or as a zone: '
                                                       f'"{step["label"] or step["kind"]}" uses % of max heart rate.'))
        needs_ftp = needs_ftp or target['type'] == 'power_ftp'
        if step['ramp']:
            issues.append(_issue('ramp_as_range', f'Garmin has no ramp step: "{step["label"] or step["kind"]}" '
                                                  f'is sent as a steady range.', 'warning'))
    if needs_ftp and not _ftp(athlete):
        issues.append(FTP_REQUIRED)
    return issues


def _range(kind, low, high):
    return {'targetType': kind, 'targetValueLow': round(low) or OPEN_LOW[kind], 'targetValueHigh': round(high)}


def _target(target, ftp):
    ttype = target['type']
    if ttype == 'none':
        return {'targetType': 'OPEN'}
    if ttype == 'power_zone':
        return {'targetType': 'POWER_ZONE', 'targetValue': target['zone']}
    if ttype == 'hr_zone':
        return {'targetType': 'HEART_RATE_ZONE', 'targetValue': target['zone']}
    if ttype == 'power_ftp':
        return _range('POWER', target['low'] * ftp / 100, target['high'] * ftp / 100)
    if ttype == 'power_watts':
        return _range('POWER', target['low'], target['high'])
    if ttype == 'hr_bpm':
        return _range('HEART_RATE', target['low'], target['high'])
    raise ValueError(f'Unsupported target type {ttype!r}')


def _duration(duration):
    if duration['type'] == 'time':
        return {'durationType': 'TIME', 'durationValue': duration['seconds']}
    if duration['type'] == 'distance':
        return {'durationType': 'DISTANCE', 'durationValue': duration['meters']}
    return {'durationType': 'OPEN'}


def _description(step):
    text = ' · '.join(part for part in (step['label'], step.get('instruction')) if part)
    return text[:512] or None


def build_workout(workout, athlete):
    """Training API workout JSON. stepOrder runs across the whole workout,
    repeat steps and their children included."""
    ftp = _ftp(athlete)
    order = 0

    def executable(step):
        nonlocal order
        order += 1
        mesg = {'type': 'WorkoutStep', 'stepOrder': order, 'intensity': INTENSITY[step['kind']],
                'description': _description(step), **_duration(step['duration'])}
        target = _target(step['target'], ftp)
        cadence = step['cadence']
        if target['targetType'] == 'OPEN' and cadence:
            target, cadence = {'targetType': 'CADENCE', 'targetValueLow': cadence['low'],
                               'targetValueHigh': cadence['high']}, None
        mesg.update(target)
        if cadence:
            mesg.update(secondaryTargetType='CADENCE', secondaryTargetValueLow=cadence['low'],
                        secondaryTargetValueHigh=cadence['high'])
        return mesg

    steps = []
    for step in workout['steps']:
        if step['kind'] == 'repeat':
            order += 1
            repeat = {'type': 'WorkoutRepeatStep', 'stepOrder': order, 'repeatType': 'REPEAT_UNTIL_STEPS_CMPLT',
                      'repeatValue': step['count'], 'steps': []}
            repeat['steps'] = [executable(child) for child in step['steps']]
            steps.append(repeat)
        else:
            steps.append(executable(step))
    return {'workoutName': workout['name'][:80], 'description': (workout.get('description') or '')[:1024] or None,
            'sport': 'CYCLING', 'workoutProvider': PROVIDER, 'workoutSourceId': PROVIDER, 'steps': steps}


# ------------------------------------------------------------ Training API

def _call(method, url, token, **kwargs):
    response = requests.request(method, url, headers={'Authorization': f'Bearer {token}'}, timeout=TIMEOUT, **kwargs)
    if response.status_code == 401:
        raise GarminAuthLost('Garmin no longer accepts this connection. Connect Garmin again.')
    if response.status_code == 403:
        raise GarminError('Garmin refused: check that "Workout import" is allowed for SurgeIQ Lab in Garmin Connect.')
    if response.status_code == 404 and method == 'DELETE':
        return None   # already gone on Garmin's side
    if response.status_code == 429:
        raise GarminError('Garmin is rate limiting requests. Try again in a few minutes.')
    if not response.ok:
        raise GarminError(f'Garmin rejected the request (HTTP {response.status_code}).')
    try:
        return response.json() if response.content else None
    except ValueError:
        raise GarminError('Garmin sent a response we could not read.')


def _id_from(data, *keys):
    if isinstance(data, (int, str)):
        return str(data)
    for key in keys:
        if isinstance(data, dict) and data.get(key) is not None:
            return str(data[key])
    raise GarminError('Garmin did not return an id.')


GARMIN_FIELDS = ['garmin_workout_id', 'garmin_schedule_id', 'garmin_out_of_date']


def _delete_remote(token, garmin_workout_id, garmin_schedule_id):
    if garmin_schedule_id:
        _call('DELETE', f'{SCHEDULE_URL}/{garmin_schedule_id}', token)
    if garmin_workout_id:
        _call('DELETE', f'{WORKOUT_URL}/{garmin_workout_id}', token)


class WorkoutGone(GarminError):
    """The workout was deleted while a Garmin update for it was starting."""


def queue_removal(athlete, garmin_workout_id, garmin_schedule_id):
    """Records a Garmin copy to remove. Called in the same transaction as the
    local delete, so the ids can't be lost; flush_removals then does the work
    and a failed removal simply stays queued."""
    from ..models import PendingGarminDeletion
    if not garmin_workout_id:
        return None
    # The account as it is now: the caller's copy may predate a (re)connect.
    current = _fresh_athlete(athlete)
    return PendingGarminDeletion.objects.create(athlete=current, garmin_user_id=current.garmin_user_id or '',
                                                garmin_workout_id=garmin_workout_id,
                                                garmin_schedule_id=garmin_schedule_id or '')


def pending_for_account(athlete):
    """Queued removals for the Garmin account connected now."""
    return athlete.pending_garmin_deletions.filter(garmin_user_id=athlete.garmin_user_id or '')


DRAIN_BATCH = 5            # per call, so a backlog never makes one request slow
DRAIN_BUDGET_SECONDS = 5   # and no more than this, even when Garmin is down


def _drain(athlete, token, only=None):
    """Tries queued removals for the connected Garmin account (at most
    DRAIN_BATCH, or just `only`). One that fails (Garmin down, or a 403 for
    that one workout) stays queued without blocking the others. Returns True
    when every attempted removal succeeded; a rejected grant raises
    GarminAuthLost."""
    ok = True
    queue = pending_for_account(athlete)
    if only is not None:
        queue = queue.filter(pk=only.pk)
    order = (models.F('last_attempt_at').asc(nulls_first=True), 'created_at')
    deadline = timezone.now() + timedelta(seconds=DRAIN_BUDGET_SECONDS)
    for pending in list(queue.order_by(*order)[:DRAIN_BATCH]):
        if timezone.now() >= deadline:
            return False
        # Progress is written with queryset updates, which are harmless if a
        # concurrent request already finished (and deleted) this entry.
        entry = type(pending).objects.filter(pk=pending.pk)
        try:
            if pending.garmin_schedule_id:
                _call('DELETE', f'{SCHEDULE_URL}/{pending.garmin_schedule_id}', token)
                entry.update(garmin_schedule_id='')   # a retry resumes at the workout delete
            _call('DELETE', f'{WORKOUT_URL}/{pending.garmin_workout_id}', token)
        except GarminAuthLost:
            raise
        except (GarminError, requests.RequestException):
            ok = False
            entry.update(last_attempt_at=timezone.now())
            continue
        entry.delete()
    return ok


def _fresh_athlete(athlete):
    from ..models import Athlete
    return Athlete.objects.filter(pk=athlete.pk).first() or athlete


def _disconnect_if_current(athlete, rejected_token):
    """Disconnects Garmin after a 401, but only if the rejected token is still
    the one on file. The check and the disconnect run under one row lock, and
    connect() saves the same row, so a reconnect can't slip in between."""
    from ..models import Athlete
    with transaction.atomic():
        current = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        if current is None or current.garmin_access_token != rejected_token:
            return False
        purge_garmin_data(current)
        return True


def flush_removals(athlete, only=None):
    """Works through the removal queue. Returns 'unchanged' (nothing queued or
    Garmin not connected), 'removed', 'failed' (some stay queued for the next
    try) or 'disconnected' (Garmin rejected our access; it was disconnected)."""
    from ..models import Athlete
    # Under the athlete lock throughout, so a reconnect can't land between a
    # rejected refresh or call and the disconnect that follows it.
    with transaction.atomic():
        athlete = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        if athlete is None or not is_connected(athlete) or not pending_for_account(athlete).exists():
            return 'unchanged'
        if only is not None and not type(only).objects.filter(pk=only.pk).exists():
            return 'removed'
        try:
            return 'removed' if _drain(athlete, valid_token(athlete), only) else 'failed'
        except GarminAuthLost:
            if is_connected(athlete):   # a refused refresh has already disconnected
                purge_garmin_data(athlete)
            return 'disconnected'
        except (GarminError, requests.RequestException):
            return 'failed'


def _locked_step(workout, step):
    """Runs one Garmin exchange with the workout row locked and commits
    whatever it reached, so ids Garmin issued are saved as soon as possible.
    step(locked, token) edits the locked row's Garmin fields and returns a
    value. Any failure marks the workout out of date (saved), then is raised;
    a rejected grant (401) disconnects Garmin."""
    from ..models import Athlete, Workout
    error, lost, result, token = None, False, None, None
    with transaction.atomic():
        # Athlete row first (then the workout): every Garmin exchange for a rider,
        # and connect(), run one at a time.
        Athlete.objects.select_for_update().filter(pk=workout.athlete_id).first()
        locked = Workout.objects.select_for_update().select_related('athlete').filter(pk=workout.pk).first()
        if locked is None:
            raise WorkoutGone('This workout was deleted.')
        # Credentials from the athlete as loaded now, not when the request began,
        # so a reconnect that happened meanwhile is the one used.
        athlete = locked.athlete
        try:
            token = valid_token(athlete)
            result = step(locked, token)
        except GarminAuthLost:
            lost = True   # purge below, outside this transaction, so it isn't rolled back
        except (GarminError, requests.RequestException) as exc:
            error = exc
            # Garmin no longer matches this workout until a later sync succeeds.
            locked.garmin_out_of_date = True
        if not lost:
            locked.save(update_fields=GARMIN_FIELDS)
    if lost:
        # A refused refresh already disconnected (valid_token). A 401 on a call
        # disconnects only if that token is still the current one; otherwise the
        # rider reconnected meanwhile, so this is just a failed attempt.
        if token is None or _disconnect_if_current(athlete, token):
            raise GarminAuthLost('Garmin no longer accepts this connection. Connect Garmin again.')
        Workout.objects.filter(pk=workout.pk).update(garmin_out_of_date=True)
        workout.garmin_out_of_date = True
        raise GarminError('Garmin was reconnected while this update ran. Try again.')
    for field in GARMIN_FIELDS:
        setattr(workout, field, getattr(locked, field))
    workout.scheduled_date = locked.scheduled_date   # the date this exchange used
    if error:
        raise error
    return result


def _replace_copy(workout, mode):
    """The one place a Garmin copy is created, replaced or removed for an
    existing workout. mode 'send' (the rider pressed Send) or 'sync' (after an
    edit). Returns 'updated', 'removed' or 'superseded'.

    Two committed steps, each with the workout row locked and everything
    (Garmin ids, content, readiness) read from that row, so concurrent edits
    apply in order and can't orphan a copy:
      1. remove the old copy and create the new workout; its Garmin id is
         committed before scheduling, so a crash can't lose it;
      2. schedule it, only if the row still has that copy and the content it
         was built from; otherwise an edit or another replacement took over,
         the workout stays marked out of date for that one to finish, and the
         result is 'superseded'.
    The workout stays marked out of date until step 2 succeeds."""
    from .workout_structure import normalize_workout

    def replace(locked, token):
        if mode == 'sync' and not (locked.garmin_workout_id or locked.garmin_out_of_date):
            return ('unchanged', None)   # e.g. a Garmin account switch cleared the link meanwhile
        normalized = normalize_workout(locked)
        ready = normalized['status'] == 'ready' and not any(
            issue['severity'] == 'blocking' for issue in check(normalized['workout'], locked.athlete))
        if mode == 'send' and not ready:
            raise GarminError('This workout can’t be sent to Garmin as it is.')
        if not ready:
            # Can't be sent any more: its copy joins the removal queue, which
            # retries on its own, so nothing asks the rider to send it again.
            queued = queue_removal(locked.athlete, locked.garmin_workout_id, locked.garmin_schedule_id)
            locked.garmin_workout_id = locked.garmin_schedule_id = ''
            locked.garmin_out_of_date = False
            return ('removed', queued)
        if locked.garmin_schedule_id:
            _call('DELETE', f'{SCHEDULE_URL}/{locked.garmin_schedule_id}', token)
            locked.garmin_schedule_id = ''
        if locked.garmin_workout_id:
            _call('DELETE', f'{WORKOUT_URL}/{locked.garmin_workout_id}', token)
            locked.garmin_workout_id = ''
        locked.garmin_out_of_date = True   # until it's scheduled
        created = _call('POST', WORKOUT_URL, token, json=build_workout(normalized['workout'], locked.athlete))
        locked.garmin_workout_id = _id_from(created, 'workoutId', 'id')
        return locked.garmin_workout_id, garmin_snapshot(locked)

    created = _locked_step(workout, replace)
    if created[0] == 'unchanged':
        return 'unchanged'
    if created[0] == 'removed':
        queued = created[1]
        if queued is None:
            return 'removed'
        outcome = flush_removals(workout.athlete, only=queued)
        if outcome == 'failed':
            return 'removal_pending'   # queued; retried on the dashboard's status checks
        return 'removed' if outcome in ('removed', 'unchanged') else outcome
    created_id, built_from = created

    def schedule(locked, token):
        if (locked.garmin_workout_id != created_id or locked.garmin_schedule_id
                or garmin_snapshot(locked) != built_from):
            return 'superseded'   # flag left set: the newer change replaces the copy
        scheduled = _call('POST', SCHEDULE_URL, token, json={
            'workoutId': int(created_id) if created_id.isdigit() else created_id,
            'date': locked.scheduled_date.isoformat()})
        locked.garmin_schedule_id = _id_from(scheduled, 'workoutScheduleId', 'scheduleId', 'id')
        locked.garmin_out_of_date = False
        return 'updated'

    return _locked_step(workout, schedule)


def mark_needs_sync(workout_id):
    """Marks a workout with a Garmin copy as needing a sync. Called in the same
    transaction as the edit, so a crash before the sync runs can't leave
    Garmin stale unnoticed; sync_change clears it on success."""
    from ..models import Workout
    Workout.objects.filter(pk=workout_id).filter(models.Q(garmin_workout_id__gt='') | models.Q(garmin_out_of_date=True)) \
        .update(garmin_out_of_date=True)


def send_workout(workout):
    """Creates the workout in Garmin Connect and schedules it on its date. A
    workout sent before is replaced, so resending after an edit never leaves a
    stale copy on the rider's calendar. Returns 'updated' or 'superseded'."""
    return _replace_copy(workout, 'send')


# ------------------------------------------------- keeping Garmin in step

# Edits that change what the rider would see on Garmin. Status, notes-only
# completion flags and the like don't trigger a resend.
SYNCED_FIELDS = ('scheduled_date', 'name', 'workout_type', 'structure', 'notes', 'duration_minutes',
                 'target_intensity')


def garmin_snapshot(workout):
    return {field: getattr(workout, field) for field in SYNCED_FIELDS}


def sync_change(workout):
    """After a sent workout is edited or moved, replaces the Garmin copy, or
    removes it when the workout can no longer be sent. Returns 'unchanged'
    (never sent, or Garmin not connected), 'updated', 'removed', 'removal_pending'
    (the copy couldn't be removed yet and is queued), 'superseded'
    (a newer edit or send is replacing the copy), 'disconnected'
    (Garmin rejected our access, so it was disconnected) or 'failed' (Garmin
    couldn't be reached; the workout stays marked out of date and the next
    edit or an identical retry tries again)."""
    from ..models import Workout
    # Decide from the saved row: this instance may have been loaded before a
    # first send committed and still show no Garmin copy.
    current = Workout.objects.filter(pk=workout.pk).values('garmin_workout_id', 'garmin_out_of_date').first()
    if current is None or not (current['garmin_workout_id'] or current['garmin_out_of_date']) \
            or not is_connected(_fresh_athlete(workout.athlete)):
        return 'unchanged'
    try:
        return _replace_copy(workout, 'sync')
    except WorkoutGone:
        return 'unchanged'   # deleted meanwhile; the delete removes the Garmin copy
    except GarminAuthLost:
        return 'disconnected'
    except (GarminError, requests.RequestException):
        return 'failed'


def delete_workout(workout):
    """Deletes a workout and its Garmin copy. The row is locked first, so a
    replacement running at the same time finishes and its new Garmin ids are
    the ones removed."""
    from ..models import Athlete, Workout
    with transaction.atomic():
        # Athlete row first, then the workout: the order every Garmin exchange uses.
        Athlete.objects.select_for_update().filter(pk=workout.athlete_id).first()
        locked = Workout.objects.select_for_update().select_related('athlete').filter(pk=workout.pk).first()
        if locked is None:
            return 'unchanged'
        athlete = locked.athlete
        pending = queue_removal(athlete, locked.garmin_workout_id, locked.garmin_schedule_id)
        locked.delete()
    if pending is None:
        return 'unchanged'
    # Only this workout's removal runs now; any backlog is left to the
    # dashboard's status check, so a delete stays quick.
    return flush_removals(athlete, only=pending)
