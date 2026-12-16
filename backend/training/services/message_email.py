"""Opt-in daily reminders for messages sent to an athlete by their coaches."""
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count

from training.models import Athlete, CoachNote, TeamAnnouncement
from training.services.challenges import athlete_zone
from training.services.coach_email import _day_bounds, unchecked_days
from training.services.messaging import links_for
from training.services.notifications import settings_link


def recipients():
    return Athlete.objects.filter(coaches__status='active', message_daily_email=True, all_emails_off=False,
                                  email_verified_at__isnull=False,
                                  user__is_active=True).exclude(user__email='').distinct().order_by('pk')


def due_updates(rider, now):
    """[(count, path)] for coach messages and team announcements since the last check."""
    days = unchecked_days(rider, rider.message_email_checked_at, now)
    if not days:
        return []
    start, end = _day_bounds(rider, days)
    links = links_for(rider).filter(athlete=rider)
    notes = (CoachNote.objects.filter(link__in=links, from_coach=True, created_at__gte=start, created_at__lt=end)
             .values('link_id').annotate(count=Count('pk')).order_by('link_id'))
    items = [(row['count'], f"/messages?thread={row['link_id']}") for row in notes]
    announcements = TeamAnnouncement.objects.filter(recipients__in=links, created_at__gte=start,
                                                     created_at__lt=end).distinct().count()
    if announcements:
        items.append((announcements, '/messages?view=announcements'))
    return items


def due_count(rider, now):
    return sum(count for count, _path in due_updates(rider, now))


@transaction.atomic
def send(rider, now):
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
    if not (rider.message_daily_email and not rider.all_emails_off and rider.email_verified_at and rider.user
            and rider.user.is_active and rider.user.email):
        return False
    zone = athlete_zone(rider)
    if rider.message_email_checked_at and rider.message_email_checked_at.astimezone(zone).date() >= now.astimezone(zone).date():
        return False
    items = due_updates(rider, now)
    count = sum(item_count for item_count, _path in items)
    if count:
        base = settings.FRONTEND_URL.rstrip('/')
        updates = 'one coaching update' if count == 1 else f'{count} coaching updates'
        lines = [f'You have {updates} from your coaches.', '']
        for item_count, path in items:
            kind = 'team announcement' if path.endswith('announcements') else 'message'
            if item_count != 1:
                kind += 's'
            lines.append(f'- {item_count} {kind}: {base}{path}')
        lines += ['', f'Turn off daily message emails in Profile: {settings_link()}']
        body = '\n'.join(lines)
        if not send_mail('Your daily coaching updates | SurgeIQ Lab', body, None, [rider.user.email]):
            raise RuntimeError('the mail backend sent nothing')
    rider.message_email_checked_at = now
    rider.save(update_fields=['message_email_checked_at'])
    return bool(count)
