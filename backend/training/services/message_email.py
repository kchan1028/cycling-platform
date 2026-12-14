"""Opt-in daily reminders for messages sent to an athlete by their coaches."""
from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from training.models import Athlete, CoachNote, TeamAnnouncement
from training.services.challenges import athlete_zone
from training.services.coach_email import _day_bounds, unchecked_days
from training.services.messaging import links_for


def recipients():
    return Athlete.objects.filter(coaches__status='active', message_daily_email=True, email_verified_at__isnull=False,
                                  user__is_active=True).exclude(user__email='').distinct().order_by('pk')


def due_count(rider, now):
    days = unchecked_days(rider, rider.message_email_checked_at, now)
    if not days:
        return 0
    start, end = _day_bounds(rider, days)
    links = links_for(rider).filter(athlete=rider)
    notes = CoachNote.objects.filter(link__in=links, from_coach=True, created_at__gte=start, created_at__lt=end).count()
    announcements = TeamAnnouncement.objects.filter(recipients__in=links, created_at__gte=start,
                                                     created_at__lt=end).distinct().count()
    return notes + announcements


@transaction.atomic
def send(rider, now):
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
    if not (rider.message_daily_email and rider.email_verified_at and rider.user
            and rider.user.is_active and rider.user.email):
        return False
    zone = athlete_zone(rider)
    if rider.message_email_checked_at and rider.message_email_checked_at.astimezone(zone).date() >= now.astimezone(zone).date():
        return False
    count = due_count(rider, now)
    if count:
        url = f"{settings.FRONTEND_URL.rstrip('/')}/messages"
        updates = 'one coaching update' if count == 1 else f'{count} coaching updates'
        body = (f'You have {updates} from your coaches.\n\nOpen Messages: {url}\n\n'
                f'Turn off daily message emails in Messages: {url}')
        if not send_mail('Your daily coaching updates | SurgeIQ Lab', body, None, [rider.user.email]):
            raise RuntimeError('the mail backend sent nothing')
    rider.message_email_checked_at = now
    rider.save(update_fields=['message_email_checked_at'])
    return bool(count)
