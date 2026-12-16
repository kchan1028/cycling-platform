from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from training.services import goal_notices


class Command(BaseCommand):
    help = ("Notice goals that were reached, fell behind or have a month left, and tell the opted-in rider and "
            "coaches once per change. Dry run unless --execute. Run daily. Browser alerts are queued for "
            "send_message_push.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Record the changes, send email and queue browser alerts.')

    def handle(self, *args, execute=False, **options):
        now = timezone.now()
        if not execute:
            due = sum(goal_notices.due_count(goal, now) for goal in goal_notices.goals_to_check(now).iterator())
            self.stdout.write(f'{due} goal notices due (dry run)')
            return
        goal_notices.prune(now)
        sent = failed = 0
        for goal_id in goal_notices.goals_to_check(now).values_list('pk', flat=True).iterator():
            try:
                sent += goal_notices.send(goal_id, now)
            except Exception as error:  # report failure without stopping other goals
                failed += 1
                self.stderr.write(f'Goal {goal_id}: {error.__class__.__name__}')
        self.stdout.write(f'Sent or queued {sent} goal notices')
        if failed:
            raise CommandError(f'Goal notices failed for {failed} goal(s)')
