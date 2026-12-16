from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import bike_service


class Command(BaseCommand):
    help = ("Check active bikes for service limits. Dry run unless --execute. "
            "Run daily. Browser alerts are queued for send_message_push.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Send email and queue browser alerts.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        if not execute:
            due = sum(bike_service.due_count(rider, now) for rider in bike_service.recipients().iterator())
            self.stdout.write(f'{due} bike service reminders due (dry run)')
            return
        sent = failed = 0
        for rider in bike_service.recipients().iterator():
            try:
                sent += bike_service.send(rider, now)
            except Exception as error:  # report failure without stopping other riders
                failed += 1
                self.stderr.write(f'Rider {rider.id}: {error.__class__.__name__}')
        self.stdout.write(f'Sent or queued {sent} bike service reminders')
        if failed:
            raise CommandError(f'Bike service reminders failed for {failed} rider(s)')
