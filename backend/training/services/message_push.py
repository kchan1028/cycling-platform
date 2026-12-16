"""Queue browser alerts and deliver them through Web Push: privacy-preserving coaching updates (no message
text), plus workout and bike service reminders and goal progress notices."""
import json
import re
from datetime import timedelta
from hashlib import sha256
from urllib.parse import urlsplit

import requests
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from pywebpush import WebPushException, webpush

from training.models import CoachAthlete, MessagePushDelivery, MessagePushSubscription
from training.services.calendar_feed import describe

TTL = timedelta(days=1)
# A workout reminder that can't be delivered within this long is dropped rather than arriving late.
REMINDER_TTL = timedelta(hours=6)
PUSH_PAYLOAD = json.dumps({'title': 'SurgeIQ Lab', 'body': 'You have a new coaching update.', 'url': '/messages'})
REMINDER_BODY_LENGTH = 240
PUSH_PATHS = {
    'fcm.googleapis.com': ('/fcm/send/', '/wp/'),
    'updates.push.services.mozilla.com': ('/wpush/', '/push/'),
    'web.push.apple.com': ('/',),
}


def public_key():
    if settings.MESSAGE_PUSH_PRIVATE_KEY and settings.MESSAGE_PUSH_SUBJECT:
        return settings.MESSAGE_PUSH_PUBLIC_KEY
    return ''


def valid_endpoint(endpoint):
    if re.search(r'[\s\\\x00-\x1f\x7f]', endpoint):
        return False
    try:
        url = urlsplit(endpoint)
        host = url.hostname or ''
        windows = re.fullmatch(r'wns[0-9]+-[a-z0-9-]+\.notify\.windows\.com', host)
        paths = ('/',) if windows else PUSH_PATHS.get(host, ())
        return (url.scheme == 'https' and url.netloc == host and not url.fragment and not url.query
                and any(url.path.startswith(path) and len(url.path) > len(path) for path in paths))
    except ValueError:
        return False


def fingerprint(endpoint):
    return sha256(endpoint.encode()).hexdigest()


def queue_push(recipients):
    """Create an alert per opted-in browser alongside the message transaction."""
    if not public_key():
        return
    now = timezone.now()
    subscriptions = {}
    for pk, athlete_id in MessagePushSubscription.objects.filter(
        athlete_id__in={athlete_id for _, athlete_id in recipients}, athlete__user__is_active=True,
        athlete__message_push=True,
    ).values_list('pk', 'athlete_id'):
        subscriptions.setdefault(athlete_id, []).append(pk)
    MessagePushDelivery.objects.bulk_create([
        MessagePushDelivery(link_id=link, subscription_id=subscription, next_attempt_at=now)
        for link, athlete_id in recipients for subscription in subscriptions.get(athlete_id, [])
    ])


def queue_workout(rider, workouts, kind):
    """An alert per workout for each of the rider's subscribed browsers (kind workout_today or workout_tomorrow)."""
    if not public_key():
        return
    now = timezone.now()
    MessagePushDelivery.objects.bulk_create([
        MessagePushDelivery(workout=workout, kind=kind, subscription_id=subscription, next_attempt_at=now)
        for subscription in MessagePushSubscription.objects.filter(athlete=rider).values_list('pk', flat=True)
        for workout in workouts
    ])


def workout_payload(workout, kind):
    from training.services.workout_reminders import workout_path  # imported here: that module queues through this one
    when = 'Today' if kind == 'workout_today' else 'Tomorrow'
    first, *rest = describe(workout)
    # The carbohydrate target before the targets, so a long description is cut in the targets instead.
    body = '\n'.join([first, *sorted(rest, key=lambda line: not line.startswith('Carbohydrate'))])
    if len(body) > REMINDER_BODY_LENGTH:
        body = body[:REMINDER_BODY_LENGTH - 1].rstrip() + '…'
    return json.dumps({'title': f'{when}: {workout.name}', 'body': body, 'url': workout_path(workout),
                       'tag': f'surgeiq-workout-{workout.pk}'})


def _still_wanted(row, now):
    """A coaching update while the rider still wants it and the relationship is active; a reminder while the rider still wants it and its
    workout is still planned for the day it's about."""
    if row.kind == 'message':
        return row.subscription.athlete.message_push and CoachAthlete.objects.filter(pk=row.link_id, status='active', coach__role='coach').exists()
    if row.kind in ('bike_service', 'goal'):
        return True   # the payload rechecks the bike or goal, the change and the recipient before sending
    from training.services.workout_reminders import still_due  # imported here: that module queues through this one
    workout = row.workout
    return bool(workout and workout.athlete_id == row.subscription.athlete_id and still_due(workout, row.kind, now))


def _expires(row):
    """When the alert is dropped: a day after a coaching update; six hours after a reminder, and never after the
    day it's about has begun (evening before) or ended (morning)."""
    if row.kind in ('message', 'bike_service', 'goal'):
        return row.created_at + TTL
    from training.services.workout_reminders import deadline
    return min(row.created_at + REMINDER_TTL, deadline(row.workout, row.kind))


class PushSession(requests.Session):
    def request(self, *args, **kwargs):
        kwargs['allow_redirects'] = False
        return super().request(*args, **kwargs)


@transaction.atomic
def deliver(delivery_id, now):
    row = MessagePushDelivery.objects.select_for_update().filter(pk=delivery_id, next_attempt_at__lte=now).first()
    if row is None:
        return 'skipped'
    subscription = row.subscription
    expires = _expires(row)
    if (now >= expires or not _still_wanted(row, now) or not valid_endpoint(subscription.endpoint)
            or not subscription.athlete.user or not subscription.athlete.user.is_active):
        row.delete()
        return 'discarded'
    if row.kind == 'bike_service':
        from training.services.bike_service import push_payload
        payload = push_payload(row.bike_service_notice, subscription.athlete, now)
    elif row.kind == 'goal':
        from training.services.goal_notices import push_payload as goal_payload
        payload = goal_payload(row.goal_notice, subscription.athlete, now)
    else:
        payload = PUSH_PAYLOAD if row.kind == 'message' else workout_payload(row.workout, row.kind)
    if payload is None:
        row.delete()
        return 'discarded'
    try:
        with PushSession() as session:
            session.trust_env = False
            webpush(subscription_info={'endpoint': subscription.endpoint,
                                      'keys': {'p256dh': subscription.p256dh, 'auth': subscription.auth}},
                    data=payload,
                    vapid_private_key=settings.MESSAGE_PUSH_PRIVATE_KEY,
                    vapid_claims={'sub': settings.MESSAGE_PUSH_SUBJECT}, timeout=5,
                    ttl=int((expires - now).total_seconds()), requests_session=session)
    except WebPushException as error:
        status = error.response.status_code if error.response is not None else None
        if status in (404, 410):
            subscription.delete()
            return 'expired'
        if status is not None and 300 <= status < 500 and status not in (401, 403, 429):
            row.delete()
            return 'discarded'
    except (requests.RequestException, ValueError, OSError):
        pass
    else:
        row.delete()
        return 'sent'
    row.attempts += 1
    row.next_attempt_at = min(expires, now + timedelta(minutes=2 ** min(row.attempts, 8)))
    row.save(update_fields=['attempts', 'next_attempt_at'])
    return 'retry'
