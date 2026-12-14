from collections import Counter

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.models import MessagePushDelivery
from training.services.message_push import deliver, public_key


class Command(BaseCommand):
    help = 'Deliver queued coaching alerts to subscribed browsers. Dry run unless --execute.'

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true')
        parser.add_argument('--limit', type=int, default=100)

    def handle(self, *args, execute=False, limit=100, **options):
        if not 1 <= limit <= 500:
            raise CommandError('Choose a limit from 1 to 500.')
        now = timezone.now()
        queue = MessagePushDelivery.objects.filter(next_attempt_at__lte=now).order_by('next_attempt_at', 'id')
        if not execute:
            self.stdout.write(f'{queue.count()} coaching alerts due (dry run)')
            return
        if not public_key():
            raise CommandError('Configure Web Push keys and a subject before sending alerts.')
        results = Counter(deliver(pk, now) for pk in list(queue.values_list('pk', flat=True)[:limit]))
        self.stdout.write(', '.join(f'{amount} {outcome}' for outcome, amount in sorted(results.items()))
                          or 'No coaching alerts due.')
