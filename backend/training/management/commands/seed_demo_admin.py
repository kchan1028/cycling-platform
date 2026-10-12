from django.contrib.auth import get_user_model
from django.db.models import Q
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from training.models import Athlete

EMAIL = 'demo_admin@example.com'
LEGACY_USERNAME = 'demo_admin'
PASSWORD = 'DemoAdmin2024!'


class Command(BaseCommand):
    help = "Creates (or resets) a demo admin account for trying the event-announcement flow."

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

        Athlete.objects.update_or_create(
            user=user,
            defaults={'name': 'Admin Demo', 'role': 'admin'},
        )

        self.stdout.write(self.style.SUCCESS(f'Demo admin ready — email: {EMAIL}  password: {PASSWORD}'))
