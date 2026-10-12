"""Coaches only get access to an athlete's data after the athlete accepts."""
from datetime import date

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from training.models import Athlete, CoachAthlete, Workout


class CoachInvitationTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach_user = User.objects.create_user('coach1', password='pw-12345678')
        self.athlete_user = User.objects.create_user('ath1@example.com', email='ath1@example.com', password='pw-12345678')
        self.other_user = User.objects.create_user('ath2', password='pw-12345678')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.athlete = Athlete.objects.create(user=self.athlete_user, name='Ath', role='athlete', ftp=321, weight_kg=64)
        self.other = Athlete.objects.create(user=self.other_user, name='Other', role='athlete')
        Workout.objects.create(athlete=self.athlete, scheduled_date=date(2026, 10, 1), name='Private', workout_type='Endurance')
        self.coach_client = Client(); self.coach_client.force_login(self.coach_user)
        self.athlete_client = Client(); self.athlete_client.force_login(self.athlete_user)
        self.other_client = Client(); self.other_client.force_login(self.other_user)

    def invite(self):
        return self.coach_client.post('/api/coach/athletes/', {'email': 'Ath1@Example.com'}, content_type='application/json')

    def test_invite_shares_nothing_until_accepted(self):
        response = self.invite()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['status'], 'pending')
        self.assertNotIn('ftp', response.json())
        self.assertEqual(self.coach_client.get('/api/coach/athletes/').json(), [])
        self.assertEqual(self.coach_client.get(f'/api/coach/athletes/{self.athlete.id}/workouts/').status_code, 404)
        assign = self.coach_client.post(f'/api/coach/athletes/{self.athlete.id}/assign-plan/', {'group_key': 'x'}, content_type='application/json')
        self.assertEqual(assign.status_code, 404)
        self.assertEqual([i['name'] for i in self.coach_client.get('/api/coach/invitations/').json()], ['Ath'])

    def test_accept_grants_access_and_remove_revokes_it(self):
        self.invite()
        link = self.athlete_client.get('/api/my-coaches/').json()['invitations'][0]
        # Someone else can't accept it on the athlete's behalf.
        self.assertEqual(self.other_client.post(f'/api/my-coaches/{link["id"]}/').status_code, 404)
        self.assertEqual(self.athlete_client.post(f'/api/my-coaches/{link["id"]}/').status_code, 200)
        self.assertEqual(self.coach_client.get(f'/api/coach/athletes/{self.athlete.id}/workouts/').status_code, 200)
        self.assertEqual([a['name'] for a in self.coach_client.get('/api/coach/athletes/').json()], ['Ath'])
        self.assertEqual(self.athlete_client.delete(f'/api/my-coaches/{link["id"]}/').status_code, 204)
        self.assertEqual(self.coach_client.get(f'/api/coach/athletes/{self.athlete.id}/workouts/').status_code, 404)

    def test_decline_and_duplicate_invites(self):
        self.invite()
        self.assertEqual(self.invite().status_code, 400)
        link = self.athlete_client.get('/api/my-coaches/').json()['invitations'][0]
        self.assertEqual(self.athlete_client.delete(f'/api/my-coaches/{link["id"]}/').status_code, 204)
        self.assertFalse(CoachAthlete.objects.exists())
        self.assertEqual(self.invite().status_code, 201)
