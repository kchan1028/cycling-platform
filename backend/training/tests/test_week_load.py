"""This Week's training load: planned and done load, and how fast the week
raises fitness, with a warning on a steep ramp."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.season_analysis import STEEP_RAMP, planned_load, season_load, week_load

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

    def test_todays_session_still_to_ride_counts_in_the_projection(self):
        sunday = WEEK + timedelta(days=6)
        Workout.objects.create(athlete=self.athlete, scheduled_date=sunday, name='Big ride', workout_type='Endurance',
                               duration_minutes=360, target_intensity=0.8)
        load = week_load(self.athlete, WEEK, sunday, datetime.combine(sunday, time(7), UTC), UTC)
        self.assertTrue(load['projected'])
        self.assertGreater(load['ramp'], 0)   # the 230-load ride lifts fitness
        self.assertEqual(load['done'], 0)    # but it isn't done yet

    def test_riding_that_starts_this_week_starts_from_no_fitness(self):
        Activity.objects.filter(athlete=self.athlete).delete()
        Activity.objects.create(athlete=self.athlete, name='First', sport_type='Ride', duration_seconds=3600, distance_km=30,
                                training_load=60, started_at=datetime.combine(WEEK, time(9), UTC))
        self.plan(7, 180, 0.85)
        monday = datetime.combine(WEEK, time(20), UTC)
        load = week_load(self.athlete, WEEK, WEEK, monday, UTC)
        self.assertEqual(load['fitness_start'], 0.0)
        self.assertTrue(load['steep'])

    def test_a_session_after_the_week_changes_nothing(self):
        self.plan(7, 60, 0.5)
        before = week_load(self.athlete, WEEK, TODAY, NOW, UTC)
        Workout.objects.create(athlete=self.athlete, scheduled_date=WEEK + timedelta(days=20), name='Later', workout_type='Endurance',
                               duration_minutes=300, target_intensity=0.9)
        self.assertEqual(week_load(self.athlete, WEEK, TODAY, NOW, UTC), before)

    def test_a_session_matched_to_todays_ride_is_counted_once(self):
        ride = Activity.objects.create(athlete=self.athlete, name='Done', sport_type='Ride', duration_seconds=7200, distance_km=60,
                                       training_load=120, started_at=datetime.combine(WEEK, time(8), UTC))
        Workout.objects.create(athlete=self.athlete, scheduled_date=WEEK, name='Ride', workout_type='Endurance',
                               duration_minutes=120, target_intensity=0.8, completed_activity=ride)
        monday = datetime.combine(WEEK, time(20), UTC)
        load = week_load(self.athlete, WEEK, WEEK, monday, UTC)
        self.assertEqual(load['done'], 120)
        self.assertFalse(load['projected'])   # nothing left to ride today

    def test_recorded_load_counts_duplicate_ride_imports_once(self):
        started = datetime.combine(WEEK, time(8), UTC)
        monday = datetime.combine(WEEK, time(20), UTC)
        Activity.objects.create(athlete=self.athlete, started_at=started, sport_type='Ride',
                                duration_seconds=3600, training_load=85, avg_power=200)
        baseline = season_load(self.athlete, WEEK, monday, UTC, start=WEEK)
        Activity.objects.create(athlete=self.athlete, started_at=started, sport_type='Ride',
                                duration_seconds=3600, training_load=40)

        self.assertEqual(baseline['days'][0]['recorded'], 85)
        self.assertEqual(baseline['power_rides'], 1)
        self.assertEqual(season_load(self.athlete, WEEK, monday, UTC, start=WEEK), baseline)
        self.assertEqual(week_load(self.athlete, WEEK, WEEK, monday, UTC)['done'], 85)

    def test_far_off_weeks_are_refused(self):
        self.client.force_login(self.athlete.user)
        for start in ('0001-02-01', '1999-12-31', '2101-01-03', '9999-12-31'):
            self.assertEqual(self.client.get('/api/training-week/', {'start': start}).status_code, 400, start)


class SeasonProjectionTests(TestCase):
    def test_a_session_with_no_load_makes_no_projection(self):
        from training.services.season_analysis import season_load
        user = get_user_model().objects.create_user('p@example.com', email='p@example.com', password='x')
        athlete = Athlete.objects.create(user=user, name='P', health_data_consent_at=timezone.now())
        Activity.objects.create(athlete=athlete, name='Ride', sport_type='Ride', duration_seconds=3600, distance_km=30,
                                training_load=40, started_at=datetime.combine(TODAY, time(9), UTC))
        Workout.objects.create(athlete=athlete, scheduled_date=TODAY + timedelta(days=3), name='Ride', workout_type='Endurance',
                               duration_minutes=60, target_intensity=0)
        season = season_load(athlete, TODAY, NOW, UTC, until=TODAY + timedelta(days=7))
        self.assertIsNone(season['projected_form'])
        self.assertFalse(any(day['projected'] for day in season['days']))
