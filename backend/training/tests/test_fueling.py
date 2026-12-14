"""Each planned ride carries a carbohydrate target that rises with its length and intensity."""
from datetime import date

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, Workout
from training.services.coaching.persist import session_json
from training.services.fueling import carb_target


class CarbTargetTests(TestCase):
    def test_short_rides_strength_and_rest_need_no_fuel(self):
        self.assertIsNone(carb_target('Threshold', 55, 0.9))
        self.assertIsNone(carb_target('Strength', 90, 0.7))
        self.assertIsNone(carb_target('Rest', 0, 0))

    def test_the_target_rises_with_length_and_intensity(self):
        self.assertEqual(carb_target('Endurance', 90, 0.65), {'per_hour': 30, 'total': 45})
        self.assertEqual(carb_target('Threshold', 90, 0.75), {'per_hour': 60, 'total': 90})
        self.assertEqual(carb_target('Endurance', 150, 0.65), {'per_hour': 60, 'total': 150})
        self.assertEqual(carb_target('Sweet Spot', 150, 0.8), {'per_hour': 75, 'total': 190})
        self.assertEqual(carb_target('Endurance', 240, 0.65), {'per_hour': 75, 'total': 300})
        self.assertEqual(carb_target('Race', 240, 0.85), {'per_hour': 90, 'total': 360})

    def test_a_type_without_a_level_uses_its_target_intensity(self):
        self.assertEqual(carb_target('Group ride', 120, 0.72)['per_hour'], 60)   # moderate
        self.assertEqual(carb_target('Group ride', 90, 0.6)['per_hour'], 30)     # easy


class FuelingInResponsesTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('fuel-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider')
        self.client.force_login(user)
        self.ride = Workout.objects.create(athlete=self.athlete, scheduled_date=date(2027, 3, 13), name='Long ride',
                                           workout_type='Endurance', duration_minutes=180, target_intensity=0.65)

    def test_calendar_workouts_and_week_sessions_carry_the_target(self):
        workouts = self.client.get('/api/workouts/').json()
        self.assertEqual(workouts[0]['fueling'], {'per_hour': 75, 'total': 225})
        self.assertEqual(session_json(self.ride, date(2027, 3, 10))['fueling'], {'per_hour': 75, 'total': 225})


class RideFuelingTests(TestCase):
    """Riders log the carbohydrate they took on a long ride and see it beside the planned target."""

    def setUp(self):
        from django.utils import timezone
        from training.models import Activity
        user = get_user_model().objects.create_user('fuel-log')
        self.athlete = Athlete.objects.create(user=user, name='Rider')
        self.client.force_login(user)
        self.ride = Activity.objects.create(athlete=self.athlete, sport_type='Ride', duration_seconds=3 * 3600,
                                            started_at=timezone.now())
        Workout.objects.create(athlete=self.athlete, scheduled_date=date(2027, 3, 13), name='Long ride',
                               workout_type='Endurance', duration_minutes=180, target_intensity=0.65,
                               completed_activity=self.ride)

    def log(self, body):
        return self.client.put(f'/api/activities/{self.ride.pk}/carbs/', body, content_type='application/json')

    def fueling(self):
        return self.client.get(f'/api/activities/{self.ride.pk}/').json()['fueling']

    def test_an_unlogged_ride_shows_its_target_and_no_intake(self):
        self.assertEqual(self.fueling(), {'target': {'per_hour': 75, 'total': 225}, 'carbs_g': None, 'per_hour': None})

    def test_logged_grams_give_a_total_and_an_hourly_rate(self):
        response = self.log({'carbs_g': 180})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'target': {'per_hour': 75, 'total': 225}, 'carbs_g': 180, 'per_hour': 60})
        self.assertEqual(self.fueling()['carbs_g'], 180)

    def test_zero_is_a_record_and_null_clears_it(self):
        self.log({'carbs_g': 0})
        self.assertEqual((self.fueling()['carbs_g'], self.fueling()['per_hour']), (0, 0))
        self.log({'carbs_g': None})
        self.assertIsNone(self.fueling()['carbs_g'])

    def test_bad_entries_are_refused(self):
        for body in ({'carbs_g': -5}, {'carbs_g': 2500}, {'carbs_g': 'lots'}, {}, {'carbs_g': 50, 'rpe': 5}):
            self.assertEqual(self.log(body).status_code, 400, body)
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.carbs_g)

    def test_short_rides_without_a_plan_and_non_rides_have_no_fueling(self):
        from training.models import Activity
        self.ride.planned_workouts.update(completed_activity=None)
        Activity.objects.filter(pk=self.ride.pk).update(duration_seconds=45 * 60)
        self.assertIsNone(self.fueling())
        Activity.objects.filter(pk=self.ride.pk).update(duration_seconds=3 * 3600, sport_type='Run')
        self.assertIsNone(self.fueling())
        self.assertEqual(self.log({'carbs_g': 40}).status_code, 400)

    def test_a_long_ride_without_a_plan_still_takes_a_log(self):
        self.ride.planned_workouts.update(completed_activity=None)
        self.assertEqual(self.log({'carbs_g': 150}).json(), {'target': None, 'carbs_g': 150, 'per_hour': 50})

    def test_another_riders_ride_cannot_be_logged(self):
        other = get_user_model().objects.create_user('other-rider')
        Athlete.objects.create(user=other, name='Other')
        self.client.force_login(other)
        self.assertEqual(self.log({'carbs_g': 100}).status_code, 404)

    def test_the_ride_list_reads_linked_workouts_in_one_query(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        from training.models import Activity
        for _ in range(3):
            Activity.objects.create(athlete=self.athlete, sport_type='Ride', duration_seconds=7200,
                                    started_at=self.ride.started_at)
        with CaptureQueriesContext(connection) as queries:
            self.client.get('/api/activities/')
        self.assertEqual(sum('training_workout' in query['sql'] for query in queries.captured_queries), 1)

    def test_a_short_unplanned_ride_takes_no_new_log_but_an_old_one_can_be_cleared(self):
        from training.models import Activity
        Activity.objects.filter(pk=self.ride.pk).update(duration_seconds=45 * 60, carbs_g=30)
        self.ride.planned_workouts.update(completed_activity=None)
        self.assertEqual(self.fueling(), {'target': None, 'carbs_g': 30, 'per_hour': 40})
        self.assertEqual(self.log({'carbs_g': 40}).status_code, 400)
        response = self.log({'carbs_g': None})
        self.assertEqual((response.status_code, response.json()),
                         (200, {'target': None, 'carbs_g': None, 'per_hour': None}))
        self.assertIsNone(self.fueling())

    def test_a_ride_without_a_duration_gives_no_hourly_rate(self):
        from training.models import Activity
        Activity.objects.filter(pk=self.ride.pk).update(duration_seconds=0)
        self.assertEqual(self.log({'carbs_g': 60}).json()['per_hour'], None)
