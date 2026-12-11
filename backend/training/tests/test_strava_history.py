from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone as django_timezone

from training.models import Athlete

START = datetime(2026, 11, 2, 14, tzinfo=timezone.utc)


def activity(strava_id, start=START, **fields):
    return {'id': strava_id, 'start_date': start.isoformat(), 'name': 'Morning Ride',
            'moving_time': 3600, 'distance': 20_000, **fields}


def reply(status, body=None):
    return Mock(status_code=status, json=Mock(return_value=body))


class StravaHistoryTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('strava-history-rider')
        self.athlete = Athlete.objects.create(
            user=user, name='History rider', health_data_consent_at=django_timezone.now(),
            strava_athlete_id=123, strava_access_token='test-token',
            strava_token_expires_at=django_timezone.now() + timedelta(hours=1),
        )
        self.client.force_login(user)
        self.endpoint = '/api/strava/history/'

    def test_resumes_failed_page_and_continues_past_short_pages(self):
        self.athlete.activities.create(strava_id=10, started_at=START, duration_seconds=3600, source='strava')
        self.athlete.activities.create(started_at=START - timedelta(days=1), duration_seconds=3600, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10), activity(11, START - timedelta(days=1))]),
            reply(429),
            reply(200, [activity(12, START - timedelta(days=2), sport_type='Run')]),
            reply(200, []),
        ]) as upstream:
            first = self.client.post(self.endpoint)
            self.assertEqual(first.json(), {'done': False, 'scanned': 2, 'imported': 0})
            rate_limited = self.client.post(self.endpoint)
            self.assertEqual(rate_limited.status_code, 429)
            self.assertTrue(self.client.get('/api/strava/status/').json()['history_pending'])
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': False, 'scanned': 3, 'imported': 1})
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': True, 'scanned': 3, 'imported': 1})
        params = [call.kwargs['params'] for call in upstream.call_args_list]
        self.assertEqual([row['page'] for row in params], [1, 2, 2, 3])
        self.assertTrue(all(row['per_page'] == 200 for row in params))
        self.assertEqual(len({row['before'] for row in params}), 1)
        self.assertFalse(self.client.get('/api/strava/status/').json()['history_pending'])
        self.assertEqual(self.athlete.activities.count(), 3)
        self.assertEqual(self.athlete.activities.get(strava_id=12).sport_type, 'Run')

    def test_connection_change_restarts_history_and_disconnect_clears_it(self):
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10)]), reply(200, [activity(20, START - timedelta(days=5))]),
        ]) as upstream, patch('training.views.deauthorize'):
            self.assertFalse(self.client.post(self.endpoint).json()['done'])
            self.athlete.strava_athlete_id = 456
            self.athlete.save(update_fields=['strava_athlete_id'])
            self.assertFalse(self.client.get('/api/strava/status/').json()['history_pending'])
            self.assertEqual(self.client.post(self.endpoint).json()['scanned'], 1)
            self.assertEqual([call.kwargs['params']['page'] for call in upstream.call_args_list], [1, 1])
            self.assertEqual(self.client.post('/api/strava/disconnect/').status_code, 200)
            self.assertNotIn('strava_history', self.client.session)

    def test_requires_consent_and_rechecks_it_after_fetch(self):
        def revoke(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            return reply(200, [activity(10)])
        with patch('training.services.strava.requests.get', side_effect=revoke) as upstream:
            self.assertEqual(self.client.post(self.endpoint).status_code, 409)
            self.assertEqual(self.client.post(self.endpoint).status_code, 403)
            upstream.assert_called_once()
        self.assertFalse(self.athlete.activities.exists())

    def test_recent_sync_still_requests_only_thirty_items(self):
        with patch('training.services.strava.requests.get', return_value=reply(200, [])) as upstream:
            result = self.client.post('/api/strava/sync/')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(upstream.call_args.args[0], 'https://www.strava.com/api/v3/athlete/activities?per_page=30')
        self.assertNotIn('strava_history', self.client.session)

    def test_history_refreshes_expired_strava_token(self):
        self.athlete.strava_token_expires_at = django_timezone.now() - timedelta(seconds=10)
        self.athlete.strava_refresh_token = 'old-refresh'
        self.athlete.save(update_fields=['strava_token_expires_at', 'strava_refresh_token'])
        expires_at = int((django_timezone.now() + timedelta(hours=1)).timestamp())
        with self.settings(STRAVA_CLIENT_ID='test-id', STRAVA_CLIENT_SECRET='test-secret'), \
             patch('training.services.strava.requests.post', return_value=reply(200, {
                 'access_token': 'new-access', 'refresh_token': 'new-refresh', 'expires_at': expires_at,
             })), patch('training.services.strava.requests.get', return_value=reply(200, [])) as upstream:
            self.assertTrue(self.client.post(self.endpoint).json()['done'])
        self.assertEqual(upstream.call_args.kwargs['headers']['Authorization'], 'Bearer new-access')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_refresh_token, 'new-refresh')
        self.assertTrue(self.athlete.has_health_consent)
