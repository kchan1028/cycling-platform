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
