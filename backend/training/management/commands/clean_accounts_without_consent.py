from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q

from training.models import Athlete
from training.services.health_withdrawal import forget_performance


class Command(BaseCommand):
    help = ('One-off: deletes the FTP, weight, their history, weekly summaries and saved figures of riders without '
            'training data consent, which a withdrawal left behind before it deleted them itself. Riders who never '
            "gave consent are included, because the two can't be told apart. Dry run unless --execute.")

    def add_arguments(self, parser):
        parser.add_argument('--execute', action='store_true', help='Actually delete.')

    def handle(self, *args, execute=False, **options):
        fields = Athlete._meta.get_field
        holding = (~Q(ftp=fields('ftp').default) | ~Q(weight_kg=fields('weight_kg').default) | Q(performance_data_confirmed=True)
                   | Q(plan_ftp__isnull=False) | Q(tested_power_model__isnull=False) | Q(settings_history__isnull=False)
                   | Q(weekly_summaries__isnull=False))
        found = list(Athlete.objects.filter(holding, health_data_consent_at__isnull=True).values_list('pk', flat=True).distinct())
        self.stdout.write(f'{len(found)} riders without consent have figures to delete' + ('' if execute else ' (dry run)'))
        if not execute:
            return
        for pk in found:
            with transaction.atomic():
                athlete = Athlete.objects.select_for_update().filter(pk=pk, health_data_consent_at__isnull=True).first()
                if athlete:   # else deleted, or gave consent, since the list was read
                    athlete.weekly_summaries.all().delete()
                    forget_performance(athlete)
