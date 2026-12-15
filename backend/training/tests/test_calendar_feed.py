"""A private calendar feed of the plan: shown once, replaced or turned off, fetched by calendar apps without
signing in, plan only (no drafts, rides or health data), and for a coach only while they coach the athlete."""
from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, CoachAthlete, Workout
from training.services.calendar_feed import _fold, steps_text

TODAY = date(2026, 12, 15)
URL = '/api/calendar-feed/'


class CalendarFeedTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('feed-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client.force_login(self.user)
        patcher = patch('training.services.calendar_feed.athlete_today', return_value=TODAY)
        patcher.start()
        self.addCleanup(patcher.stop)
        steps = {'version': 1, 'steps': [
            {'kind': 'warmup', 'label': '', 'instruction': '', 'duration': {'type': 'time', 'seconds': 600},
             'target': {'type': 'power_ftp', 'low': 50, 'high': 60}, 'cadence': None, 'ramp': False},
            {'kind': 'repeat', 'count': 4, 'steps': [
                {'kind': 'work', 'label': '', 'instruction': '', 'duration': {'type': 'time', 'seconds': 180},
                 'target': {'type': 'power_ftp', 'low': 105, 'high': 115}, 'cadence': None, 'ramp': False},
                {'kind': 'recovery', 'label': '', 'instruction': '', 'duration': {'type': 'time', 'seconds': 120},
                 'target': {'type': 'power_ftp', 'low': 45, 'high': 55}, 'cadence': None, 'ramp': False}]}]}
        self.workout = Workout.objects.create(athlete=self.athlete, name='VO2, sharp; short', workout_type='VO2',
                                              scheduled_date=date(2026, 12, 17), duration_minutes=90,
                                              target_intensity=0.8, structure=steps)
        Workout.objects.create(athlete=self.athlete, name='Coach draft', workout_type='Endurance',
                               scheduled_date=date(2026, 12, 18), is_draft=True)
        Workout.objects.create(athlete=self.athlete, name='Long ago', workout_type='Endurance', scheduled_date=date(2026, 1, 1))

    def subscribe(self, url=URL):
        response = self.client.post(url)
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()['url']

    def fetch(self, url):
        self.client.logout()
        response = self.client.get(url, HTTP_ACCEPT='text/calendar')
        self.client.force_login(self.user)
        return response

    def test_the_feed_lists_the_plan_and_nothing_else(self):
        url = self.subscribe()
        self.assertEqual(self.client.get(URL).json()['active'], True)
        response = self.fetch(url)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response['Content-Type'].startswith('text/calendar'))
        body = response.content.decode()
        self.assertIn('BEGIN:VCALENDAR', body)
        self.assertIn('SUMMARY:VO2\\, sharp\\; short', body)
        self.assertIn('DTSTART;VALUE=DATE:20261217', body)
        self.assertIn('UID:workout-%d@surgeiq-lab' % self.workout.id, body)
        unfolded = body.replace('\r\n ', '')
        self.assertIn('4 × (3 min at 105–115% FTP\\, 2 min at 45–55% FTP)', unfolded)
        self.assertIn('Carbohydrate:', unfolded)
        self.assertNotIn('Coach draft', body)       # drafts stay out
        self.assertNotIn('Long ago', body)          # outside the window
        self.assertTrue(all(len(line.encode()) <= 75 for line in body.split('\r\n')))

    def test_replacing_or_turning_off_stops_the_old_link(self):
        first = self.subscribe()
        made = self.client.get(URL).json()['created_at']
        second = self.subscribe()
        self.assertGreater(self.client.get(URL).json()['created_at'], made)   # the replacement's own date
        self.assertEqual(self.fetch(first).status_code, 404)
        self.assertEqual(self.fetch(second).status_code, 200)
        self.client.delete(URL)
        self.assertEqual(self.fetch(second).status_code, 404)
        self.assertEqual(self.client.get(URL).json(), {'active': False, 'created_at': None})
        self.assertEqual(self.fetch('/api/calendar/cal_made-up.ics').status_code, 404)

    def test_a_coach_feed_works_only_while_coaching(self):
        coach_user = get_user_model().objects.create_user('feed-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        coach_url = f'/api/coach/athletes/{self.athlete.id}/calendar-feed/'
        self.client.force_login(coach_user)
        self.assertEqual(self.client.post(coach_url).status_code, 404)
        link = CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        url = self.client.post(coach_url).json()['url']
        self.client.logout()
        coach_feed = self.client.get(url)
        self.assertEqual(coach_feed.status_code, 200)
        self.assertIn(f'/coaching/{self.athlete.id}', coach_feed.content.decode().replace('\r\n ', ''))
        # Ending the coaching deletes the relationship and the feed with it; coaching again doesn't bring it back.
        link.delete()
        self.assertEqual(self.client.get(url).status_code, 404)
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_text_helpers(self):
        self.assertEqual(steps_text(None), '')
        self.assertEqual(steps_text({'steps': [{'kind': 'work', 'duration': {'type': 'distance', 'meters': 2500},
                                                'target': {'type': 'power_zone', 'zone': 3}}]}), '2.5 km at power zone 3')
        sprint = {'kind': 'work', 'duration': {'type': 'time', 'seconds': 30}, 'target': {'type': 'power_ftp', 'low': 150, 'high': 150}}
        ninety = {'kind': 'work', 'duration': {'type': 'time', 'seconds': 90}, 'target': {'type': 'none'}}
        self.assertEqual(steps_text({'steps': [sprint, ninety]}), '30 s at 150% FTP; 1 min 30 s by feel')
        folded = _fold('DESCRIPTION:' + 'é' * 80)
        self.assertTrue(all(len(part.encode()) <= 75 for part in folded.split('\r\n')))
        self.assertEqual(folded.replace('\r\n ', ''), 'DESCRIPTION:' + 'é' * 80)
