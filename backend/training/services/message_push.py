"""Queue privacy-preserving browser alerts and deliver them through Web Push."""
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

TTL = timedelta(days=1)
PUSH_PAYLOAD = json.dumps({'title': 'SurgeIQ Lab', 'body': 'You have a new coaching update.'})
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
    ).values_list('pk', 'athlete_id'):
        subscriptions.setdefault(athlete_id, []).append(pk)
    MessagePushDelivery.objects.bulk_create([
        MessagePushDelivery(link_id=link, subscription_id=subscription, next_attempt_at=now)
        for link, athlete_id in recipients for subscription in subscriptions.get(athlete_id, [])
    ])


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
    active = CoachAthlete.objects.filter(pk=row.link_id, status='active', coach__role='coach').exists()
    if (not active or now - row.created_at >= TTL or not valid_endpoint(subscription.endpoint)
            or not subscription.athlete.user or not subscription.athlete.user.is_active):
        row.delete()
        return 'discarded'
    try:
        with PushSession() as session:
            session.trust_env = False
            webpush(subscription_info={'endpoint': subscription.endpoint,
                                      'keys': {'p256dh': subscription.p256dh, 'auth': subscription.auth}},
                    data=PUSH_PAYLOAD, vapid_private_key=settings.MESSAGE_PUSH_PRIVATE_KEY,
                    vapid_claims={'sub': settings.MESSAGE_PUSH_SUBJECT}, timeout=5,
                    ttl=int((TTL - (now - row.created_at)).total_seconds()), requests_session=session)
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
    row.next_attempt_at = min(row.created_at + TTL, now + timedelta(minutes=2 ** min(row.attempts, 8)))
    row.save(update_fields=['attempts', 'next_attempt_at'])
    return 'retry'
