"""Privacy and account-security controls: sign-up age and consent, login rate
limits, data export and deletion, consent withdrawal, Strava lifecycle events,
password reset, email verification and token encryption."""
import re
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.db import connection
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete

PASSWORD = 'Unique-Ride-734!'
YEAR = timezone.now().year


def register(client, **extra):
    payload = {'action': 'register', 'email': 'rider@example.com', 'name': 'Rider', 'password': PASSWORD,
               'birth_year': 1990, 'health_consent': True, **extra}
    return client.post('/api/auth/session/', payload, content_type='application/json')


class SignUpTests(TestCase):
    def test_requires_health_consent(self):
        response = register(self.client, health_consent=False)
        self.assertEqual(response.status_code, 400)
        self.assertFalse(get_user_model().objects.exists())

    def test_blocks_under_13_and_requires_guardian_under_16(self):
        self.assertIn('at least 13', register(self.client, birth_year=YEAR - 12).json()['detail'])
        self.assertIn('parent or guardian', register(self.client, birth_year=YEAR - 14).json()['detail'])
        self.assertEqual(register(self.client, birth_year=YEAR - 14, guardian_consent=True).status_code, 200)
        athlete = Athlete.objects.get()
        self.assertIsNotNone(athlete.guardian_consent_at)
        self.assertTrue(athlete.is_minor)

    def test_records_consent_and_sends_verification(self):
        response = register(self.client)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['user']['health_consent'])
        self.assertFalse(response.json()['user']['email_verified'])
        token = re.search(r'token=(\S+)', mail.outbox[0].body).group(1)
        self.assertEqual(Client().post('/api/auth/verify-email/', {'token': token}, content_type='application/json').status_code, 200)
        self.assertIsNotNone(Athlete.objects.get().email_verified_at)
        self.assertEqual(Client().post('/api/auth/verify-email/', {'token': token + 'x'}, content_type='application/json').status_code, 400)


class LoginRateLimitTests(TestCase):
    def test_locks_an_email_after_repeated_failures(self):
        register(Client())
        client = Client()
        for _ in range(5):
            client.post('/api/auth/session/', {'action': 'login', 'email': 'rider@example.com', 'password': 'wrong'}, content_type='application/json')
        response = client.post('/api/auth/session/', {'action': 'login', 'email': 'rider@example.com', 'password': PASSWORD}, content_type='application/json')
        self.assertEqual(response.status_code, 429)


class AccountRightsTests(TestCase):
    def setUp(self):
        register(self.client)
        self.athlete = Athlete.objects.get()
        Activity.objects.create(athlete=self.athlete, strava_id=1, started_at=timezone.now(), duration_seconds=60, source='strava', avg_hr=150)
        self.athlete.strava_athlete_id = 77
        self.athlete.strava_access_token = 'live-token'
        self.athlete.save()

    def test_export_contains_data_but_not_tokens(self):
        response = self.client.get('/api/account/export/')
        self.assertEqual(response.status_code, 200)
        body = response.content.decode()
        self.assertIn('"activities"', body)
        self.assertIn('rider@example.com', body)
        self.assertNotIn('live-token', body)

    def test_delete_requires_password_and_revokes_strava(self):
        self.assertEqual(self.client.post('/api/account/delete/', {'password': 'wrong'}, content_type='application/json').status_code, 400)
        with patch('training.views.account.deauthorize') as deauthorize:
            self.assertEqual(self.client.post('/api/account/delete/', {'password': PASSWORD}, content_type='application/json').status_code, 200)
        deauthorize.assert_called_once()
        self.assertFalse(get_user_model().objects.exists())
        self.assertFalse(Activity.objects.exists())

    def test_withdrawing_consent_removes_health_data(self):
        with patch('training.views.account.deauthorize'):
            response = self.client.post('/api/account/health-consent/', {'consent': False}, content_type='application/json')
        self.assertFalse(response.json()['health_consent'])
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.strava_access_token)
        self.assertFalse(Activity.objects.exists())
        self.assertEqual(self.client.get('/api/strava/connect/').status_code, 403)

    def test_tokens_are_encrypted_at_rest(self):
        with connection.cursor() as cursor:
            cursor.execute('SELECT strava_access_token FROM training_athlete WHERE id = %s', [self.athlete.pk])
            stored = cursor.fetchone()[0]
        self.assertNotEqual(stored, 'live-token')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_access_token, 'live-token')


@override_settings(STRAVA_WEBHOOK_SUBSCRIPTION_ID='42')
class StravaWebhookTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', password=PASSWORD)
        self.athlete = Athlete.objects.create(user=user, name='Rider', strava_athlete_id=77, strava_access_token='t',
                                              health_data_consent_at=timezone.now())
        Activity.objects.create(athlete=self.athlete, strava_id=5, started_at=timezone.now(), duration_seconds=60, source='strava')

    def event(self, **event):
        return self.client.post('/api/strava/webhook/', {'subscription_id': 42, 'owner_id': 77, **event}, content_type='application/json')

    def test_deauthorization_purges_strava_data(self):
        self.event(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.strava_access_token)
        self.assertFalse(Activity.objects.exists())

    def test_activity_delete_removes_it(self):
        self.event(object_type='activity', aspect_type='delete', object_id=5)
        self.assertFalse(Activity.objects.exists())

    @patch('training.views.sync_athlete_activities')
    def test_ignores_other_subscriptions_and_debounces_sync(self, sync):
        self.client.post('/api/strava/webhook/', {'subscription_id': 9, 'owner_id': 77, 'object_type': 'activity', 'aspect_type': 'create'}, content_type='application/json')
        sync.assert_not_called()
        self.event(object_type='activity', aspect_type='create', object_id=6)
        self.event(object_type='activity', aspect_type='create', object_id=7)
        sync.assert_called_once()


class PasswordResetTests(TestCase):
    def test_reset_flow_and_no_account_enumeration(self):
        register(Client())
        unknown = self.client.post('/api/auth/password-reset/', {'email': 'nobody@example.com'}, content_type='application/json')
        mail.outbox.clear()
        known = self.client.post('/api/auth/password-reset/', {'email': 'RIDER@example.com'}, content_type='application/json')
        self.assertEqual(unknown.json(), known.json())
        link = re.search(r'uid=(\S+)&token=(\S+)', mail.outbox[0].body)
        response = self.client.post('/api/auth/password-reset/confirm/',
                                    {'uid': link.group(1), 'token': link.group(2), 'password': 'Fresh-Climb-551!'}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        login = Client().post('/api/auth/session/', {'action': 'login', 'email': 'rider@example.com', 'password': 'Fresh-Climb-551!'}, content_type='application/json')
        self.assertEqual(login.status_code, 200)
