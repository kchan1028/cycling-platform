from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from training.models import Athlete, CoachAthlete

USERNAME = 'demo_coach'
PASSWORD = 'DemoCoach2024!'


class Command(BaseCommand):
    help = "Creates (or resets) a demo coach account and links it to the existing 'demo' athlete account."

    def handle(self, *args, **options):
        User = get_user_model()

        user, _ = User.objects.get_or_create(username=USERNAME)
        user.set_password(PASSWORD)
        user.save()

        coach, _ = Athlete.objects.update_or_create(
            user=user,
            defaults={'name': 'Coach Demo', 'role': 'coach'},
        )

        demo_athlete = Athlete.objects.filter(user__username='demo').first()
        if demo_athlete:
            CoachAthlete.objects.update_or_create(coach=coach, athlete=demo_athlete, defaults={'status': 'active'})

        self.stdout.write(self.style.SUCCESS(f'Demo coach ready — username: {USERNAME}  password: {PASSWORD}'))
        if demo_athlete:
            self.stdout.write(f"Roster: linked to athlete '{demo_athlete.name}' (username: demo).")
        else:
            self.stdout.write(self.style.WARNING("No 'demo' athlete account found — roster will be empty until one is added."))
