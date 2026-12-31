from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q
from django.utils import timezone

from training.services import garmin, invites, wahoo
from training.services.strava import deauthorize

INACTIVE_AFTER_DAYS = 730   # 24 months without signing in
NOTICE_DAYS = 30            # warned this long before deletion


class Command(BaseCommand):
    help = ('Retention: clears expired sessions, deletes invite requests unanswered for 90 days, emails accounts inactive for 23 months, and deletes '
            'accounts inactive for 24 months that were warned at least 30 days ago. '
            'Dry run unless --execute. Schedule daily (see docs/compliance/retention.md).')

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually send notices and delete.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        User = get_user_model()
        last_seen = Q(last_login__lt=now - timedelta(days=INACTIVE_AFTER_DAYS - NOTICE_DAYS)) | \
            Q(last_login__isnull=True, date_joined__lt=now - timedelta(days=INACTIVE_AFTER_DAYS - NOTICE_DAYS))
        candidates = User.objects.filter(last_seen, is_staff=False, is_superuser=False).select_related('athlete')

        to_warn, to_delete = [], []
        for user in candidates:
            athlete = getattr(user, 'athlete', None)
            notice = athlete.retention_notice_sent_at if athlete else None
            seen = user.last_login or user.date_joined
            if notice and notice > seen and notice <= now - timedelta(days=NOTICE_DAYS):
                to_delete.append(user)
            elif not notice or notice <= seen:
                to_warn.append(user)

        old_requests = invites.expired_requests(now)
        self.stdout.write(f'{len(to_warn)} to warn, {len(to_delete)} to delete, '
                          f'{old_requests.count()} old invite requests to delete' + ('' if execute else ' (dry run)'))
        if not execute:
            return

        call_command('clearsessions')
        old_requests.delete()
        failed = 0
        for user in to_warn:
            # The 30 days start only once the warning has been sent; a failed one is tried again next run. An account
            # with no email address can't be warned, so it counts as failed and is left for the owner to deal with.
            if not (user.email and self.warn(user)):
                failed += 1
                continue
            if hasattr(user, 'athlete'):
                user.athlete.retention_notice_sent_at = now
                user.athlete.save(update_fields=['retention_notice_sent_at'])
        for user in to_delete:
            if hasattr(user, 'athlete'):
                deauthorize(user.athlete)
                garmin.deregister(user.athlete)
                wahoo.deauthorize(user.athlete)
            user.delete()
        if failed:   # after the deletions, so the owner hears of it without holding them up
            raise CommandError(f'{failed} deletion warning(s) could not be sent')

    def warn(self, user):
        try:
            return bool(send_mail(
                'Your SurgeIQ Lab account will be deleted in 30 days',
                'You haven’t signed in to SurgeIQ Lab for nearly two years. To limit how long we keep '
                'personal data, the account and its training data will be deleted in 30 days. '
                'Sign in before then to keep it.',
                None, [user.email],
            ))
        except Exception as error:  # one bad address or mail error mustn't stop the other warnings
            self.stderr.write(f'User {user.pk}: {error.__class__.__name__}')
            return False
