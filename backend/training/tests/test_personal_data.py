from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import Client, TestCase
from django.utils import timezone

from training.models import (
    Athlete, AthleteSetting, Event, HeartRateZoneSetting, PersonalAccessToken, Workout,
    WorkoutTemplateGroup, WorkoutTemplateGroupItem,
)

TOKEN_URL = '/api/account/personal-access-token/'
DATA_URL = '/api/account/personal-data/'
PASSWORD = 'An-account-password347'


class PersonalDataTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = get_user_model().objects.create_user('rider', email='rider@example.test', password=PASSWORD)
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', birth_year=timezone.now().year - 30,
                                              strava_access_token='provider-secret')
        self.client.force_login(self.user)

    def issue(self, password=PASSWORD):
        return self.client.post(TOKEN_URL, {'password': password}, content_type='application/json')

    def read_as_tool(self, token):
        return Client().get(DATA_URL, HTTP_AUTHORIZATION=f'Bearer {token}')

    def test_downloads_the_same_owned_archive_with_session_or_token(self):
        other = Athlete.objects.create(name='Other rider')
        for owner, name, draft in ((self.athlete, 'Mine', False), (self.athlete, 'Unpublished', True),
                                   (other, 'Someone else’s ride', False)):
            Workout.objects.create(athlete=owner, name=name, workout_type='Endurance',
                                   scheduled_date='2026-12-14', is_draft=draft)
        plan = WorkoutTemplateGroup.objects.create(created_by=self.athlete, key='rider-plan', name='My plan')
        WorkoutTemplateGroupItem.objects.create(group=plan, title='Workout in plan', workout_type='Endurance')
        AthleteSetting.objects.filter(athlete=self.athlete).delete()
        AthleteSetting.objects.create(athlete=self.athlete, field='ftp', value=280)
        HeartRateZoneSetting.objects.filter(athlete=self.athlete).delete()
        HeartRateZoneSetting.objects.create(athlete=self.athlete, zones=[[120, 140]])
        Event.objects.create(athlete=self.athlete, created_by=self.athlete, title='My race', event_date='2026-12-21')
        Event.objects.create(athlete=other, created_by=self.athlete, title='Other athlete’s private race',
                             visibility='assigned', event_date='2026-12-21')

        issued = self.issue()
        self.assertEqual(issued.status_code, 201, issued.content)
        self.assertIn('no-store', issued.headers['Cache-Control'])
        token = issued.json()['token']
        self.assertNotEqual(PersonalAccessToken.objects.get().digest, token)
        self.assertNotIn(token, self.client.get(TOKEN_URL).content.decode())

        response = self.read_as_tool(token)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn('no-store', response.headers['Cache-Control'])
        data = response.json()
        browser_data = self.client.get('/api/account/export/').json()
        data.pop('exported_at')
        browser_data.pop('exported_at')
        self.assertEqual(data, browser_data)
        self.assertEqual([row['name'] for row in data['workouts']], ['Mine'])
        self.assertEqual([row['title'] for row in data['events']], ['My race'])
        self.assertEqual([row['title'] for row in data['events_created']], ['My race'])
        self.assertEqual(data['training_plans'][0]['items'][0]['title'], 'Workout in plan')
        self.assertEqual(data['settings_history'][0]['value'], 280)
        self.assertEqual(data['heart_rate_zone_history'][0]['zones'], [[120, 140]])
        for secret in (token, 'provider-secret', 'digest', self.user.password):
            self.assertNotIn(secret, response.content.decode())

    def test_token_only_authenticates_the_read_endpoint(self):
        token = self.issue().json()['token']
        headers = {'HTTP_AUTHORIZATION': f'Bearer {token}'}
        anon = Client()
        self.assertEqual(self.client.get(DATA_URL).status_code, 401)
        self.assertEqual(anon.get(DATA_URL, {'token': token}).status_code, 401)
        self.assertEqual(anon.get('/api/workouts/', **headers).status_code, 403)
        self.assertEqual(anon.get(TOKEN_URL, **headers).status_code, 403)
        self.assertEqual(anon.delete(TOKEN_URL, **headers).status_code, 403)
        self.assertEqual(anon.post(DATA_URL, {'anything': True}, **headers).status_code, 405)
        self.assertEqual(anon.get(DATA_URL, {'athlete': 999}, **headers).json()['profile']['id'], self.athlete.pk)

    def test_requires_password_and_blocks_minors_and_unknown_age_even_on_token_use(self):
        self.assertEqual(self.issue('wrong-password').status_code, 400)
        token = self.issue().json()['token']
        for birth_year in (None, timezone.now().year - 17, timezone.now().year - 18):
            with self.subTest(birth_year=birth_year):
                Athlete.objects.filter(pk=self.athlete.pk).update(birth_year=birth_year)
                self.assertFalse(self.client.get(TOKEN_URL).json()['eligible'])
                self.assertEqual(self.issue().status_code, 403)
                self.assertEqual(self.read_as_tool(token).status_code, 401)
                self.assertEqual(self.client.get('/api/account/export/').status_code, 200)

    def test_rotation_revocation_expiry_and_password_change(self):
        first = self.issue().json()['token']
        second = self.issue().json()['token']
        self.assertEqual(self.read_as_tool(first).status_code, 401)
        self.assertEqual(self.read_as_tool(second).status_code, 200)
        self.assertEqual(self.client.delete(TOKEN_URL).status_code, 204)
        self.assertEqual(self.read_as_tool(second).status_code, 401)
        third = self.issue().json()['token']
        PersonalAccessToken.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.read_as_tool(third).status_code, 401)
        fourth = self.issue().json()['token']
        self.user.set_password('A-new-account-password956')
        self.user.save(update_fields=['password'])
        self.assertEqual(self.read_as_tool(fourth).status_code, 401)

    def test_repeated_wrong_passwords_temporarily_block_creation(self):
        for _ in range(5):
            self.assertEqual(self.issue('wrong-password').status_code, 400)
        self.assertEqual(self.issue().status_code, 429)
        self.assertFalse(PersonalAccessToken.objects.exists())

    def test_protected_by_session_csrf(self):
        session_client = Client(enforce_csrf_checks=True)
        session_client.force_login(self.user)
        self.assertEqual(session_client.post(
            TOKEN_URL, {'password': PASSWORD}, content_type='application/json').status_code, 403)
        self.assertFalse(PersonalAccessToken.objects.exists())
