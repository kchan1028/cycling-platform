"""Ride feedback: a coach comments on an active athlete's ride, the athlete
reads it on the ride, and only the author can change or delete it."""
import json
from datetime import datetime, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import Client, TestCase

from training.models import Activity, Athlete, CoachAthlete, RideFeedback


class RideFeedbackTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach', password='pw-12345678'), name='Coach', role='coach')
        self.other_coach = Athlete.objects.create(user=User.objects.create_user('c2', password='pw-12345678'), name='Other', role='coach')
        self.ath = Athlete.objects.create(user=User.objects.create_user('a', password='pw-12345678'), name='Ann')
        self.stranger = Athlete.objects.create(user=User.objects.create_user('s', password='pw-12345678'), name='Sam')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.ath, status='active')
        CoachAthlete.objects.create(coach=self.other_coach, athlete=self.ath, status='active')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.stranger, status='pending')
        self.ride = self.make_ride(self.ath)
        self.client = self.login(self.coach)

    def make_ride(self, athlete, day=7):
        return Activity.objects.create(athlete=athlete, name='Tempo', duration_seconds=3600,
                                       started_at=datetime(2026, 12, day, 8, tzinfo=dt_timezone.utc))

    def login(self, athlete):
        client = Client(); client.force_login(athlete.user)
        return client

    def url(self, athlete=None, ride=None, note=None):
        base = f'/api/coach/athletes/{(athlete or self.ath).id}/rides/{(ride or self.ride).id}/feedback/'
        return base + (f'{note.id}/' if note else '')

    def post(self, url, body, client=None):
        return (client or self.client).post(url, {'body': body}, content_type='application/json')

    def test_coach_adds_feedback_and_athlete_sees_it_on_the_ride(self):
        response = self.post(self.url(), '  Great pacing on the last interval.  ')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['body'], 'Great pacing on the last interval.')
        ride = self.login(self.ath).get(f'/api/activities/{self.ride.id}/').json()
        self.assertEqual([(n['coach_name'], n['body']) for n in ride['coach_feedback']],
                         [('Coach', 'Great pacing on the last interval.')])

    def test_rides_list_shows_recent_rides_with_every_coachs_feedback(self):
        older = self.make_ride(self.ath, day=1)
        RideFeedback.objects.create(activity=self.ride, coach=self.other_coach, body='Nice')
        rides = self.client.get(f'/api/coach/athletes/{self.ath.id}/rides/').json()
        self.assertEqual([r['id'] for r in rides], [self.ride.id, older.id])
        self.assertEqual([n['coach_name'] for n in rides[0]['feedback']], ['Other'])

    def test_only_active_coaches_of_that_athlete_and_that_athletes_rides(self):
        self.assertEqual(self.post(self.url(athlete=self.stranger, ride=self.make_ride(self.stranger)), 'x').status_code, 404)
        self.assertEqual(self.client.get(f'/api/coach/athletes/{self.stranger.id}/rides/').status_code, 404)
        self.assertEqual(self.post(self.url(ride=self.make_ride(self.stranger)), 'x').status_code, 404)
        self.assertEqual(self.post(self.url(), 'x', client=self.login(self.ath)).status_code, 403)
        self.assertFalse(RideFeedback.objects.exists())

    def test_empty_and_overlong_feedback_is_rejected(self):
        for body in ['   ', 'x' * 2001, None]:
            self.assertEqual(self.post(self.url(), body).status_code, 400)
        for body in ['bad\x00byte', 'lone \ud800 half']:
            self.assertEqual(self.post(self.url(), body).status_code, 400)
        for payload in ['[]', 'null', '"text"']:
            self.assertEqual(self.client.post(self.url(), payload, content_type='application/json').status_code, 400)
        self.assertFalse(RideFeedback.objects.exists())

    def test_only_the_author_edits_or_deletes(self):
        mine = RideFeedback.objects.create(activity=self.ride, coach=self.coach, body='Mine')
        theirs = RideFeedback.objects.create(activity=self.ride, coach=self.other_coach, body='Theirs')
        edited = self.client.patch(self.url(note=mine), {'body': 'Edited'}, content_type='application/json')
        self.assertEqual(edited.json()['body'], 'Edited')
        self.assertEqual(self.client.patch(self.url(note=theirs), {'body': 'Hijack'}, content_type='application/json').status_code, 404)
        self.assertEqual(self.client.delete(self.url(note=theirs)).status_code, 404)
        self.assertEqual(self.client.delete(self.url(note=mine)).status_code, 204)
        self.assertEqual(list(RideFeedback.objects.values_list('body', flat=True)), ['Theirs'])

    def test_only_rides_not_runs_or_strength(self):
        run = Activity.objects.create(athlete=self.ath, name='Run', sport_type='Run', duration_seconds=1800,
                                      started_at=datetime(2026, 12, 9, 8, tzinfo=dt_timezone.utc))
        rides = self.client.get(f'/api/coach/athletes/{self.ath.id}/rides/').json()
        self.assertEqual([r['id'] for r in rides], [self.ride.id])
        self.assertEqual(self.post(self.url(ride=run), 'x').status_code, 404)

    def test_postgres_cascades_feedback_with_its_ride_and_coach(self):
        if connection.vendor != 'postgresql':
            self.skipTest('database-level cascade is PostgreSQL only')
        with connection.cursor() as cursor:
            cursor.execute("""SELECT confdeltype FROM pg_constraint WHERE conrelid = 'training_ridefeedback'::regclass
                              AND contype = 'f'""")
            self.assertEqual(cursor.fetchall(), [('c',), ('c',)])        # ride and coach

    def test_removed_coach_can_no_longer_comment(self):
        CoachAthlete.objects.filter(coach=self.coach, athlete=self.ath).delete()
        self.assertEqual(self.post(self.url(), 'x').status_code, 404)

    def test_feedback_is_in_both_data_exports(self):
        RideFeedback.objects.create(activity=self.ride, coach=self.coach, body='Steady')
        received = json.loads(self.login(self.ath).get('/api/account/export/').content)['ride_feedback_received']
        given = json.loads(self.client.get('/api/account/export/').content)['ride_feedback_given']
        self.assertEqual((received[0]['body'], given[0]['body']), ('Steady', 'Steady'))
