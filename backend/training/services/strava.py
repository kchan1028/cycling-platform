from datetime import datetime, timedelta, timezone
from math import isfinite

import requests
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone as django_timezone

from ..models import Activity, Athlete
from .activity_matching import nearby_ride, nearby_rides
from .coaching.types import NO_LOAD_SPORTS
from .ride_zones import parse_heart_rate_zones
from .rider_heart_rate_zones import rider_zones_only


def get_strava_auth_url(state):
    from urllib.parse import urlencode
    return "https://www.strava.com/oauth/authorize?" + urlencode({
        'client_id': settings.STRAVA_CLIENT_ID,
        'redirect_uri': settings.STRAVA_REDIRECT_URI,
        'response_type': 'code',
        'approval_prompt': 'auto',
        'scope': 'read,activity:read_all',
        'state': state,
    })


def exchange_code_for_token(code):
    client_id = getattr(settings, 'STRAVA_CLIENT_ID', '')
    client_secret = getattr(settings, 'STRAVA_CLIENT_SECRET', '')

    if not client_id or not client_secret:
        raise ValueError('Strava credentials are not configured')

    url = "https://www.strava.com/oauth/token"
    payload = {
        'client_id': client_id,
        'client_secret': client_secret,
        'code': code,
        'grant_type': 'authorization_code'
    }
    response = requests.post(url, data=payload, timeout=10)
    response.raise_for_status()
    data = response.json()

    return {
        'athlete_id': data.get('athlete', {}).get('id'),
        'access_token': data.get('access_token'),
        'refresh_token': data.get('refresh_token'),
        'expires_at': data.get('expires_at'),
    }


class StravaUnavailable(Exception):
    """Strava could not refresh the token right now; the grant itself may be fine."""

    def __init__(self, message, status_code):
        super().__init__(message)
        self.status_code = status_code


def _grant_invalid(response):
    """Strava's own word that the refresh token is no good: a 400 or 401 whose errors name it.
    A bare 401 can also mean the app's client credentials were refused."""
    if response.status_code not in (400, 401):
        return False
    try:
        errors = response.json().get('errors') or []
    except (ValueError, AttributeError):
        return False
    return any(isinstance(error, dict) and error.get('field') == 'refresh_token' for error in errors)


def ensure_valid_token(athlete):
    if not athlete.strava_access_token:
        return None

    if athlete.strava_token_expires_at is None or athlete.strava_token_expires_at > django_timezone.now():
        return athlete.strava_access_token

    client_id = getattr(settings, 'STRAVA_CLIENT_ID', '')
    client_secret = getattr(settings, 'STRAVA_CLIENT_SECRET', '')
    if not client_id or not client_secret or athlete.strava_refresh_token == 'mock_refresh_token_xyz789':
        return None

    with transaction.atomic():
        locked = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        if not locked or not locked.strava_access_token or locked.strava_athlete_id != athlete.strava_athlete_id:
            return None
        if locked.strava_token_expires_at and locked.strava_token_expires_at > django_timezone.now():
            return locked.strava_access_token

        try:
            response = requests.post('https://www.strava.com/oauth/token', data={
                'client_id': client_id,
                'client_secret': client_secret,
                'grant_type': 'refresh_token',
                'refresh_token': locked.strava_refresh_token,
            }, timeout=10)
            if response.status_code in (400, 401):
                return None  # Strava rejected the grant: the rider has to reconnect.
            if response.status_code == 429:
                raise StravaUnavailable('Strava is limiting requests. Try again in a few minutes.', 429)
            response.raise_for_status()
            data = response.json()
            locked.strava_access_token = data['access_token']
            locked.strava_refresh_token = data['refresh_token']
            locked.strava_token_expires_at = datetime.fromtimestamp(data['expires_at'], tz=timezone.utc)
        except (requests.RequestException, KeyError, TypeError, ValueError, OverflowError, OSError) as exc:
            # A network failure or outage: retrying later works without reconnecting.
            raise StravaUnavailable('Strava could not be reached. Try again in a few minutes.', 503) from exc
        locked.save(update_fields=['strava_access_token', 'strava_refresh_token', 'strava_token_expires_at'])
        return locked.strava_access_token


# Strava doesn't sign webhook events, so a delete or a deauthorization is acted on only
# once Strava itself confirms it with the rider's own grant. Each check answers True
# (confirmed), False (Strava says otherwise, or there is nothing to check with) or None
# (no clear answer just now, so the event should be delivered again).
def strava_grant_revoked(athlete, checked=None):
    """Whether Strava refuses the rider's grant. The refresh token is tried directly, under a
    lock so the token judged is the one stored: Strava naming it invalid means revoked; a new
    token (saved) means not. `checked`, when given, gets that refresh token (checked['grant'])."""
    if not getattr(settings, 'STRAVA_CLIENT_ID', '') or not getattr(settings, 'STRAVA_CLIENT_SECRET', ''):
        return False
    with transaction.atomic():
        locked = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
        if not locked or not locked.strava_refresh_token or locked.strava_refresh_token == 'mock_refresh_token_xyz789':
            return False
        if checked is not None:
            checked['grant'] = locked.strava_refresh_token
        try:
            response = requests.post('https://www.strava.com/oauth/token', data={
                'client_id': settings.STRAVA_CLIENT_ID,
                'client_secret': settings.STRAVA_CLIENT_SECRET,
                'grant_type': 'refresh_token',
                'refresh_token': locked.strava_refresh_token,
            }, timeout=10)
        except requests.RequestException:
            return None
        if _grant_invalid(response):
            return True
        if response.status_code != 200:
            return None
        try:
            data = response.json()
            locked.strava_access_token = data['access_token']
            locked.strava_refresh_token = data['refresh_token']
            locked.strava_token_expires_at = datetime.fromtimestamp(data['expires_at'], tz=timezone.utc)
        except (KeyError, TypeError, ValueError, OverflowError, OSError):
            return None
        locked.save(update_fields=['strava_access_token', 'strava_refresh_token', 'strava_token_expires_at'])
        return False


def strava_activity_gone(athlete, strava_id):
    """Whether Strava answers 404 for the rider's own activity."""
    try:
        strava_id = int(strava_id)
    except (TypeError, ValueError):
        return False
    try:
        token = ensure_valid_token(athlete)
    except StravaUnavailable:
        return None
    if not token or token == 'mock_access_token_abc123':
        return False
    try:
        response = requests.get(f'https://www.strava.com/api/v3/activities/{strava_id}',
                                headers={'Authorization': f'Bearer {token}'}, timeout=10)
    except requests.RequestException:
        return None
    # Only a clear answer counts; anything else (an expired token included) is asked again.
    return {404: True, 200: False}.get(response.status_code)


class StravaStreamError(ValueError):
    def __init__(self, message, status_code, *, unavailable=False, denied=False):
        super().__init__(message)
        self.status_code = status_code
        self.unavailable = unavailable
        self.denied = denied


def get_activity_streams(athlete, strava_id, keys='time,watts,heartrate,cadence'):
    try:
        token = ensure_valid_token(athlete)
    except StravaUnavailable as exc:
        raise StravaStreamError(str(exc), exc.status_code) from exc
    if not token or token == 'mock_access_token_abc123':
        raise StravaStreamError('Connect Strava with access to this ride, or analyze its FIT file.', 422)

    try:
        response = requests.get(
            f'https://www.strava.com/api/v3/activities/{strava_id}/streams',
            params={'keys': keys, 'key_by_type': 'true'},
            headers={'Authorization': f'Bearer {token}'},
            timeout=10,
        )
        if response.status_code in (401, 403, 404):
            raise StravaStreamError(
                'Strava could not share this ride. Check your connection or use its FIT file.', 422,
                # Only a missing ride is final. A refused ride (403) can be shared after reconnecting.
                unavailable=response.status_code == 404,
                denied=response.status_code == 403,
            )
        if response.status_code == 429:
            raise StravaStreamError('Strava is limiting requests. Try again later or use the FIT file.', 429)
        response.raise_for_status()
        return response.json()
    except StravaStreamError:
        raise
    except (requests.RequestException, ValueError) as exc:
        raise StravaStreamError('Could not read ride streams from Strava. Try again later.', 502) from exc


def calculate_training_load(duration_seconds, avg_power=None, normalized_power=None, ftp=250):
    power = normalized_power or avg_power
    if power and ftp > 0:
        intensity_factor = power / ftp
        # TSS = (sec * NP * IF) / (FTP * 3600) * 100
        tss = (duration_seconds * power * intensity_factor) / (ftp * 3600) * 100
        return round(tss, 1)
    # Fallback estimate based on time
    hours = duration_seconds / 3600.0
    return round(hours * 50.0, 1)


def sync_athlete_activities(athlete, per_page=30):
    try:
        access_token = ensure_valid_token(athlete)
    except StravaUnavailable as exc:
        return {'status': 'error', 'message': str(exc), 'status_code': exc.status_code}
    if not access_token:
        return {'status': 'error', 'message': 'Athlete is not connected to Strava.'}

    if access_token == 'mock_access_token_abc123':
        # Generate demo Strava activities if in mock mode
        mock_activities = [
            {
                'id': 10001,
                'name': 'Zwift - Pacer Group Ride with Coco',
                'start_date': '2026-09-12T08:30:00Z',
                'moving_time': 5400,
                'distance': 42500.0,
                'average_watts': 210.0,
                'weighted_average_watts': 225.0,
                'average_heartrate': 148.0,
                'average_cadence': 88.0,
            },
            {
                'id': 10002,
                'name': 'Early Morning Outdoor Endurance Ride',
                'start_date': '2026-09-10T17:00:00Z',
                'moving_time': 3600,
                'distance': 30000.0,
                'average_watts': 195.0,
                'weighted_average_watts': 205.0,
                'average_heartrate': 142.0,
                'average_cadence': 85.0,
            },
        ]
        created_count = 0
        for act in mock_activities:
            started_at = datetime.fromisoformat(act['start_date'].replace('Z', '+00:00'))
            load = calculate_training_load(
                act['moving_time'],
                act['average_watts'],
                act['weighted_average_watts'],
                ftp=athlete.ftp
            )
            _, created = Activity.objects.get_or_create(
                strava_id=act['id'],
                defaults={
                    'athlete': athlete,
                    'name': act['name'],
                    'started_at': started_at,
                    'duration_seconds': act['moving_time'],
                    'distance_km': round(act['distance'] / 1000.0, 2),
                    'avg_power': act['average_watts'],
                    'normalized_power': act['weighted_average_watts'],
                    'avg_hr': act['average_heartrate'],
                    'avg_cadence': act['average_cadence'],
                    'training_load': load,
                    'source': 'strava',
                }
            )
            if created:
                created_count += 1
        return {'status': 'success', 'synced': len(mock_activities), 'new': created_count}

    headers = {'Authorization': f'Bearer {access_token}'}
    url = f'https://www.strava.com/api/v3/athlete/activities?per_page={per_page}'
    response = requests.get(url, headers=headers, timeout=10)
    response.raise_for_status()
    return _save_synced_activities(athlete, response.json())


HISTORY_PAGE_SIZE = 200


class StravaHistoryError(ValueError):
    def __init__(self, message, status_code):
        super().__init__(message)
        self.status_code = status_code


def fetch_history_page(athlete, before, page=1):
    """Fetches a page of activities that started before `before` (epoch seconds),
    newest first. The caller moves `before` back to the page's oldest start, so a
    ride deleted on Strava mid-import can't shift an unread ride out of reach.
    Returns the activities and their start times; nothing is saved here."""
    if athlete.strava_access_token == 'mock_access_token_abc123':
        raise StravaHistoryError('Connect a Strava account to import its history.', 409)
    try:
        token = ensure_valid_token(athlete)
    except StravaUnavailable as exc:
        raise StravaHistoryError(f'{exc} Resume to retry this page.', exc.status_code) from exc
    if not token:
        raise StravaHistoryError('Reconnect Strava before resuming your history import.', 409)
    try:
        response = requests.get(
            'https://www.strava.com/api/v3/athlete/activities',
            params={'per_page': HISTORY_PAGE_SIZE, 'page': page, 'before': before},
            headers={'Authorization': f'Bearer {token}'},
            timeout=15,
        )
        if response.status_code == 429:
            raise StravaHistoryError('Strava is rate-limiting requests. Wait before resuming your history import.', 429)
        if response.status_code in (401, 403):
            raise StravaHistoryError('Strava refused access. Reconnect Strava before resuming.', 409)
        response.raise_for_status()
        activities = response.json()
    except StravaHistoryError:
        raise
    except (requests.RequestException, ValueError) as exc:
        raise StravaHistoryError('Could not load history from Strava. Resume to retry this page.', 502) from exc

    if not isinstance(activities, list) or not all(isinstance(item, dict) for item in activities):
        raise StravaHistoryError('Strava returned an unreadable activity list. Resume to retry this page.', 502)
    starts = {}
    for item in activities:
        try:
            started = datetime.fromisoformat(str(item.get('start_date')).replace('Z', '+00:00'))
        except ValueError:
            continue
        if item.get('id') and not django_timezone.is_naive(started):
            starts[item['id']] = int(started.timestamp())
    if activities and not starts:
        raise StravaHistoryError('Strava returned activities without start times. Resume to retry this page.', 502)
    return activities, starts


def save_history_page(athlete, activities):
    """Saves fetched history. Call it inside the transaction that records progress."""
    result = _save_synced_activities(athlete, activities)
    if result['status'] == 'error':
        raise StravaHistoryError(result['message'], 409)
    return result


def _same_recording(fit_ride, started_at, act):
    """An uploaded FIT ride and a Strava activity from the same recording cover the
    same stretch of time and agree on length; a nearby start alone could be a second
    ride. The FIT duration is timer time, so it is compared with Strava's elapsed
    span for overlap and with its moving or elapsed time for length."""
    fit_seconds = fit_ride.duration_seconds
    moving = act.get('moving_time') or act.get('elapsed_time') or 0
    elapsed = act.get('elapsed_time') or moving
    overlap = (min(fit_ride.started_at + timedelta(seconds=fit_seconds), started_at + timedelta(seconds=elapsed))
               - max(fit_ride.started_at, started_at)).total_seconds()
    if overlap < 0.9 * max(1, min(fit_seconds, elapsed)):
        return False
    # With auto-pause on the timer tracks moving time; with it off, elapsed time.
    if not any(min(fit_seconds, strava) >= 0.7 * max(fit_seconds, strava, 1) for strava in (moving, elapsed)):
        return False
    distance_km = (act.get('distance') or 0) / 1000.0
    if fit_ride.distance_km and distance_km:
        return abs(fit_ride.distance_km - distance_km) <= max(0.2, 0.05 * max(fit_ride.distance_km, distance_km))
    return True


def strava_ride_flags(activity):
    tags = activity.get('tags')
    if isinstance(tags, dict):
        competition = tags.get('Competition') is True
    elif isinstance(tags, list):
        competition = 'Competition' in tags
    else:
        competition = isinstance(tags, str) and 'Competition' in {tag.strip() for tag in tags.split(',')}
    fields = {}
    if 'tags' in activity or 'workout_type' in activity:
        fields['is_race'] = competition or activity.get('workout_type') == 11
    trainer = activity.get('trainer')
    if isinstance(trainer, bool):
        fields['is_indoor'] = trainer
    return fields


def strava_recorded_gps(activity):
    """Whether a Strava activity summary shows a recorded route: True, False, or None when it doesn't say."""
    start = activity.get('start_latlng')
    route = activity.get('map')
    polyline = route.get('summary_polyline') if isinstance(route, dict) else None
    if start is None and polyline is None:
        return None
    return bool(start) or bool(polyline)


@transaction.atomic
def _save_synced_activities(athlete, activities_data):
    locked = Athlete.objects.select_for_update().filter(pk=athlete.pk).first()
    if (not locked or not locked.has_health_consent or not locked.strava_access_token
            or locked.strava_athlete_id != athlete.strava_athlete_id):
        return {'status': 'error', 'message': 'Strava connection or training data consent changed.'}
    athlete = locked
    created_count = 0
    updated_count = 0

    for act in activities_data:
        strava_id = act.get('id')
        if not strava_id:
            continue

        start_date_str = act.get('start_date')
        if not start_date_str:
            continue

        try:
            started_at = datetime.fromisoformat(start_date_str.replace('Z', '+00:00'))
        except (AttributeError, ValueError):
            continue
        if django_timezone.is_naive(started_at):
            continue
        sport_type = str(act.get('sport_type') or act.get('type') or 'Ride')[:32]
        existing = athlete.activities.filter(strava_id=strava_id).first()
        if existing and existing.source == 'fit':
            continue  # Linked to the rider's uploaded file, whose data stays.
        duration = act.get('moving_time')
        if duration is None:
            duration = act.get('elapsed_time') or 0
        wahoo_copy = None if existing else nearby_ride(
            athlete.activities.filter(source='wahoo'), started_at, sport_type,
        )
        # Check every upload nearby: a short warm-up file may sit next to the real match.
        fit_copy = None if existing or wahoo_copy else next((
            ride for ride in nearby_rides(athlete.activities.filter(source='fit', strava_id__isnull=True),
                                          started_at, sport_type)
            if _same_recording(ride, started_at, act)
        ), None)
        if fit_copy:
            # The same ride was uploaded as a FIT file: keep the upload and remember
            # its Strava id, so it isn't imported twice and Strava analysis still works.
            Activity.objects.filter(pk=fit_copy.pk).update(strava_id=strava_id)
            updated_count += 1
            continue
        name = (act.get('name') or f"Strava Ride #{strava_id}")[:255]
        distance_km = round((act.get('distance') or 0) / 1000.0, 2)
        avg_power = act.get('average_watts')
        power_source = Activity.PowerSource.UNKNOWN
        if type(avg_power) in (int, float) and isfinite(avg_power) and avg_power >= 0:
            device_watts = act.get('device_watts')
            if device_watts is True:
                power_source = Activity.PowerSource.MEASURED
            elif device_watts is False:
                power_source = Activity.PowerSource.ESTIMATED
            elif existing and existing.source == 'strava' and existing.avg_power == avg_power:
                # Some summary refreshes omit the flag. Keep a previous classification
                # for the same average from the same source.
                power_source = existing.avg_power_source
        norm_power = act.get('weighted_average_watts')
        avg_hr = act.get('average_heartrate')
        avg_cadence = act.get('average_cadence')

        load = 0 if sport_type in NO_LOAD_SPORTS else calculate_training_load(duration, avg_power, norm_power, ftp=athlete.ftp)

        fields = {
            'name': name,
            'started_at': started_at,
            'duration_seconds': duration,
            'distance_km': distance_km,
            'avg_power': avg_power,
            'avg_power_source': power_source,
            'normalized_power': norm_power,
            'avg_hr': avg_hr,
            'avg_cadence': avg_cadence,
            'training_load': load,
            'source': 'strava',
            'sport_type': sport_type,
            # The rider's Strava gear for the ride, so it counts toward the bike linked to that gear.
            'strava_gear_id': str(act.get('gear_id') or '')[:32],
            **strava_ride_flags(act),
        }
        elevation = act.get('total_elevation_gain')
        if type(elevation) in (int, float) and isfinite(elevation) and elevation >= 0:
            fields['elevation_m'] = elevation
        gps = strava_recorded_gps(act)
        if gps is not None:
            # Whether the ride has a route, for the Activities analysis filter (services/ride_data_status.py).
            fields['import_context'] = {**(existing.import_context if existing else {}), 'gps': gps}
        if wahoo_copy:
            # Retain the activity id and workout match. Replace Wahoo's summary
            # with Strava data so revoking Wahoo access can remove its data.
            fields.setdefault('elevation_m', None)
            fields['strava_id'] = strava_id
            fields['best_efforts'] = None
            fields['import_context'] = {'gps': gps} if gps is not None else {}
            Activity.objects.filter(pk=wahoo_copy.pk).update(**fields)
            updated_count += 1
        elif existing:
            Activity.objects.filter(pk=existing.pk).update(**fields)
            updated_count += 1
        else:
            Activity.objects.create(athlete=athlete, strava_id=strava_id, **fields)
            created_count += 1

    return {
        'status': 'success',
        'synced': len(activities_data),
        'new': created_count,
        'updated': updated_count
    }


def deauthorize(athlete):
    """Revokes the app's Strava grant. Best effort: local data is removed
    regardless, and a token Strava already revoked is not an error."""
    token = athlete.strava_access_token
    if not token or token == 'mock_access_token_abc123':
        return
    try:
        requests.post('https://www.strava.com/oauth/deauthorize', data={'access_token': token}, timeout=10)
    except requests.RequestException:
        pass


def _rides_with_strava_zones(athlete):
    """[(ride id, best_efforts)] for rides whose heart-rate zone record isn't known to use zones the rider entered.
    Told by whose zones were in force when the ride started: Strava's can have the same bounds as the rider's."""
    history = _zone_history(athlete)
    found = []
    for ride_id, started_at, efforts in athlete.activities.filter(best_efforts__has_key='heart_rate_zones').values_list(
            'pk', 'started_at', 'best_efforts'):
        in_force = next((row for row in reversed(history) if row.effective_at is None or row.effective_at <= started_at), None)
        record = efforts['heart_rate_zones']
        if in_force and in_force.rider_entered and isinstance(record, dict):   # any other shape goes
            zones = [[zone['min'], zone['max']] for zone in parse_heart_rate_zones(in_force.zones)]
            if zones and record.get('bounds') == zones:
                continue
        found.append((ride_id, efforts))
    return found


def _zone_history(athlete):
    return list(athlete.heart_rate_zone_history.order_by(F('effective_at').asc(nulls_first=True), 'id'))


def _keep_rider_zone_history(athlete):
    """Deletes Strava's zones from the history. Where they took over from the rider's own, a row without zones stays,
    so zones the rider removed don't come back into force."""
    kept = None
    for row in _zone_history(athlete):
        if not row.rider_entered:
            if not (kept and kept.zones):
                row.delete()
                continue
            row.zones, row.rider_entered = None, True
            row.save(update_fields=['zones', 'rider_entered'])
        if kept is None and row.effective_at:
            # The rider's first zones now stand for every earlier ride, as they would have without Strava.
            row.effective_at = None
            row.save(update_fields=['effective_at'])
        kept = row


@transaction.atomic
def purge_strava_data(athlete):
    """Removes the Strava link and everything imported through it: tokens,
    zones and Strava-sourced activities (Strava API Agreement: data obtained
    through the API is deleted when the athlete revokes access)."""
    locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
    # A Strava recording can also have been analyzed on a linked FIT import.
    from training.models import RecordedInterval
    RecordedInterval.objects.filter(activity__athlete=athlete, source='strava').delete()
    for ride in athlete.activities.exclude(source='strava').exclude(sensor_corrections={}):
        corrections = {key: state for key, state in ride.sensor_corrections.items() if not key.startswith('strava:')}
        if corrections != ride.sensor_corrections:
            athlete.activities.filter(pk=ride.pk).update(sensor_corrections=corrections)
    athlete.activities.filter(source='strava').delete()
    athlete.queued_strava_rides.all().delete()   # rides waiting for analysis (services/analysis_queue.py)
    athlete.activities.exclude(source='strava').update(strava_id=None, strava_gear_id='')
    athlete.bikes.update(strava_gear_id='')   # the bikes stay; their link to Strava gear goes with Strava's data
    rides_with_zones = _rides_with_strava_zones(athlete)   # read before the zone history changes
    athlete.strava_access_token = None
    athlete.strava_refresh_token = None
    athlete.strava_athlete_id = None
    athlete.strava_token_expires_at = None
    athlete.training_zones = rider_zones_only(locked.training_zones)   # `athlete` may predate a Profile save
    athlete.strava_history = None
    athlete.strava_purged_at = django_timezone.now()
    athlete.save(update_fields=['strava_access_token', 'strava_refresh_token', 'strava_athlete_id',
                                'strava_token_expires_at', 'training_zones', 'strava_history', 'strava_purged_at'])
    # Uploaded rides whose heart-rate zone records use Strava's zones lose those records; the rider's own stay.
    for ride_id, efforts in rides_with_zones:
        efforts.pop('heart_rate_zones', None)
        athlete.activities.filter(pk=ride_id).update(best_efforts=efforts)
    _keep_rider_zone_history(athlete)
