from django.contrib.auth import get_user_model
from django.db.models import Q
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from training.models import Athlete, CoachAthlete

EMAIL = 'demo_coach@example.com'
LEGACY_USERNAME = 'demo_coach'
PASSWORD = 'DemoCoach2024!'


class Command(BaseCommand):
    help = "Creates (or resets) a demo coach account and links it to the existing 'demo' athlete account."

    def add_arguments(self, parser):
        parser.add_argument('--allow-non-debug', action='store_true',
                            help='Run even with DEBUG off. The password is public, so never against production.')

    def handle(self, *args, allow_non_debug=False, **options):
        if not settings.DEBUG and not allow_non_debug:
            raise CommandError('DEBUG is off — this may be a production database. '
                               'Set DJANGO_DEBUG=true or pass --allow-non-debug.')
        User = get_user_model()

        # Reuses (and moves to email sign-in) an account seeded before it.
        user = User.objects.filter(Q(email=EMAIL) | Q(username=LEGACY_USERNAME)).first() or User()
        user.username = user.email = EMAIL
        user.set_password(PASSWORD)
        user.save()

        coach, _ = Athlete.objects.update_or_create(
            user=user,
            defaults={'name': 'Coach Demo', 'role': 'coach'},
        )

        demo_athlete = Athlete.objects.filter(user__username='demo').first()
        if demo_athlete:
            CoachAthlete.objects.update_or_create(coach=coach, athlete=demo_athlete, defaults={'status': 'active'})

        self.stdout.write(self.style.SUCCESS(f'Demo coach ready — email: {EMAIL}  password: {PASSWORD}'))
        if demo_athlete:
            self.stdout.write(f"Roster: linked to athlete '{demo_athlete.name}' (username: demo).")
        else:
            self.stdout.write(self.style.WARNING("No 'demo' athlete account found — roster will be empty until one is added."))
