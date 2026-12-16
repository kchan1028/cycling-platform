from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import weekly_summary


class Command(BaseCommand):
    help = ("Makes riders' opt-in weekly summaries on Sunday from 19:00 to 23:59 in each rider's time zone, for "
            "Today and/or by email, and deletes summaries over eight weeks old. Dry run unless --execute. "
            "Schedule hourly; a rerun never makes a week's summary twice.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually make and send the summaries.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        riders = list(weekly_summary.recipients())
        if not execute:
            due = sum(weekly_summary.due_week(rider, now) is not None for rider in riders)
            self.stdout.write(f'{due} weekly summaries due for {len(riders)} opted-in riders (dry run)')
            return
        made = failed = 0
        for rider in riders:
            try:
                made += weekly_summary.send(rider, now)
            except Exception as error:  # one bad address or mail error mustn't stop the other riders' summaries
                failed += 1
                self.stderr.write(f'Rider {rider.id}: {error.__class__.__name__}')
        pruned = weekly_summary.prune(now.date())
        self.stdout.write(f'Made {made} weekly summaries for {len(riders)} opted-in riders'
                          + (f', {failed} failed' if failed else '') + (f'; deleted {pruned} old ones' if pruned else ''))
        if failed:
            raise CommandError(f'{failed} weekly summary email(s) failed')
