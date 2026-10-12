from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from training.models import Athlete, CoachAthlete

DEFAULT_PASSWORD = 'TestUser2024!'

# Cycled through so seeded athletes don't all share one profile.
ATHLETE_PROFILES = [
    {'ftp': 210, 'weight_kg': 62, 'weekly_hours': 6, 'primary_goal': 'Gran fondo', 'gender': 'woman', 'home_location': 'Denver, CO'},
    {'ftp': 285, 'weight_kg': 74, 'weekly_hours': 10, 'primary_goal': 'Criterium', 'gender': 'man', 'home_location': 'Boulder, CO'},
    {'ftp': 240, 'weight_kg': 68, 'weekly_hours': 8, 'primary_goal': 'Road racing', 'gender': 'nonbinary', 'home_location': 'Denver, CO'},
    {'ftp': 320, 'weight_kg': 80, 'weekly_hours': 14, 'primary_goal': 'Time trial', 'gender': 'man', 'home_location': 'Oakland, CA'},
    {'ftp': 190, 'weight_kg': 58, 'weekly_hours': 5, 'primary_goal': 'Build fitness', 'gender': 'undisclosed', 'home_location': 'Berkeley, CA'},
    {'ftp': 265, 'weight_kg': 70, 'weekly_hours': 9, 'primary_goal': 'Hill climb', 'gender': 'woman', 'home_location': 'Oakland, CA'},
]


class Command(BaseCommand):
    help = ("Creates (or resets) test coach and athlete accounts (test_coach_N@example.com / test_athlete_N@example.com) "
            "and splits the athletes across the coaches' rosters. Refuses to run when DEBUG is off.")

    def add_arguments(self, parser):
        parser.add_argument('--coaches', type=int, default=2)
        parser.add_argument('--athletes', type=int, default=6)
        parser.add_argument('--password', default=DEFAULT_PASSWORD)
        parser.add_argument('--allow-non-debug', action='store_true',
                            help='Run even with DEBUG off (e.g. against a shared staging database).')

    def handle(self, *args, coaches, athletes, password, allow_non_debug, **options):
        if not settings.DEBUG and not allow_non_debug:
            raise CommandError('DEBUG is off — this may be a production database. '
                               'Set DJANGO_DEBUG=true or pass --allow-non-debug.')
        if coaches < 0 or athletes < 0:
            raise CommandError('--coaches and --athletes must be zero or more.')

        User = get_user_model()

        def account(handle, name, role, profile=None):
            # Reuses (and moves to email sign-in) accounts seeded under the old
            # usernames, keeping their coach links and training data.
            email = f'{handle}@example.com'
            user = User.objects.filter(Q(email=email) | Q(username=handle)).first() or User()
            user.username = user.email = email
            user.set_password(password)
            user.save()
            athlete, _ = Athlete.objects.update_or_create(
                user=user, defaults={'name': name, 'role': role, **(profile or {})},
            )
            return athlete

        coach_objs = [account(f'test_coach_{i}', f'Test Coach {i}', 'coach') for i in range(1, coaches + 1)]
        athlete_objs = [
            account(f'test_athlete_{i}', f'Test Athlete {i}', 'athlete',
                    {**ATHLETE_PROFILES[(i - 1) % len(ATHLETE_PROFILES)], 'performance_data_confirmed': True})
            for i in range(1, athletes + 1)
        ]

        for index, athlete in enumerate(athlete_objs):
            if coach_objs:
                CoachAthlete.objects.update_or_create(coach=coach_objs[index % len(coach_objs)], athlete=athlete, defaults={'status': 'active'})

        self.stdout.write(self.style.SUCCESS(
            f'Seeded {len(coach_objs)} coach(es) and {len(athlete_objs)} athlete(s) — password: {password}'))
        for coach in coach_objs:
            roster = ', '.join(link.athlete.user.email for link in coach.coached_athletes.select_related('athlete__user'))
            self.stdout.write(f'  {coach.user.email}: {roster or "(no athletes)"}')
