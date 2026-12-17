"""Guides setup steps worked out on the server: set a goal, choose notifications and see your power profile.
Each ticks off from the rider's own data and stays ticked once done."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, PerformanceGoal
from training.tests.test_power_profile import efforts

NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
URL = '/api/guides/setup/'


@patch('django.utils.timezone.now', return_value=NOW)
class SetupStepTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(name='Rider', ftp=280, weight_kg=70, health_data_consent_at=NOW,
                                            user=get_user_model().objects.create_user('setup-rider'))
        self.client.force_login(self.rider.user)

    def ride(self, days_ago, **watts):
        Activity.objects.create(athlete=self.rider, name='Ride', sport_type='Ride', duration_seconds=3600,
                                started_at=NOW - timedelta(days=days_ago), best_efforts=efforts(**watts))

    def status(self):
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_a_new_rider_has_nothing_done_and_is_told_what_rides_fill_the_profile(self, _now):
        self.ride(3, s5=900)
        self.assertEqual(self.status(), {'done': [], 'power_profile': {'reason': 'few_rides', 'rides_with_power': 1, 'min_rides': 3, 'window_days': 90}})

    def test_a_saved_goal_ticks_off_and_stays_ticked_after_it_is_removed(self, _now):
        goal = PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=300, target_date=date(2027, 6, 1))
        self.assertIn('goal', self.status()['done'])
        goal.delete()
        self.assertIn('goal', self.status()['done'])
        self.rider.refresh_from_db()
        self.assertEqual(self.rider.setup_done, ['goal'])

    def test_a_goal_saved_and_removed_before_any_check_stays_ticked(self, _now):
        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('setup-coach'))
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach.user)
        url = f'/api/coach/athletes/{self.rider.pk}/goal/'
        saved = self.client.put(url, {'metric': 'ftp', 'target': 300, 'target_date': '2027-06-01', 'revision': None},
                                content_type='application/json')
        self.assertEqual(saved.status_code, 200, saved.content)
        self.client.delete(f"{url}?revision={saved.json()['goal']['revision']}")
        self.assertFalse(PerformanceGoal.objects.filter(athlete=self.rider).exists())
        self.client.force_login(self.rider.user)
        self.assertIn('goal', self.status()['done'])

    def test_a_judged_power_profile_ticks_off_and_stays_ticked_when_the_rides_age_out(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=1170, s60=585, s300=336, s1200=300)
        self.assertEqual(self.status(), {'done': ['power_profile'], 'power_profile': None})
        Activity.objects.filter(athlete=self.rider).delete()
        self.assertEqual(self.status(), {'done': ['power_profile'], 'power_profile': None})

    def test_changing_or_keeping_notification_settings_ticks_off(self, _now):
        self.assertFalse(self.client.get('/api/notifications/').json()['confirmed'])
        reply = self.client.post('/api/notifications/').json()
        self.assertTrue(reply['confirmed'])
        self.assertIn('notifications', self.status()['done'])

        other = Athlete.objects.create(name='Other', user=get_user_model().objects.create_user('setup-other'))
        self.client.force_login(other.user)
        reply = self.client.patch('/api/notifications/', {'goal_email': True}, content_type='application/json').json()
        self.assertTrue(reply['confirmed'])
        # A refused change doesn't count.
        third = Athlete.objects.create(name='Third', user=get_user_model().objects.create_user('setup-third'))
        self.client.force_login(third.user)
        self.assertEqual(self.client.patch('/api/notifications/', {'nope': True}, content_type='application/json').status_code, 400)
        third.refresh_from_db()
        self.assertEqual(third.setup_done, [])

    def test_steps_appear_on_the_athlete_and_cannot_be_written_through_it(self, _now):
        self.client.post('/api/notifications/')
        self.assertEqual(self.client.get(f'/api/athletes/{self.rider.pk}/').json()['setup_done'], ['notifications'])
        self.client.patch(f'/api/athletes/{self.rider.pk}/', {'setup_done': ['goal']}, content_type='application/json')
        self.rider.refresh_from_db()
        self.assertEqual(self.rider.setup_done, ['notifications'])

    def test_needs_a_signed_in_rider(self, _now):
        self.client.logout()
        self.assertIn(self.client.get(URL).status_code, (401, 403))
