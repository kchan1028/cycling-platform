from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import workout_reminders


class Command(BaseCommand):
    help = ("Sends riders' opt-in workout reminders: the morning one for the day's sessions and the evening one "
            "before a long or key session, in each rider's time zone. Dry run unless --execute. Schedule hourly; "
            "a rerun never sends a reminder twice. Browser alerts are queued for send_message_push.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually send the reminders.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        riders = list(workout_reminders.recipients())
        if not execute:
            due = sum(len(workout_reminders.due(rider, now)) for rider in riders)
            self.stdout.write(f'{due} workout reminders due for {len(riders)} opted-in riders (dry run)')
            return
        sent = failed = 0
        for rider in riders:
            try:
                sent += workout_reminders.send(rider, now)
            except Exception as error:  # one bad address or mail error mustn't stop the other riders' reminders
                failed += 1
                self.stderr.write(f'Rider {rider.id}: {error.__class__.__name__}')
        self.stdout.write(f'Sent {sent} workout reminders to {len(riders)} opted-in riders'
                          + (f', {failed} failed' if failed else ''))
        if failed:
            raise CommandError(f'{failed} workout reminder(s) failed')
