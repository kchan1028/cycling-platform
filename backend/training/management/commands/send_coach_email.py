from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import coach_email


class Command(BaseCommand):
    help = ("Emails each coach what needs attention across their athletes, only when there is something "
            "to act on. Dry run unless --execute. Schedule daily, early morning.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually send the emails.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        coaches = list(coach_email.coaches())
        if not execute:
            due = sum(1 for coach in coaches if coach_email.digest(coach, now))
            self.stdout.write(f'{due} of {len(coaches)} coaches have something to act on (dry run)')
            return
        sent = failed = 0
        for coach in coaches:
            try:
                sent += coach_email.send(coach, now)
            except Exception as error:  # one bad address or mail error mustn't stop the other coaches' emails
                failed += 1
                self.stderr.write(f'Coach {coach.id}: {error.__class__.__name__}: {error}')
        self.stdout.write(f'Sent {sent} of {len(coaches)} coaches an email' + (f', {failed} failed' if failed else ''))
        if failed:  # a non-zero exit, so the scheduler reports a mail outage
            raise CommandError(f'{failed} coach email(s) failed')
