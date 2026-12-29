from django.core.management.base import BaseCommand
from django.db import transaction

from training.models import Athlete
from training.services.health_withdrawal import forget_performance, holds_performance


class Command(BaseCommand):
    help = ('One-off: deletes the FTP, weight, their history, weekly summaries and saved figures of riders without '
            'training data consent, which a withdrawal left behind before it deleted them itself. Each rider is cleaned '
            'once, so what they type afterwards stays. Riders who never '
            "gave consent are included, because the two can't be told apart. Dry run unless --execute.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually delete.')

    def handle(self, *args, execute=False, **options):
        left = Athlete.objects.filter(health_data_consent_at__isnull=True, figure_deletions=0)   # else already deleted
        found = [athlete.pk for athlete in left.iterator()
                 if holds_performance(athlete) or athlete.weekly_summaries.exists()]
        self.stdout.write(f'{len(found)} riders without consent have figures to delete' + ('' if execute else ' (dry run)'))
        if not execute:
            return
        for pk in found:
            with transaction.atomic():
                athlete = left.select_for_update().filter(pk=pk).first()
                if athlete:   # else deleted, or gave consent, since the list was read
                    athlete.weekly_summaries.all().delete()
                    forget_performance(athlete)
