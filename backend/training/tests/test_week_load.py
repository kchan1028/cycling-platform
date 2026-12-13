"""This Week's training load: planned and done load, and how fast the week
raises fitness, with a warning on a steep ramp."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.season_analysis import STEEP_RAMP, planned_load, week_load

WEEK = date(2026, 10, 5)   # a Monday
TODAY = WEEK - timedelta(days=1)
UTC = dt_timezone.utc
NOW = datetime.combine(TODAY, time(20), UTC)


class WeekLoadTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('load@example.com', email='load@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='Load', health_data_consent_at=timezone.now())
        # Six weeks of an hour a day at load 40, so fitness has settled near 25.
        for offset in range(1, 43):
            Activity.objects.create(athlete=self.athlete, name='Ride', sport_type='Ride', duration_seconds=3600, distance_km=30,
                                    training_load=40, started_at=datetime.combine(TODAY - timedelta(days=offset - 1), time(9), UTC))

    def plan(self, days, minutes, intensity):
        for offset in range(days):
            Workout.objects.create(athlete=self.athlete, scheduled_date=WEEK + timedelta(days=offset), name='Ride',
                                   workout_type='Endurance', duration_minutes=minutes, target_intensity=intensity)

    def test_planned_load_is_hours_times_intensity_squared(self):
        self.assertEqual(round(planned_load(120, 0.8, 'Endurance')), 128)
        self.assertEqual(planned_load(60, 0, 'Endurance'), 0)

    def test_a_steady_week_holds_fitness(self):
        self.plan(7, 60, 0.5)   # 25 a day, about the fitness six weeks at 40 a day built
        load = week_load(self.athlete, WEEK, TODAY, NOW, UTC)
        self.assertEqual(load['planned'], round(7 * planned_load(60, 0.5, 'Endurance')))
        self.assertEqual(load['done'], 0)
        self.assertTrue(load['projected'])
        self.assertLess(abs(load['ramp']), 2)
        self.assertFalse(load['steep'])

    def test_a_big_jump_is_a_steep_ramp(self):
        self.plan(7, 180, 0.85)   # about 217 a day
        load = week_load(self.athlete, WEEK, TODAY, NOW, UTC)
        self.assertGreater(load['ramp'], STEEP_RAMP)
        self.assertTrue(load['steep'])
        self.assertAlmostEqual(load['fitness_end'] - load['fitness_start'], load['ramp'], places=1)

    def test_no_rides_means_no_ramp(self):
        Activity.objects.filter(athlete=self.athlete).delete()
        self.plan(3, 60, 0.65)
        load = week_load(self.athlete, WEEK, TODAY, NOW, UTC)
        self.assertIsNone(load['ramp'])
        self.assertFalse(load['steep'])

    def test_the_week_response_carries_load_only_with_consent(self):
        self.client.force_login(self.athlete.user)
        self.assertIn('ramp', self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['load'])
        self.athlete.health_data_consent_at = None
        self.athlete.save()
        self.assertIsNone(self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['load'])
