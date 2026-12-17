"""Riders rate each session (RPE and a comment); the coach sees it, and sessions
without power or heart rate count in training load from it."""
from datetime import datetime, time, timedelta, timezone as utc

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.challenges import athlete_today
from training.services.season_analysis import ride_load, rpe_load, strength_days


class SessionFeelTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.user = users.create_user('rpe-rider')
        self.rider = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.rider, name='Hill reps', sport_type='Ride', duration_seconds=3600,
                                            started_at=timezone.now() - timedelta(hours=3))
        self.client.force_login(self.user)

    def put(self, body, ride=None):
        return self.client.put(f'/api/activities/{(ride or self.ride).id}/feel/', body, content_type='application/json')

    def test_the_rider_rates_a_session_and_can_clear_it(self):
        response = self.put({'rpe': 8, 'comment': '  Legs heavy after the 3rd rep  '})
        self.assertEqual(response.json(), {'rpe': 8, 'rider_comment': 'Legs heavy after the 3rd rep'})
        detail = self.client.get(f'/api/activities/{self.ride.id}/').json()
        self.assertEqual((detail['rpe'], detail['rider_comment']), (8, 'Legs heavy after the 3rd rep'))
        self.assertEqual(self.put({}).json(), {'rpe': None, 'rider_comment': ''})

    def test_bad_ratings_and_other_riders_sessions_are_refused(self):
        for body in ({'rpe': 0}, {'rpe': 11}, {'rpe': 'hard'}, {'comment': 'x' * 501}, {'feel': 5}):
            self.assertEqual(self.put(body).status_code, 400, body)
        self.assertEqual(self.client.put(f'/api/activities/{self.ride.id}/feel/', [], content_type='application/json').status_code, 400)
        other = Athlete.objects.create(user=get_user_model().objects.create_user('other'), name='Other')
        theirs = Activity.objects.create(athlete=other, name='Ride', sport_type='Ride', duration_seconds=60,
                                         started_at=timezone.now())
        self.assertEqual(self.put({'rpe': 5}, ride=theirs).status_code, 404)
        self.ride.refresh_from_db()
        self.assertIsNone(self.ride.rpe)

    def test_the_coach_sees_it_on_the_roster_only_with_consent(self):
        coach_user = get_user_model().objects.create_user('rpe-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        Workout.objects.create(athlete=self.rider, name='Hill reps', workout_type='VO2', status='completed',
                               scheduled_date=athlete_today(self.rider), completed_activity=self.ride)
        self.put({'rpe': 9, 'comment': 'Cooked'})
        self.client.force_login(coach_user)
        # The week the session is in: the roster's default week follows the server's TIME_ZONE,
        # which late on a Sunday in America is a week behind the rider's UTC day.
        session = lambda: self.client.get('/api/coach/roster/', {'start': athlete_today(self.rider).isoformat()}) \
            .json()['athletes'][0]['sessions'][0]
        self.assertEqual(session()['feel'], {'rpe': 9, 'comment': 'Cooked'})
        today = athlete_today(self.rider)
        monday = today - timedelta(days=today.weekday())
        gym = Activity.objects.create(athlete=self.rider, name='Gym', sport_type='WeightTraining', duration_seconds=2700,
                                      started_at=datetime.combine(monday, time(12), utc.utc), rpe=6)   # rated, not planned
        athlete_row = lambda: self.client.get('/api/coach/roster/', {'start': monday.isoformat()}).json()['athletes'][0]
        self.assertEqual(athlete_row()['other_rated'], [{'id': gym.id, 'date': monday.isoformat(), 'name': 'Gym',
                                                         'sport_type': 'WeightTraining', 'ride_id': None,
                                                         'feel': {'rpe': 6, 'comment': ''}}])
        # Linked to a session in another week, it isn't listed as unplanned here.
        Workout.objects.create(athlete=self.rider, name='Gym', workout_type='Strength', status='completed',
                               scheduled_date=monday + timedelta(days=7), completed_activity=gym)
        self.assertEqual(athlete_row()['other_rated'], [])
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.assertIsNone(session()['feel'])


class RpeLoadTests(TestCase):
    def test_rpe_sets_the_load_when_there_is_no_power_or_heart_rate(self):
        self.assertAlmostEqual(rpe_load(60, 7), 49.0)
        load, estimated = ride_load(3600, None, None, None, 50, None, rpe=7)
        self.assertAlmostEqual(load, 49.0)
        self.assertTrue(estimated)
        self.assertEqual(ride_load(3600, None, None, None, 50, None), (50, True))            # saved estimate without RPE
        self.assertEqual(ride_load(3600, 200, None, None, 84, None, rpe=9), (84, False))      # power comes first
        self.assertAlmostEqual(ride_load(3600, None, None, 150, 50, 150, rpe=3)[0], 100.0)          # then heart rate
        self.assertEqual(ride_load(3600, None, None, 150, 50, None, rpe=3), (50, True))  # heart rate but no zones: keep the saved load

    def test_a_rated_strength_session_counts_at_its_rpe(self):
        athlete = Athlete.objects.create(user=get_user_model().objects.create_user('lifter'), name='Lifter')
        start = datetime(2027, 3, 1, 8, tzinfo=utc.utc)
        Activity.objects.create(athlete=athlete, name='Gym', sport_type='WeightTraining', duration_seconds=3600,
                                started_at=start, rpe=8)
        [(_, load, _)] = strength_days(athlete, start - timedelta(days=1), start + timedelta(days=1), utc.utc)
        self.assertEqual(load, rpe_load(60, 8))
        Activity.objects.filter(athlete=athlete).update(normalized_power=150)   # recorded with power: RPE doesn't override
        [(_, load, _)] = strength_days(athlete, start - timedelta(days=1), start + timedelta(days=1), utc.utc)
        self.assertNotEqual(load, rpe_load(60, 8))
        Activity.objects.filter(athlete=athlete).update(normalized_power=None, avg_hr=120)   # or with a strap
        [(_, load, _)] = strength_days(athlete, start - timedelta(days=1), start + timedelta(days=1), utc.utc)
        self.assertNotEqual(load, rpe_load(60, 8))
