import json
import sys

from django.core.management.base import BaseCommand, CommandError

from training.models import Athlete
from training.services.coaching.persist import ImportRefused, import_strava


class Command(BaseCommand):
    help = ("Imports a Strava MCP export (activities + zones, JSON) into an athlete's account. "
            "Used by the weekly-training-plan skill; see .claude/skills/weekly-training-plan/SKILL.md for the format.")

    def add_arguments(self, parser):
        parser.add_argument('--email', required=True, help="The athlete's login email.")
        parser.add_argument('--file', required=True, help="Path to the JSON export, or '-' to read stdin.")

    def handle(self, *args, email, file, **options):
        athlete = Athlete.objects.filter(user__email__iexact=email.strip()).first()
        if not athlete:
            raise CommandError(f'No athlete account uses {email}.')
        try:
            payload = json.load(sys.stdin if file == '-' else open(file, encoding='utf-8'))
        except (OSError, ValueError) as exc:
            raise CommandError(f'Could not read the export: {exc}')
        if not isinstance(payload, dict) or not isinstance(payload.get('activities'), list):
            raise CommandError('The export must be an object with an "activities" list.')
        try:
            result = import_strava(athlete, payload)
        except ImportRefused as exc:
            raise CommandError(str(exc))
        self.stdout.write(self.style.SUCCESS(f"Imported {result['created']} new and updated {result['updated']} activities."))
        for line in result['skipped']:
            self.stdout.write(self.style.WARNING(f'Skipped {line}'))
