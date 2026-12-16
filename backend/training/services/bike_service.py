"""Service reminders from the same rides and limits shown in the rider's bike profile."""
import json

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Q

from training.models import Athlete, BikePart, BikeServiceNotice, MessagePushDelivery
from .challenges import athlete_today, athlete_zone
from .equipment import limit_status, part_usage, rides_for

DUE = ('near', 'over')


def _limits(part, rides, today):
    km, hours = part_usage(part, rides, today)
    limits = []
    for metric, used, limit in (('km', km, part.limit_km), ('hours', hours, part.limit_hours)):
        status = limit_status(used, limit)
        if status in DUE:
            limits.append({'metric': metric, 'used': round(used, 1), 'limit': limit, 'status': status})
    return limits


def _part_name(part):
    label = part.get_kind_display()
    return f'{label} ({part.name})' if part.name else label


def part_path(part):
    return f'/profile#bike-part-{part.pk}'


def _active_parts(rider):
    return (BikePart.objects.filter(bike__athlete=rider, bike__retired=False, removed_on__isnull=True)
            .filter(Q(limit_km__isnull=False) | Q(limit_hours__isnull=False))
            .select_related('bike').order_by('bike__name', 'bike_id', 'kind', 'pk'))


def _due_parts(rider, today):
    bike_rides = {}
    for part in _active_parts(rider):
        part.bike.athlete = rider
        if part.bike_id not in bike_rides:
            bike_rides[part.bike_id] = rides_for(part.bike)
        limits = _limits(part, bike_rides[part.bike_id], today)
        if limits:
            yield part, limits


def today_reminders(rider):
    return [{'part_id': part.id, 'bike': part.bike.name, 'part': _part_name(part),
             'path': part_path(part), 'limits': limits}
            for part, limits in _due_parts(rider, athlete_today(rider))]


def recipients():
    return (Athlete.objects.filter(user__is_active=True, bikes__retired=False, bikes__parts__removed_on__isnull=True)
            .filter(Q(message_daily_email=True) | Q(message_push_subscriptions__isnull=False))
            .distinct().order_by('pk'))


def _channels(rider):
    from .message_push import public_key

    if not (rider.user and rider.user.is_active):
        return False, []
    email = bool(rider.message_daily_email and rider.email_verified_at and rider.user.email
                 and not getattr(rider, 'all_emails_off', False))
    browsers = (list(rider.message_push_subscriptions.values_list('pk', flat=True))
                if public_key() and getattr(rider, 'message_push', True) else [])
    return email, browsers


def _pending(rider, now, *, email, browsers):
    if not (email or browsers):
        return
    existing = BikeServiceNotice.objects.filter(part__bike__athlete=rider, part__removed_on__isnull=True,
                                               part__bike__retired=False)
    marked = {(notice.part_id, notice.metric, notice.limit): notice for notice in existing}
    for part, limits in _due_parts(rider, now.astimezone(athlete_zone(rider)).date()):
        for due in limits:
            notice = marked.get((part.id, due['metric'], due['limit']))
            if notice is None:
                notice = BikeServiceNotice(part=part, metric=due['metric'], limit=due['limit'])
            by_email = email and not notice.email_claimed
            by_push = bool(browsers) and not notice.push_queued
            if by_email or by_push:
                yield notice, due, by_email, by_push


def due_count(rider, now):
    email, browsers = _channels(rider)
    return sum(1 for _ in _pending(rider, now, email=email, browsers=browsers))


def _line(part, due):
    unit = 'km' if due['metric'] == 'km' else 'h'
    state = 'has reached' if due['status'] == 'over' else 'is nearing'
    return (f"{part.bike.name} · {_part_name(part)} {state} its service limit "
            f"({due['used']:g} of {due['limit']:g} {unit}).")


@transaction.atomic
def _claim(rider, now):
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
    if not (rider.user and rider.user.is_active):
        return rider, 0, []
    email, browsers = _channels(rider)
    alerts, email_lines, count = [], [], 0
    base = settings.FRONTEND_URL.rstrip('/')
    for notice, due, by_email, by_push in _pending(rider, now, email=email, browsers=browsers):
        notice.email_claimed |= by_email
        notice.push_queued |= by_push
        notice.save()
        count += 1
        if by_email:
            email_lines.extend((_line(notice.part, due), f'{base}{part_path(notice.part)}', ''))
        if by_push:
            alerts.extend(MessagePushDelivery(
                bike_service_notice=notice, subscription_id=browser, kind='bike_service', next_attempt_at=now,
            ) for browser in browsers)
    MessagePushDelivery.objects.bulk_create(alerts)
    return rider, count, email_lines


def send(rider, now):
    """Claim a limit once per channel. Browser delivery retries in the push queue. SMTP failures with an
    unknown outcome don't result in another email, as with the daily workout reminders."""
    rider, count, lines = _claim(rider, now)
    if lines:
        base = settings.FRONTEND_URL.rstrip('/')
        options = '/profile#notifications' if hasattr(rider, 'all_emails_off') else '/messages'
        lines.append(f'Manage notification settings at {base}{options}')
        if not send_mail('Bike service reminders | SurgeIQ Lab', '\n'.join(lines), None, [rider.user.email]):
            raise RuntimeError('the mail backend sent nothing')
    return count


def push_payload(notice, rider, now):
    """Recheck ownership, status and the exact limit before delivering a queued browser alert."""
    if notice is None or not getattr(rider, 'message_push', True):
        return None
    part = notice.part
    if part.bike.athlete_id != rider.id or part.bike.retired or part.removed_on:
        return None
    today = now.astimezone(athlete_zone(rider)).date()
    part.bike.athlete = rider
    for due in _limits(part, rides_for(part.bike), today):
        if due['metric'] == notice.metric and due['limit'] == notice.limit:
            return json.dumps({'title': 'Bike service reminder', 'body': _line(part, due),
                               'url': part_path(part), 'tag': f'surgeiq-bike-service-{notice.pk}'})
    return None
