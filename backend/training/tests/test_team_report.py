"""A coach compares the whole team: compliance and goal races for everyone,
training numbers only for athletes who gave health-data consent."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Event, Workout
from training.services.challenges import athlete_today


class TeamReportTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.coach_user = users.create_user('team-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.ada = Athlete.objects.create(user=users.create_user('ada'), name='Ada', weight_kg=60,
                                          health_data_consent_at=timezone.now())
        self.bea = Athlete.objects.create(user=users.create_user('bea'), name='Bea')
        for athlete in (self.ada, self.bea):
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        self.client.force_login(self.coach_user)

    def report(self, **params):
        return self.client.get('/api/coach/team/', params)

    def test_each_athlete_has_compliance_and_a_goal_race_and_numbers_only_with_consent(self):
        today = athlete_today(self.ada)
        session = {'athlete': self.ada, 'workout_type': 'Endurance', 'duration_minutes': 60}
        Workout.objects.create(name='Done', scheduled_date=today - timedelta(days=3), status='completed', **session)
        Workout.objects.create(name='Missed', scheduled_date=today - timedelta(days=2), **session)
        Workout.objects.create(name='Too old', scheduled_date=today - timedelta(weeks=4), **session)   # 29 days ago
        Workout.objects.create(name='Draft', scheduled_date=today - timedelta(days=1), is_draft=True, **session)
        Workout.objects.create(name='Rest', scheduled_date=today - timedelta(days=1), athlete=self.ada, workout_type='Rest')
        Workout.objects.create(name='Later', scheduled_date=today + timedelta(days=1), **session)
        Workout.objects.create(name='Done today', scheduled_date=today, status='completed', **session)
        Workout.objects.create(name='Still to ride today', scheduled_date=today, **session)
        Event.objects.create(created_by=self.ada, athlete=self.ada, title='Nationals', event_type='race', priority='A',
                             event_date=today + timedelta(days=40))
        Activity.objects.create(athlete=self.ada, name='Ride', sport_type='Ride', duration_seconds=5400,
                                started_at=timezone.now() - timedelta(days=2), training_load=80,
                                best_efforts={'power': {'1200': {'value': 270}}})
        Activity.objects.create(athlete=self.ada, name='Old', sport_type='Ride', duration_seconds=3600,
                                started_at=timezone.now() - timedelta(days=120), best_efforts={'power': {'1200': {'value': 330}}})
        Activity.objects.create(athlete=self.bea, name='Ride', sport_type='Ride', duration_seconds=3600,
                                started_at=timezone.now() - timedelta(days=1), training_load=60)

        data = self.report().json()
        self.assertEqual(data['weeks'], 4)
        ada, bea = data['athletes']
        self.assertEqual(ada['athlete']['name'], 'Ada')
        self.assertEqual(ada['compliance'], {'completed': 2, 'planned': 3})
        self.assertEqual(ada['next_a_race'], {'title': 'Nationals', 'date': (today + timedelta(days=40)).isoformat()})
        performance = ada['performance']
        self.assertEqual((performance['hours'], performance['best_20min_watts'], performance['best_20min_wkg']), (1.5, 270, 4.5))
        self.assertGreater(performance['fitness'], 0)
        self.assertEqual((bea['consent'], bea['performance'], bea['next_a_race']), (False, None, None))

    def test_only_coaches_and_sensible_windows(self):
        self.assertEqual(self.report(weeks=0).status_code, 400)
        self.assertEqual(self.report(weeks=13).status_code, 400)
        self.assertEqual(self.report(weeks='month').status_code, 400)
        self.assertEqual(self.report(weeks=12).status_code, 200)
        CoachAthlete.objects.filter(athlete=self.bea).update(status='pending')
        self.assertEqual([row['athlete']['name'] for row in self.report().json()['athletes']], ['Ada'])
        self.client.force_login(self.ada.user)
        self.assertEqual(self.report().status_code, 403)
