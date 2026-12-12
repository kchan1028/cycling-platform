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
        self.assertTrue(all(row['page'] == 1 and row['per_page'] == 200 for row in params))
        day = int(timedelta(days=1).total_seconds())
        start = int(START.timestamp())
        # Each page resumes just after its oldest start; the failed page is retried unchanged.
        self.assertEqual([row['before'] for row in params][1:], [start - day + 1, start - day + 1, start - 2 * day + 1])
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
            befores = [call.kwargs['params']['before'] for call in upstream.call_args_list]
            self.assertGreater(befores[1], int(START.timestamp()) + 1)  # A fresh import, not the old cursor.
            self.assertEqual(self.client.post('/api/strava/disconnect/').status_code, 200)
            self.athlete.refresh_from_db()
            self.assertIsNone(self.athlete.strava_history)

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
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.strava_history)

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

    def test_a_ride_deleted_on_strava_mid_import_does_not_skip_older_rides(self):
        day = timedelta(days=1)
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10), activity(11, START - day)]),
            # Ride 10 was deleted on Strava; an offset-based page 2 would now start past ride 12.
            reply(200, [activity(11, START - day), activity(12, START - 2 * day)]),
            reply(200, []),
        ]) as upstream:
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': False, 'scanned': 2, 'imported': 2})
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': False, 'scanned': 3, 'imported': 3})
            self.assertTrue(self.client.post(self.endpoint).json()['done'])
        self.assertEqual(upstream.call_args_list[1].kwargs['params']['before'], int((START - day).timestamp()) + 1)
        self.assertTrue(self.athlete.activities.filter(strava_id=12).exists())

    def test_a_page_finished_in_another_tab_keeps_that_tabs_progress(self):
        def other_tab_moves_on(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(strava_history={
                'strava_id': 123, 'before': 5, 'boundary_ids': [], 'scanned': 40, 'imported': 7})
            return reply(200, [activity(10)])
        with patch('training.services.strava.requests.get', side_effect=other_tab_moves_on):
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': False, 'scanned': 40, 'imported': 7})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_history['before'], 5)
        self.assertFalse(self.athlete.activities.exists())  # The stale page saved nothing.

    def test_links_an_uploaded_fit_ride_and_keeps_a_different_ride_nearby(self):
        same = self.athlete.activities.create(started_at=START, duration_seconds=3550, source='fit')
        short = self.athlete.activities.create(started_at=START - timedelta(days=1), duration_seconds=900, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10), activity(11, START - timedelta(days=1))]), reply(200, []),
        ]):
            self.assertEqual(self.client.post(self.endpoint).json()['imported'], 1)
            self.client.post(self.endpoint)
        same.refresh_from_db()
        self.assertEqual((same.strava_id, same.source, same.duration_seconds), (10, 'fit', 3550))
        self.assertEqual(self.athlete.activities.get(strava_id=11).source, 'strava')  # Not the 15 min upload.
        short.refresh_from_db()
        self.assertIsNone(short.strava_id)
        with patch('training.views.deauthorize'):
            self.client.post('/api/strava/disconnect/')
        same.refresh_from_db()
        self.assertIsNone(same.strava_id)

    def test_a_strava_outage_during_token_refresh_does_not_ask_to_reconnect(self):
        self.athlete.strava_token_expires_at = django_timezone.now() - timedelta(seconds=10)
        self.athlete.strava_refresh_token = 'old-refresh'
        self.athlete.save(update_fields=['strava_token_expires_at', 'strava_refresh_token'])
        with self.settings(STRAVA_CLIENT_ID='test-id', STRAVA_CLIENT_SECRET='test-secret'):
            for upstream, status in ((reply(503), 503), (reply(429), 429), (reply(400), 409)):
                with self.subTest(status=status), patch('training.services.strava.requests.post', return_value=upstream):
                    self.assertEqual(self.client.post(self.endpoint).status_code, status)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_refresh_token, 'old-refresh')

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_a_linked_fit_ride_can_load_its_strava_timeline(self, streams):
        ride = self.athlete.activities.create(started_at=START, duration_seconds=3600, source='fit', strava_id=77)
        streams.return_value = {'time': {'data': [0, 1, 2]}, 'watts': {'data': [100, 200, 300]}}
        result = self.client.post(f'/api/activities/{ride.pk}/timeline/', {'source': 'strava'})
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(streams.call_args.args[1], 77)

    def test_pages_through_a_second_shared_by_a_whole_page_before_moving_on(self):
        day = timedelta(days=1)
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10), activity(11)]),
            reply(200, [activity(10), activity(11)]),  # Only rides from that same second.
            reply(200, [activity(12), activity(13, START - day)]),
            reply(200, []),
        ]) as upstream:
            for _ in range(3):
                self.assertFalse(self.client.post(self.endpoint).json()['done'])
            self.assertEqual(self.client.post(self.endpoint).json(), {'done': True, 'scanned': 4, 'imported': 4})
        params = [(call.kwargs['params']['before'], call.kwargs['params']['page']) for call in upstream.call_args_list]
        start = int(START.timestamp())
        self.assertEqual(params[1:], [(start + 1, 1), (start + 1, 2), (start - 86400 + 1, 1)])

    def test_separate_short_rides_close_together_are_not_linked(self):
        fit = self.athlete.activities.create(started_at=START, duration_seconds=45, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10, START + timedelta(seconds=90), moving_time=60, distance=300)]), reply(200, []),
        ]):
            self.assertEqual(self.client.post(self.endpoint).json()['imported'], 1)
        fit.refresh_from_db()
        self.assertIsNone(fit.strava_id)

    def test_a_nearby_short_ride_without_overlap_is_not_linked(self):
        fit = self.athlete.activities.create(started_at=START, duration_seconds=45, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10, START + timedelta(seconds=50), moving_time=60, distance=0)]), reply(200, []),
        ]):
            self.assertEqual(self.client.post(self.endpoint).json()['imported'], 1)
        fit.refresh_from_db()
        self.assertIsNone(fit.strava_id)

    def test_a_page_fetched_before_switching_strava_accounts_is_not_saved(self):
        def switch_accounts(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(strava_athlete_id=456)
            return reply(200, [activity(10)])
        with patch('training.services.strava.requests.get', side_effect=switch_accounts):
            self.assertEqual(self.client.post(self.endpoint).status_code, 409)
        self.assertFalse(self.athlete.activities.exists())

    def test_recent_sync_reports_a_strava_outage_as_an_error(self):
        self.athlete.strava_token_expires_at = django_timezone.now() - timedelta(seconds=10)
        self.athlete.strava_refresh_token = 'old-refresh'
        self.athlete.save(update_fields=['strava_token_expires_at', 'strava_refresh_token'])
        with self.settings(STRAVA_CLIENT_ID='test-id', STRAVA_CLIENT_SECRET='test-secret'), \
             patch('training.services.strava.requests.post', return_value=reply(429)):
            response = self.client.post('/api/strava/sync/')
        self.assertEqual(response.status_code, 429)
        self.assertIn('limiting', response.json()['detail'])

    def test_a_paused_ride_still_links_to_its_fit_upload(self):
        # The device timer ran 60 min; Strava counts 50 min moving inside a 65 min span.
        fit = self.athlete.activities.create(started_at=START, duration_seconds=3600, distance_km=30, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10, moving_time=3000, elapsed_time=3900, distance=30_100)]), reply(200, []),
        ]):
            self.assertEqual(self.client.post(self.endpoint).json()['imported'], 0)
        fit.refresh_from_db()
        self.assertEqual(fit.strava_id, 10)

    def test_resuming_after_another_tab_finished_does_not_start_over(self):
        with patch('training.services.strava.requests.get', side_effect=[reply(200, [activity(10)]), reply(200, [])]):
            self.client.post(self.endpoint)
            self.assertTrue(self.client.post(self.endpoint).json()['done'])
        with patch('training.services.strava.requests.get') as upstream:
            late = self.client.post(self.endpoint, {'resume': True}, content_type='application/json')
        self.assertEqual(late.json(), {'done': True, 'scanned': 1, 'imported': 1})
        upstream.assert_not_called()
        self.assertFalse(self.client.get('/api/strava/status/').json()['history_pending'])

    def test_a_long_stop_without_auto_pause_still_links_to_its_fit_upload(self):
        # Timer and Strava elapsed time both 120 min; only 80 min moving after a cafe stop.
        fit = self.athlete.activities.create(started_at=START, duration_seconds=7200, distance_km=50, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[
            reply(200, [activity(10, moving_time=4800, elapsed_time=7200, distance=50_000)]), reply(200, []),
        ]):
            self.client.post(self.endpoint)
        fit.refresh_from_db()
        self.assertEqual(fit.strava_id, 10)

    def test_links_the_matching_upload_when_a_warm_up_file_starts_nearby(self):
        self.athlete.activities.create(started_at=START - timedelta(seconds=90), duration_seconds=300, source='fit')
        main = self.athlete.activities.create(started_at=START, duration_seconds=3600, source='fit')
        with patch('training.services.strava.requests.get', side_effect=[reply(200, [activity(10)]), reply(200, [])]):
            self.assertEqual(self.client.post(self.endpoint).json()['imported'], 0)
        main.refresh_from_db()
        self.assertEqual(main.strava_id, 10)
