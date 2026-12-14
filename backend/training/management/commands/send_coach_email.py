from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import coach_email, message_email


class Command(BaseCommand):
    help = ("Emails each coach what needs attention across their athletes, only when there is something "
            "to act on. Dry run unless --execute. Schedule daily, early morning.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually send the emails.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        coaches = list(coach_email.coaches())
        riders = list(message_email.recipients())
        if not execute:
            due = sum(1 for coach in coaches if coach_email.digest(coach, now))
            self.stdout.write(f'{due} of {len(coaches)} coaches have something to act on (dry run)')
            if riders:
                self.stdout.write(f'{sum(bool(message_email.due_count(rider, now)) for rider in riders)} '
                                  f'of {len(riders)} riders have coaching updates (dry run)')
            return
        sent = failed = 0
        for coach in coaches:
            try:
                sent += coach_email.send(coach, now)
            except Exception as error:  # one bad address or mail error mustn't stop the other coaches' emails
                failed += 1
                self.stderr.write(f'Coach {coach.id}: {error.__class__.__name__}: {error}')
        self.stdout.write(f'Sent {sent} of {len(coaches)} coaches an email' + (f', {failed} failed' if failed else ''))
        rider_sent = rider_failed = 0
        for rider in riders:
            try:
                rider_sent += message_email.send(rider, now)
            except Exception as error:
                rider_failed += 1
                self.stderr.write(f'Rider {rider.id}: {error.__class__.__name__}')
        if riders:
            self.stdout.write(f'Sent {rider_sent} of {len(riders)} riders a coaching update')
        if failed or rider_failed:
            reasons = []
            if failed:
                reasons.append(f'{failed} coach email(s) failed')
            if rider_failed:
                reasons.append(f'{rider_failed} athlete message email(s) failed')
            raise CommandError(', '.join(reasons))
