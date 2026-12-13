"""Wahoo Cloud API: OAuth 2.0 (PKCE) and sending a structured workout to the
rider's Wahoo account, where it shows on their ELEMNT or in the Wahoo app.

Docs: https://cloud-api.wahooligan.com/ (API) and the "plan.json" file format
(https://cloud-api.wahooligan.com/docs/plan-json-format.pdf, version 1.0.0).

A workout goes to Wahoo in two records: a plan (the plan.json file, built from
the canonical workout) and a workout that schedules it on a date. Wahoo only
shows a plan on the device from its scheduled day to six days ahead.

Ride summaries use the workout-history scope on the same connection.
"""
import base64
import hashlib
import json
import secrets
from datetime import datetime, time, timedelta, timezone as dt_timezone
from urllib.parse import urlencode

import requests
from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, OperationalError, models, transaction
from django.utils import timezone

from .exporters.fit import iter_steps
from .exporters.trainer import FTP_REQUIRED, _ftp
from .workout_structure import normalize_workout

API_BASE = 'https://api.wahooligan.com'
AUTHORIZE_URL = API_BASE + '/oauth/authorize'
TOKEN_URL = API_BASE + '/oauth/token'
USER_URL = API_BASE + '/v1/user'
PERMISSIONS_URL = API_BASE + '/v1/permissions'
PLANS_URL = API_BASE + '/v1/plans'
WORKOUTS_URL = API_BASE + '/v1/workouts'
SCOPES = 'user_read plans_write workouts_write workouts_read'

PLAN_VERSION = '1.0.0'
FAMILY_BIKING = 0
LOCATION_OUTDOOR = 1           # the ELEMNT is the main target; the Wahoo app plays it indoors too
WORKOUT_TYPE_BIKING = 0
REFRESH_MARGIN = timedelta(minutes=5)
TIMEOUT = 15

INTENSITY = {'warmup': 'wu', 'work': 'active', 'recovery': 'recover', 'rest': 'rest', 'cooldown': 'cd'}


class WahooError(Exception):
    """A message safe to show the rider."""


class WahooAuthLost(WahooError):
    """The grant is gone (revoked or expired); the rider must connect again."""


class WahooPermissionDenied(WahooError):
    """The app or its grant lacks permission for the requested resource."""


class WorkoutGone(WahooError):
    """The workout was deleted while it was being sent."""


def is_configured():
    return bool(settings.WAHOO_CLIENT_ID and settings.WAHOO_CLIENT_SECRET)


def is_connected(athlete):
    return bool(athlete and athlete.wahoo_access_token)


# ------------------------------------------------------------------ OAuth

def new_pkce_pair():
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    return verifier, challenge


def auth_url(state, code_challenge):
    return AUTHORIZE_URL + '?' + urlencode({
        'client_id': settings.WAHOO_CLIENT_ID,
        'redirect_uri': settings.WAHOO_REDIRECT_URI,
        'response_type': 'code',
        'scope': SCOPES,
        'state': state,
        'code_challenge': code_challenge,
        'code_challenge_method': 'S256',
    })


def _token_request(fields, timeout=TIMEOUT):
    response = requests.post(TOKEN_URL, data={
        **fields, 'client_id': settings.WAHOO_CLIENT_ID, 'client_secret': settings.WAHOO_CLIENT_SECRET,
    }, timeout=timeout)
    if response.status_code in (400, 401):
        raise WahooAuthLost('Wahoo no longer accepts this connection. Connect Wahoo again.')
    response.raise_for_status()
    try:
        data = response.json()
    except ValueError:
        raise WahooError('Wahoo sent a token response we could not read.')
    if not isinstance(data, dict) or not data.get('access_token'):
        raise WahooError('Wahoo returned an incomplete token response.')
    return data


def _store_tokens(athlete, data):
    athlete.wahoo_access_token = data['access_token']
    # Wahoo issues a new refresh token on every refresh.
    athlete.wahoo_refresh_token = data.get('refresh_token') or athlete.wahoo_refresh_token
    athlete.wahoo_token_expires_at = timezone.now() + timedelta(seconds=int(data.get('expires_in') or 7200))


def connect(athlete, code, code_verifier):
    """Exchanges the code and links the Wahoo user. Returns False if that Wahoo
    user is already linked to another SurgeIQ Lab account."""
    from ..models import Athlete
    data = _token_request({'grant_type': 'authorization_code', 'code': code, 'code_verifier': code_verifier,
                           'redirect_uri': settings.WAHOO_REDIRECT_URI})
    response = requests.get(USER_URL, headers={'Authorization': f'Bearer {data["access_token"]}'}, timeout=TIMEOUT)
    response.raise_for_status()
    user_id = str(response.json().get('id') or '')
    if not user_id:
        raise WahooError('Wahoo did not return a user id.')
    if Athlete.objects.filter(wahoo_user_id=user_id).exclude(pk=athlete.pk).exists():
        return False
    try:
        _link(athlete, user_id, data)
    except IntegrityError:
        return False   # another account linked this Wahoo user at the same moment
    return True


def _link(athlete, user_id, data):
    from ..models import Athlete
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if locked.wahoo_user_id and locked.wahoo_user_id != user_id:
            _clear_links(locked)   # links belong to a different Wahoo account
            _clear_imports(locked)
        locked.wahoo_user_id = user_id
        _store_tokens(locked, data)
        locked.save(update_fields=['wahoo_user_id', 'wahoo_access_token', 'wahoo_refresh_token',
                                   'wahoo_token_expires_at'])


def valid_token(athlete, disconnect_if_refused=True, timeout=TIMEOUT):
    """The current access token, refreshed under the athlete row lock when it's
    about to expire (Wahoo rotates refresh tokens, so two refreshes at once
    would make the second look revoked). A refused refresh disconnects Wahoo,
    unless disconnect_if_refused is False (background retries the rider didn't start)."""
    from ..models import Athlete
    refused = False
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not locked.wahoo_access_token:
            raise WahooAuthLost('Wahoo is not connected.')
        expires = locked.wahoo_token_expires_at
        if not expires or expires - REFRESH_MARGIN <= timezone.now():
            try:
                data = _token_request({'grant_type': 'refresh_token', 'refresh_token': locked.wahoo_refresh_token},
                                      timeout)
            except WahooAuthLost:
                # Cleared while the lock is still held, so a reconnect can't slip in
                # between; nothing is raised inside the transaction, so it commits.
                if disconnect_if_refused:
                    purge_wahoo_data(locked)
                refused = True
            else:
                _store_tokens(locked, data)
                locked.save(update_fields=['wahoo_access_token', 'wahoo_refresh_token', 'wahoo_token_expires_at'])
    if refused:
        raise WahooAuthLost('Wahoo no longer accepts this connection. Connect Wahoo again.')
    athlete.wahoo_access_token = locked.wahoo_access_token
    athlete.wahoo_refresh_token = locked.wahoo_refresh_token
    athlete.wahoo_token_expires_at = locked.wahoo_token_expires_at
    return locked.wahoo_access_token


def deauthorize(athlete):
    """Revokes our access on Wahoo's side, with a fresh token. Returns 'revoked'
    (or 'unchanged' if Wahoo wasn't connected or already refused our grant) or
    'failed' when Wahoo couldn't be reached: a disconnect then keeps the
    credentials so the rider can retry, while account deletion goes ahead."""
    if not is_connected(athlete):
        return 'unchanged'
    try:
        _call('DELETE', PERMISSIONS_URL, valid_token(athlete))
    except WahooAuthLost:
        return 'unchanged'   # the grant is already gone on Wahoo's side
    except (WahooError, requests.RequestException):
        return 'failed'
    return 'revoked'


def _clear_links(athlete):
    athlete.workouts.exclude(wahoo_plan_id='', wahoo_workout_id='') \
        .update(wahoo_plan_id='', wahoo_workout_id='', wahoo_scheduled_date=None, wahoo_sent_snapshot=None)


def _disconnect_if_current(athlete, rejected_token):
    """After a 401 on an API call: disconnects, unless the rider reconnected
    meanwhile (the rejected token is no longer the one on file). Checked and
    done under the athlete row lock."""
    from ..models import Athlete
    with transaction.atomic():
        current = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        if current is not None and current.wahoo_access_token == rejected_token:
            purge_wahoo_data(current)


def _clear_imports(athlete):
    athlete.activities.filter(source='wahoo').delete()
    athlete.activities.filter(wahoo_activity_id__isnull=False).update(wahoo_activity_id=None)


@transaction.atomic
def purge_wahoo_data(athlete):
    from ..models import Athlete
    Athlete.objects.select_for_update().get(pk=athlete.pk)
    _clear_links(athlete)
    _clear_imports(athlete)
    athlete.wahoo_user_id = None
    athlete.wahoo_access_token = None
    athlete.wahoo_refresh_token = None
    athlete.wahoo_token_expires_at = None
    athlete.save(update_fields=['wahoo_user_id', 'wahoo_access_token', 'wahoo_refresh_token',
                                'wahoo_token_expires_at'])


# ------------------------------------------------------------ plan.json

def _issue(code, message, severity='blocking'):
    return {'code': code, 'message': message, 'severity': severity}


def check(workout, athlete):
    """What Wahoo's plan format (and the ELEMNT) can't express is reported,
    never dropped or guessed."""
    issues, needs_ftp = [], False
    for step in iter_steps(workout['steps']):
        name = step['label'] or step['kind']
        target = step['target']
        if step['duration']['type'] == 'open':
            issues.append(_issue('unsupported_duration', f'Wahoo needs a time or distance for every step: '
                                                         f'"{name}" has none.'))
        if target['type'] in ('power_zone', 'hr_zone', 'hr_max_pct'):
            issues.append(_issue('unsupported_target', f'Wahoo bike computers take power as % FTP or watts and '
                                                       f'heart rate in bpm: "{name}" uses a '
                                                       f'{target["type"].replace("_", " ")} target.'))
        needs_ftp = needs_ftp or target['type'] == 'power_ftp'
        if step['ramp']:
            issues.append(_issue('ramp_as_range', f'Wahoo has no ramp step: "{name}" is sent as a steady range.',
                                 'warning'))
    if needs_ftp and not _ftp(athlete):
        issues.append(FTP_REQUIRED)
    return issues


def _targets(step):
    target, targets = step['target'], []
    # The ELEMNT uses only the first target, so power (or heart rate) leads and cadence follows.
    if target['type'] == 'power_ftp':
        targets.append({'type': 'ftp', 'low': round(target['low'] / 100, 3), 'high': round(target['high'] / 100, 3)})
    elif target['type'] == 'power_watts':
        targets.append({'type': 'watts', 'low': round(target['low']), 'high': round(target['high'])})
    elif target['type'] == 'hr_bpm':
        targets.append({'type': 'hr', 'low': round(target['low']), 'high': round(target['high'])})
    if step['cadence']:
        targets.append({'type': 'rpm', 'low': step['cadence']['low'], 'high': step['cadence']['high']})
    return targets


def _interval(step):
    duration = step['duration']
    interval = {'name': (step['label'] or step['kind'].title())[:100], 'intensity_type': INTENSITY[step['kind']]}
    if duration['type'] == 'time':
        interval.update(exit_trigger_type='time', exit_trigger_value=duration['seconds'])
    else:
        interval.update(exit_trigger_type='distance', exit_trigger_value=duration['meters'])
    targets = _targets(step)
    if targets:
        interval['targets'] = targets
    return interval


def build_plan(workout, athlete):
    """Canonical workout -> plan.json (version 1.0.0)."""
    header = {'name': workout['name'][:100], 'version': PLAN_VERSION,
              'workout_type_family': FAMILY_BIKING, 'workout_type_location': LOCATION_OUTDOOR}
    if workout.get('description'):
        header['description'] = workout['description'][:5000]
    ftp = _ftp(athlete)
    if ftp:
        header['ftp'] = ftp
    intervals = []
    for step in workout['steps']:
        if step['kind'] == 'repeat':
            # "repeat" counts the iterations AFTER the first.
            intervals.append({'name': f'{step["count"]}x', 'exit_trigger_type': 'repeat',
                              'exit_trigger_value': step['count'] - 1,
                              'intervals': [_interval(child) for child in step['steps']]})
        else:
            intervals.append(_interval(step))
    return {'header': header, 'intervals': intervals}


# --------------------------------------------------------------- Cloud API

def _call(method, url, token, timeout=TIMEOUT, **kwargs):
    response = requests.request(method, url, headers={'Authorization': f'Bearer {token}'}, timeout=timeout, **kwargs)
    if response.status_code == 401:
        raise WahooAuthLost('Wahoo no longer accepts this connection. Connect Wahoo again.')
    if response.status_code == 404 and method == 'DELETE':
        return None   # already gone on Wahoo's side
    if response.status_code == 403:
        raise WahooPermissionDenied('Wahoo did not grant access to this resource.')
    if response.status_code == 429:
        raise WahooError('Wahoo is rate limiting requests. Try again in a few minutes.')
    if not response.ok:
        raise WahooError(f'Wahoo rejected the request (HTTP {response.status_code}).')
    try:
        return response.json() if response.content else None
    except ValueError:
        raise WahooError('Wahoo sent a response we could not read.')


def _id(data):
    if isinstance(data, dict) and data.get('id') is not None:
        return str(data['id'])
    raise WahooError('Wahoo did not return an id.')


def _remove(token, plan_id, workout_id):
    if workout_id:
        _call('DELETE', f'{WORKOUTS_URL}/{workout_id}', token)
    if plan_id:
        _call('DELETE', f'{PLANS_URL}/{plan_id}', token)


def send_workout(workout):
    """Uploads the plan and schedules it on the workout's date; returns that
    date. A workout sent before is replaced, so resending after an edit leaves
    no stale copy.

    The whole replacement runs with the athlete row, then the workout row,
    locked, so two sends of the same workout run one after the other. Ids are
    recorded as Wahoo issues them and whatever state was reached is saved even
    when a call fails, then the error is raised. A 401 disconnects Wahoo."""
    from ..models import Athlete, Workout
    athlete = workout.athlete
    # Outside the transaction below: a refused refresh disconnects Wahoo, and
    # that must not be rolled back with it.
    # The account first, then the token: a reconnect at any point after this
    # read shows up as a different account under the lock below.
    account = Athlete.objects.filter(pk=athlete.pk).values_list('wahoo_user_id', flat=True).first()
    token = valid_token(athlete)
    error, lost = None, False
    with transaction.atomic():
        current = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        locked = Workout.objects.select_for_update().filter(pk=workout.pk).first()
        if locked is None:
            raise WorkoutGone('This workout was deleted.')
        try:
            # Under the lock: still the same Wahoo account? (A reconnect in between
            # would send to the old account and save its ids against the new one.)
            if current is None or not current.wahoo_access_token or current.wahoo_user_id != account:
                raise WahooError('Wahoo was reconnected while this workout was being sent. Send it again.')
            token = current.wahoo_access_token
            # Built from the locked row, so an edit made meanwhile can't send old
            # steps on a new date.
            normalized = normalize_workout(locked)
            problems = [i['message'] for i in check(normalized['workout'], current) if i['severity'] == 'blocking'] \
                if normalized['status'] == 'ready' else ['This workout needs its steps before it can be sent.']
            if problems:
                raise WahooError(' '.join(problems))
            _remove(token, locked.wahoo_plan_id, locked.wahoo_workout_id)
            locked.wahoo_plan_id = locked.wahoo_workout_id = ''
            locked.wahoo_scheduled_date = locked.wahoo_sent_snapshot = None
            plan_json = json.dumps(build_plan(normalized['workout'], current)).encode()
            stamp = timezone.now()
            plan = _call('POST', PLANS_URL, token, data={
                'plan[file]': 'data:application/json;base64,' + base64.b64encode(plan_json).decode(),
                'plan[filename]': 'plan.json',
                # Unique per upload; Wahoo uses it to tell plans apart.
                'plan[external_id]': f'surgeiq-{workout.pk}-{int(stamp.timestamp())}',
                'plan[provider_updated_at]': stamp.isoformat(),
            })
            locked.wahoo_plan_id = _id(plan)
            # Midday UTC keeps the scheduled day the same for riders in almost every timezone.
            starts = datetime.combine(locked.scheduled_date, time(12, 0), tzinfo=dt_timezone.utc)
            scheduled = _call('POST', WORKOUTS_URL, token, data={
                'workout[name]': locked.name[:100],
                'workout[workout_token]': f'surgeiq-{workout.pk}-{int(stamp.timestamp())}',
                'workout[workout_type_id]': WORKOUT_TYPE_BIKING,
                'workout[starts]': starts.isoformat(),
                'workout[minutes]': max(1, locked.duration_minutes or 1),
                'workout[plan_id]': locked.wahoo_plan_id,
            })
            locked.wahoo_workout_id = _id(scheduled)
            locked.wahoo_scheduled_date = locked.scheduled_date
            locked.wahoo_sent_snapshot = sent_snapshot(locked)
        except WahooAuthLost:
            lost = True   # disconnect below, outside this transaction
        except (WahooError, requests.RequestException) as exc:
            error = exc
        if not lost:
            locked.save(update_fields=['wahoo_plan_id', 'wahoo_workout_id', 'wahoo_scheduled_date', 'wahoo_sent_snapshot'])
    if lost:
        _disconnect_if_current(athlete, token)
        raise WahooAuthLost('Wahoo no longer accepts this connection. Connect Wahoo again.')
    workout.wahoo_plan_id, workout.wahoo_workout_id = locked.wahoo_plan_id, locked.wahoo_workout_id
    workout.wahoo_scheduled_date = locked.wahoo_scheduled_date
    workout.wahoo_sent_snapshot = locked.wahoo_sent_snapshot
    if error:
        raise error
    return locked.wahoo_scheduled_date


def sent_snapshot(workout):
    """The fields a device copy shows (the same ones Garmin keeps in step), as JSON."""
    from .garmin import SYNCED_FIELDS
    return json.loads(json.dumps({field: getattr(workout, field) for field in SYNCED_FIELDS}, cls=DjangoJSONEncoder))


def out_of_date(workout):
    """True when a workout sent to Wahoo was edited or moved since: Wahoo copies
    don't follow changes here, so it needs sending again."""
    if not workout.wahoo_workout_id:
        return False
    if workout.wahoo_sent_snapshot is None:      # sent before snapshots: only a move is known
        return workout.wahoo_scheduled_date != workout.scheduled_date
    return sent_snapshot(workout) != workout.wahoo_sent_snapshot


def queue_removal(athlete, plan_id, workout_id):
    """Records a Wahoo copy to remove. Called in the same transaction as the
    local delete, so the ids can't be lost; flush_removals then does the work
    and a failed removal stays queued."""
    from ..models import PendingWahooDeletion
    if not (plan_id or workout_id):
        return None
    # The account as it is now: the caller's copy may predate a (re)connect.
    current = _fresh_athlete(athlete)
    if not current.wahoo_user_id:
        return None   # Wahoo disconnected: its links were cleared and the copy can't be reached
    return PendingWahooDeletion.objects.create(athlete=current, wahoo_user_id=current.wahoo_user_id,
                                               wahoo_plan_id=plan_id or '', wahoo_workout_id=workout_id or '')


def pending_for_account(athlete):
    """Queued removals for the Wahoo account connected now."""
    return athlete.pending_wahoo_deletions.filter(wahoo_user_id=athlete.wahoo_user_id or '')


DRAIN_BATCH = 5            # per call, so a backlog never makes one request slow
DRAIN_BUDGET_SECONDS = 5   # and no new call starts after this, even when Wahoo is down
REMOVAL_TIMEOUT = 4        # each call's own limit, so the budget bounds the whole drain


def _fresh_athlete(athlete):
    from ..models import Athlete
    return Athlete.objects.filter(pk=athlete.pk).first() or athlete


def _time_left(deadline):
    """A call's timeout: REMOVAL_TIMEOUT, or less when the budget is nearly spent."""
    return max(0.5, min(REMOVAL_TIMEOUT, (deadline - timezone.now()).total_seconds()))


def _drain(athlete, token, deadline, only=None):
    """Tries queued removals for the connected Wahoo account (at most
    DRAIN_BATCH, or just `only`), starting no call after `deadline`. One that
    fails stays queued without blocking the others. Returns True when every
    attempted removal succeeded; a rejected grant raises WahooAuthLost."""
    queue = pending_for_account(athlete)
    if only is not None:
        queue = queue.filter(pk=only.pk)
    order = (models.F('last_attempt_at').asc(nulls_first=True), 'created_at')
    ok = True
    for pending in list(queue.order_by(*order)[:DRAIN_BATCH]):
        # Queryset updates, harmless if a concurrent request already finished this entry.
        entry = type(pending).objects.filter(pk=pending.pk)
        try:
            for field, url in (('wahoo_workout_id', WORKOUTS_URL), ('wahoo_plan_id', PLANS_URL)):
                if not getattr(pending, field):
                    continue
                if timezone.now() >= deadline:
                    return False
                _call('DELETE', f'{url}/{getattr(pending, field)}', token, timeout=_time_left(deadline))
                entry.update(**{field: ''})   # a retry resumes at the next delete
        except WahooAuthLost:
            entry.update(last_attempt_at=timezone.now())
            raise
        except (WahooError, requests.RequestException):
            ok = False
            entry.update(last_attempt_at=timezone.now())
            continue
        entry.delete()
    return ok


def flush_removals(athlete, only=None, disconnect_if_refused=False, deadline=None):
    """Works through the removal queue. Returns 'unchanged' (nothing queued or
    Wahoo not connected), 'removed', 'failed' (some stay queued for the next
    try) or 'disconnected'. Wahoo is disconnected on a rejected grant only when
    disconnect_if_refused (an action the rider took); background retries leave
    the connection, and the rider's imported Wahoo rides, alone. A caller
    draining several athletes passes one shared deadline."""
    deadline = deadline or timezone.now() + timedelta(seconds=DRAIN_BUDGET_SECONDS)
    # Under the athlete lock throughout, so a reconnect can't land between a
    # rejected call and the disconnect that follows it. The lock is not waited for:
    # a send or another drain holding it means this retry waits for the next try.
    try:
        with transaction.atomic():
            return _flush_locked(athlete, only, disconnect_if_refused, deadline)
    except OperationalError:   # the lock is held elsewhere
        return 'failed'


def _flush_locked(athlete, only, disconnect_if_refused, deadline):
    """flush_removals' work, inside its transaction."""
    from ..models import Athlete
    athlete = Athlete.objects.select_for_update(nowait=True).filter(pk=athlete.pk).first()
    if athlete is None:
        return 'unchanged'
    if only is not None:   # checked first: the requested copy's own account decides
        entry = type(only).objects.filter(pk=only.pk).first()
        if entry is None:
            return 'removed'   # a concurrent request already removed it
        if not is_connected(athlete) or entry.wahoo_user_id != athlete.wahoo_user_id:
            return 'failed'    # queued for a Wahoo account not connected now; only it can remove the copy
    if not is_connected(athlete) or not pending_for_account(athlete).exists():
        return 'unchanged'
    if timezone.now() >= deadline:
        return 'failed'   # the budget is spent (shared across a publish); retried next time
    try:
        token = valid_token(athlete, disconnect_if_refused, timeout=_time_left(deadline))
        return 'removed' if _drain(athlete, token, deadline, only) else 'failed'
    except WahooAuthLost:
        if not disconnect_if_refused:
            return 'failed'
        if is_connected(_fresh_athlete(athlete)):   # a refused refresh has already disconnected
            purge_wahoo_data(athlete)
        return 'disconnected'
    except (WahooError, requests.RequestException, ValueError, TypeError, OverflowError):
        return 'failed'   # ValueError/TypeError/OverflowError: a token response we couldn't read
