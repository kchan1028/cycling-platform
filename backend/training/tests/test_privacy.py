"""Privacy and account-security controls: sign-up age and consent, login rate
limits, data export and deletion, consent withdrawal, Strava lifecycle events,
password reset, email verification and token encryption."""
import re
from datetime import timedelta
from unittest.mock import patch

import requests

from django.contrib.auth import get_user_model
from django.core import mail
from django.db import connection
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete
from training.tests.consent import withdrawal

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

    def test_blocks_under_18_whatever_they_confirm(self):
        response = register(self.client, birth_year=YEAR - 17, age_confirmed=True, guardian_consent=True)
        self.assertEqual(response.status_code, 400)
        self.assertIn('18 or older', response.json()['detail'])
        self.assertFalse(get_user_model().objects.exists())

    def test_someone_turning_18_this_year_confirms_they_already_have(self):
        for confirmed in ({}, {'age_confirmed': False}, {'age_confirmed': 'true'}):
            response = register(self.client, birth_year=YEAR - 18, **confirmed)
            self.assertEqual(response.status_code, 400)
            self.assertIn('already turned 18', response.json()['detail'])
        self.assertFalse(get_user_model().objects.exists())
        self.assertEqual(register(self.client, birth_year=YEAR - 18, age_confirmed=True).status_code, 200)

    def test_someone_who_turned_18_last_year_or_before_is_not_asked(self):
        self.assertEqual(register(self.client, birth_year=YEAR - 19).status_code, 200)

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
            response = self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.assertFalse(response.json()['health_consent'])
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.strava_access_token)
        self.assertFalse(Activity.objects.exists())
        self.assertEqual(self.client.get('/api/strava/connect/').status_code, 403)

    def test_route_sharing_is_off_until_turned_on_and_ends_with_consent(self):
        share = lambda value: self.client.post('/api/account/coach-route-sharing/', {'share': value}, content_type='application/json')
        self.assertFalse(self.client.get('/api/auth/session/').json()['user']['coach_route_sharing'])
        self.assertEqual(share('yes').status_code, 400)
        self.assertEqual(share(1).status_code, 400)
        self.assertEqual(self.client.post('/api/account/coach-route-sharing/', [], content_type='application/json').status_code, 400)
        self.assertEqual(share(True).json(), {'coach_route_sharing': True})
        self.assertTrue(self.client.get('/api/auth/session/').json()['user']['coach_route_sharing'])
        self.assertEqual(share(False).json(), {'coach_route_sharing': False})
        share(True)
        with patch('training.views.account.deauthorize'):
            self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.coach_route_sharing_at)
        self.assertEqual(share(True).status_code, 400)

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

    def confirmed(self, grant=None):
        """Strava confirms the revocation of `grant` (by default the stored one)."""
        def check(athlete, checked):
            checked['grant'] = grant if grant is not None else athlete.strava_refresh_token
            return True
        return patch('training.views.strava_grant_revoked', side_effect=check)

    def test_deauthorization_purges_strava_data(self):
        with self.confirmed():
            self.event(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.strava_access_token)
        self.assertFalse(Activity.objects.exists())

    def test_a_grant_rotated_by_the_check_is_still_purged(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='old-grant')
        def rotate_then_revoked(athlete, checked):
            Athlete.objects.filter(pk=athlete.pk).update(strava_refresh_token='rotated')
            checked['grant'] = 'rotated'
            return True
        with patch('training.views.strava_grant_revoked', side_effect=rotate_then_revoked):
            self.event(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.assertFalse(Activity.objects.exists())

    @patch('training.views.strava_grant_revoked', return_value=False)
    def test_deauthorization_checks_are_bounded(self, revoked):
        deauth = dict(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.assertEqual(self.event(**deauth).status_code, 200)
        self.assertEqual(self.event(**deauth).status_code, 503)  # one check per rider a minute
        revoked.assert_called_once()
        with patch('training.views.WEBHOOK_CHECKS_PER_MINUTE', 0):
            self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id=5).status_code, 503)
        revoked.assert_called_once()

    @patch('training.views.strava_activity_gone', return_value=True)
    def test_activity_delete_removes_it(self, gone):
        self.event(object_type='activity', aspect_type='delete', object_id=5)
        self.assertFalse(Activity.objects.exists())
        gone.assert_called_once()

    # Strava doesn't sign events and athlete ids are public: a forged event must not wipe rides.
    @patch('training.views.strava_grant_revoked', return_value=False)
    @patch('training.views.strava_activity_gone', return_value=False)
    def test_events_strava_does_not_confirm_change_nothing(self, gone, revoked):
        self.event(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.event(object_type='activity', aspect_type='delete', object_id=5)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_access_token, 't')
        self.assertTrue(Activity.objects.filter(strava_id=5).exists())
        revoked.assert_called_once(); gone.assert_called_once()

    @patch('training.views.strava_activity_gone', return_value=None)
    def test_an_unconfirmed_delete_asks_strava_to_send_it_again(self, gone):
        response = self.event(object_type='activity', aspect_type='delete', object_id=5)
        self.assertEqual(response.status_code, 503)
        self.assertTrue(Activity.objects.filter(strava_id=5).exists())
        # The retry is checked again rather than throttled.
        self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id=5).status_code, 503)
        self.assertEqual(gone.call_count, 2)

    @patch('training.views.strava_activity_gone', return_value=False)
    def test_strava_is_asked_only_about_held_rides_and_at_most_once_a_minute(self, gone):
        self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id=999).status_code, 200)
        self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id='x').status_code, 200)
        gone.assert_not_called()
        self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id=5).status_code, 200)
        self.assertEqual(self.event(object_type='activity', aspect_type='delete', object_id=5).status_code, 503)
        gone.assert_called_once()

    def test_a_reconnect_during_the_check_keeps_the_new_connection(self):
        def reconnect(athlete, checked):
            checked['grant'] = 'old-grant'
            Athlete.objects.filter(pk=athlete.pk).update(strava_refresh_token='new-grant', strava_access_token='new')
            return True
        Athlete.objects.filter(pk=self.athlete.pk).update(strava_refresh_token='old-grant')
        with patch('training.views.strava_grant_revoked', side_effect=reconnect):
            self.event(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_refresh_token, 'new-grant')
        self.assertTrue(Activity.objects.filter(strava_id=5).exists())


    @patch('training.views.sync_athlete_activities')
    def test_ignores_other_subscriptions_and_debounces_sync(self, sync):
        self.client.post('/api/strava/webhook/', {'subscription_id': 9, 'owner_id': 77, 'object_type': 'activity', 'aspect_type': 'create'}, content_type='application/json')
        sync.assert_not_called()
        self.event(object_type='activity', aspect_type='create', object_id=6)
        self.event(object_type='activity', aspect_type='create', object_id=7)
        sync.assert_called_once()

    @override_settings(STRAVA_WEBHOOK_SUBSCRIPTION_ID='', STRAVA_WEBHOOK_VERIFY_TOKEN='verify-me')
    @patch('training.views.sync_athlete_activities')
    @patch('training.views.strava_activity_gone', return_value=True)
    @patch('training.views.strava_grant_revoked', return_value=True)
    def test_without_a_subscription_id_every_event_is_ignored_but_the_address_check_works(self, revoked, gone, sync):
        for subscription in (42, None, ''):
            for event in (dict(object_type='activity', aspect_type='create', object_id=6),
                          dict(object_type='activity', aspect_type='delete', object_id=5),
                          dict(object_type='athlete', aspect_type='update', object_id=77, updates={'authorized': 'false'})):
                response = self.event(**event, subscription_id=subscription)
                self.assertEqual((response.status_code, response.json()), (200, {'status': 'ignored'}))
        revoked.assert_not_called(); gone.assert_not_called(); sync.assert_not_called()
        self.assertTrue(Activity.objects.filter(strava_id=5).exists())
        # Strava checks the address before it gives out the id.
        check = self.client.get('/api/strava/webhook/', {'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me',
                                                         'hub.challenge': 'abc'})
        self.assertEqual((check.status_code, check.json()), (200, {'hub.challenge': 'abc'}))

    @override_settings(STRAVA_WEBHOOK_SUBSCRIPTION_ID='', DEBUG=True)
    @patch('training.views.sync_athlete_activities')
    def test_a_local_backend_reads_events_without_a_subscription_id(self, sync):
        self.event(object_type='activity', aspect_type='create', object_id=6)
        sync.assert_called_once()

@override_settings(STRAVA_CLIENT_ID='id', STRAVA_CLIENT_SECRET='secret')
class StravaConfirmationTests(TestCase):
    def setUp(self):
        self.athlete = Athlete.objects.create(name='Rider', strava_athlete_id=77, strava_access_token='live',
                                              strava_refresh_token='refresh',
                                              strava_token_expires_at=timezone.now() + timedelta(hours=1))

    @patch('training.services.strava.requests.get')
    def test_a_ride_is_gone_only_on_404_and_present_only_on_200(self, get):
        from training.services.strava import strava_activity_gone
        for status, gone in ((404, True), (200, False), (401, None), (403, None), (429, None), (500, None)):
            get.return_value.status_code = status
            self.assertEqual(strava_activity_gone(self.athlete, 5), gone, status)
        self.assertFalse(strava_activity_gone(self.athlete, 'not-an-id'))
        get.side_effect = requests.ConnectionError()
        self.assertIsNone(strava_activity_gone(self.athlete, 5))

    @patch('training.services.strava.requests.post')
    def test_a_grant_is_revoked_only_when_strava_names_the_refresh_token(self, post):
        from training.services.strava import strava_grant_revoked
        named = {'errors': [{'resource': 'RefreshToken', 'field': 'refresh_token', 'code': 'invalid'}]}
        for status, body, revoked in ((400, named, True), (401, named, True),
                                      # A bare 401 or another field can be the app's own credentials.
                                      (401, {'errors': [{'field': 'client_secret'}]}, None),
                                      (400, {}, None), (500, {}, None)):
            post.return_value.status_code = status
            post.return_value.json.return_value = body
            checked = {}
            self.assertEqual(strava_grant_revoked(self.athlete, checked), revoked, (status, body))
            self.assertEqual(checked['grant'], 'refresh')
        post.side_effect = requests.ConnectionError()
        self.assertIsNone(strava_grant_revoked(self.athlete))

    @patch('training.services.strava.requests.post')
    def test_a_working_grant_is_kept_and_its_new_token_saved(self, post):
        from training.services.strava import strava_grant_revoked
        post.return_value.status_code = 200
        post.return_value.json.return_value = {'access_token': 'a2', 'refresh_token': 'r2',
                                               'expires_at': int((timezone.now() + timedelta(hours=6)).timestamp())}
        self.assertFalse(strava_grant_revoked(self.athlete))
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.strava_access_token, self.athlete.strava_refresh_token), ('a2', 'r2'))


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
