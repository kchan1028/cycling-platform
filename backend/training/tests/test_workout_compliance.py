"""Each planned workout says how closely the ride followed it: time and training load against the plan, with the
reason; missed and marked-done workouts get their own states, and rest days and future workouts none."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.workout_compliance import compliance

DAY = date(2026, 12, 1)
TODAY = date(2026, 12, 10)


class WorkoutComplianceTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('compliance-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')

    def workout(self, minutes=60, intensity=0.7, kind='Endurance', ride=None, **fields):
        return Workout.objects.create(athlete=self.athlete, name='Ride', workout_type=kind, scheduled_date=fields.pop('day', DAY),
                                      duration_minutes=minutes, target_intensity=intensity, completed_activity=ride, **fields)

    def ride(self, minutes, load):
        return Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc),
                                       duration_seconds=minutes * 60, training_load=load)

    def test_time_and_load_set_the_state_and_the_worse_one_wins(self):
        # 60 min at 0.7 plans 49 load.
        self.assertEqual(compliance(self.workout(ride=self.ride(62, 50)), TODAY)['state'], 'on_plan')
        partly = compliance(self.workout(ride=self.ride(40, 47)), TODAY)
        self.assertEqual(partly, {'state': 'partly',
                                  'reason': '40 of 60 planned minutes (67%); training load 47 of 49 planned (96%).'})
        # Graded on the exact time: 47 min 31 s of 60 is under 80%, though it reads as 48 minutes.
        edge = Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc),
                                       duration_seconds=47 * 60 + 31, training_load=49)
        self.assertEqual(compliance(self.workout(ride=edge), TODAY)['state'], 'partly')
        # The right time at twice the load is off plan, and the reason says so.
        hard = compliance(self.workout(ride=self.ride(60, 110)), TODAY)
        self.assertEqual(hard['state'], 'off_plan')
        self.assertIn('training load 110 of 49 planned (224%)', hard['reason'])

    def test_missed_done_rest_and_future_workouts(self):
        self.assertEqual(compliance(self.workout(), TODAY)['state'], 'missed')
        self.assertEqual(compliance(self.workout(status='completed'), TODAY)['state'], 'done')
        self.assertIsNone(compliance(self.workout(kind='Rest'), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY), TODAY))            # today, not done yet
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2)), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2), status='completed'), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2), ride=self.ride(60, 49)), TODAY))
        self.assertEqual(compliance(self.workout(day=TODAY, ride=self.ride(60, 49)), TODAY)['state'], 'on_plan')
        # Strength is judged on time only: its recorded load isn't comparable with the planned one.
        strength = compliance(self.workout(minutes=45, kind='Strength', ride=self.ride(44, 300)), TODAY)
        self.assertEqual(strength['state'], 'on_plan')
        self.assertNotIn('load', strength['reason'])

    def test_the_calendar_and_the_coach_see_the_same_colour(self):
        self.workout(ride=self.ride(40, 47))
        self.client.force_login(self.user)
        [mine] = self.client.get('/api/workouts/').json()
        self.assertEqual(mine['compliance']['state'], 'partly')
        coach_user = get_user_model().objects.create_user('compliance-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach_user)
        [theirs] = self.client.get(f'/api/coach/athletes/{self.athlete.id}/workouts/').json()['workouts']
        self.assertEqual(theirs['compliance'], mine['compliance'])
