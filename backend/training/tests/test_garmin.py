"""Garmin Connect: OAuth PKCE binding, the Training API payload, sending and
resending workouts, token refresh and disconnect."""
from datetime import date, timedelta
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import Athlete, Workout
from training.services import garmin
from training.services.workout_structure import normalize_workout, validate_structure
from training.tests.test_workout_export import CLASSIC

CONFIGURED = override_settings(GARMIN_CLIENT_ID='cid', GARMIN_CLIENT_SECRET='secret',
                               GARMIN_REDIRECT_URI='https://example.test/api/garmin/callback/',
                               FRONTEND_URL='https://example.test')


def reply(status=200, payload=None):
    response = MagicMock(status_code=status, ok=200 <= status < 300, content=b'{}' if payload is not None else b'')
    response.json.return_value = payload
    return response


@CONFIGURED
class GarminTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.user = users.create_user('rider', password='pw-12345678')
        self.other_user = users.create_user('other', password='pw-12345678')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=200, performance_data_confirmed=True)
        self.other = Athlete.objects.create(user=self.other_user, name='Other')
        self.workout = Workout.objects.create(athlete=self.athlete, scheduled_date=date(2026, 12, 14), name='VO2',
                                              workout_type='VO2', structure=validate_structure(CLASSIC))
        self.client = Client(); self.client.force_login(self.user)

    def connect_athlete(self, expires_in=timedelta(hours=1)):
        self.athlete.garmin_user_id = 'g-1'
        self.athlete.garmin_access_token = 'access'
        self.athlete.garmin_refresh_token = 'refresh'
        self.athlete.garmin_token_expires_at = timezone.now() + expires_in
        self.athlete.save()

    # ---------------------------------------------------------------- OAuth

    def start_connect(self):
        url = self.client.get('/api/garmin/connect/', {'return_to': '/calendar'}).json()['auth_url']
        return parse_qs(urlparse(url).query)

    def test_connect_sends_pkce_and_callback_binds_to_user(self):
        params = self.start_connect()
        self.assertEqual(params['code_challenge_method'], ['S256'])
        verifier = self.client.session['garmin_oauth']['verifier']
        with patch('training.services.garmin.requests.post', return_value=reply(200, {
                'access_token': 'a', 'refresh_token': 'r', 'expires_in': 86400})) as post, \
             patch('training.services.garmin.requests.get', return_value=reply(200, {'userId': 'g-42'})):
            response = self.client.get('/api/garmin/callback/', {'state': params['state'][0], 'code': 'c'})
        self.assertEqual(response.url, 'https://example.test/calendar?garmin=connected')
        sent = post.call_args.kwargs['data']
        self.assertEqual((sent['code_verifier'], sent['grant_type']), (verifier, 'authorization_code'))
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.garmin_user_id, self.athlete.garmin_access_token), ('g-42', 'a'))

    def test_callback_rejects_bad_state_replay_and_other_user(self):
        params = self.start_connect()
        self.assertEqual(self.client.get('/api/garmin/callback/', {'state': 'wrong', 'code': 'c'}).status_code, 400)
        # The state was consumed by the failed attempt, so the real one can't be replayed.
        self.assertEqual(self.client.get('/api/garmin/callback/', {'state': params['state'][0], 'code': 'c'}).status_code, 400)
        params = self.start_connect()
        other = Client(); other.force_login(self.other_user)
        self.assertEqual(other.get('/api/garmin/callback/', {'state': params['state'][0], 'code': 'c'}).status_code, 400)

    def test_return_to_cannot_redirect_off_site(self):
        self.client.get('/api/garmin/connect/', {'return_to': '//evil.test/x'})
        self.assertEqual(self.client.session['garmin_oauth']['return_to'], '/calendar')

    def test_garmin_user_linked_to_another_account_is_refused(self):
        Athlete.objects.filter(pk=self.other.pk).update(garmin_user_id='g-42')
        params = self.start_connect()
        with patch('training.services.garmin.requests.post', return_value=reply(200, {'access_token': 'a'})), \
             patch('training.services.garmin.requests.get', return_value=reply(200, {'userId': 'g-42'})):
            response = self.client.get('/api/garmin/callback/', {'state': params['state'][0], 'code': 'c'})
        self.assertIn('garmin=linked_elsewhere', response.url)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.garmin_access_token)

    # -------------------------------------------------------------- payload

    def test_payload_uses_watts_from_confirmed_ftp_and_flat_step_order(self):
        payload = garmin.build_workout(normalize_workout(self.workout)['workout'], self.athlete)
        self.assertEqual(payload['sport'], 'CYCLING')
        warmup, repeat, cooldown = payload['steps']
        self.assertEqual((warmup['targetType'], warmup['targetValueLow'], warmup['targetValueHigh']), ('POWER', 100, 130))
        self.assertEqual((warmup['durationType'], warmup['durationValue']), ('TIME', 600))
        self.assertEqual((repeat['type'], repeat['repeatValue'], repeat['stepOrder']), ('WorkoutRepeatStep', 4, 2))
        work = repeat['steps'][0]
        self.assertEqual((work['stepOrder'], work['targetValueLow'], work['targetValueHigh']), (3, 210, 220))
        self.assertEqual((work['secondaryTargetType'], work['secondaryTargetValueLow']), ('CADENCE', 90))
        self.assertEqual(cooldown['stepOrder'], 5)
        self.assertEqual(cooldown['durationType'], 'OPEN')
        self.assertEqual(cooldown['targetValueLow'], 1)   # "below 60%" still needs a low end

    def test_percent_ftp_needs_confirmed_ftp(self):
        self.athlete.performance_data_confirmed = False
        codes = [i['code'] for i in garmin.check(normalize_workout(self.workout)['workout'], self.athlete)]
        self.assertIn('ftp_required', codes)

    # ----------------------------------------------------------------- send

    def test_send_creates_and_schedules_then_resend_replaces(self):
        self.connect_athlete()
        calls = []

        def fake(method, url, **kwargs):
            calls.append((method, url.replace(garmin.API_BASE, ''), kwargs.get('json')))
            if method == 'POST' and url == garmin.WORKOUT_URL:
                return reply(200, {'workoutId': 555})
            if method == 'POST':
                return reply(200, 777)
            return reply(204)

        with patch('training.services.garmin.requests.request', side_effect=fake):
            response = self.client.post(f'/api/workouts/{self.workout.id}/garmin/')
            self.assertEqual(response.status_code, 200, response.content)
            self.workout.refresh_from_db()
            self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_schedule_id), ('555', '777'))
            self.assertEqual(calls[1][2], {'workoutId': 555, 'date': '2026-12-14'})
            calls.clear()
            self.client.post(f'/api/workouts/{self.workout.id}/garmin/')
        self.assertEqual([c[:2] for c in calls[:2]], [('DELETE', '/training-api/schedule/777'),
                                                      ('DELETE', '/training-api/workout/555')])

    def test_unreadable_garmin_response_is_a_clean_error(self):
        self.connect_athlete()
        bad = reply(200, {}); bad.json.side_effect = ValueError('not json')
        with patch('training.services.garmin.requests.request', return_value=bad):
            response = self.client.post(f'/api/workouts/{self.workout.id}/garmin/')
        self.assertEqual(response.status_code, 502)

    def test_send_requires_owner_and_connection(self):
        other = Client(); other.force_login(self.other_user)
        self.assertEqual(other.post(f'/api/workouts/{self.workout.id}/garmin/').status_code, 404)
        self.assertEqual(self.client.post(f'/api/workouts/{self.workout.id}/garmin/').status_code, 409)

    def test_expired_token_is_refreshed_and_rotated(self):
        self.connect_athlete(expires_in=timedelta(minutes=5))
        with patch('training.services.garmin.requests.post', return_value=reply(200, {
                'access_token': 'new', 'refresh_token': 'new-refresh', 'expires_in': 86400})) as post:
            self.assertEqual(garmin.valid_token(self.athlete), 'new')
        self.assertEqual(post.call_args.kwargs['data']['refresh_token'], 'refresh')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.garmin_refresh_token, 'new-refresh')

    def test_refused_refresh_disconnects(self):
        self.connect_athlete(expires_in=timedelta(minutes=-1))
        with patch('training.services.garmin.requests.post', return_value=reply(400, {})):
            response = self.client.post(f'/api/workouts/{self.workout.id}/garmin/')
        self.assertEqual(response.json()['code'], 'garmin_not_connected')
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.garmin_user_id)

    def test_disconnect_deregisters_and_clears_links(self):
        self.connect_athlete()
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='555', garmin_schedule_id='777')
        with patch('training.services.garmin.requests.delete') as delete:
            self.client.post('/api/garmin/disconnect/')
        self.assertEqual(delete.call_args.args[0], garmin.REGISTRATION_URL)
        self.athlete.refresh_from_db(); self.workout.refresh_from_db()
        self.assertIsNone(self.athlete.garmin_access_token)
        self.assertEqual(self.workout.garmin_workout_id, '')

    # ------------------------------------------------------------ readiness

    def test_device_info_offers_garmin_only_when_configured(self):
        keys = [p['key'] for p in self.client.get(f'/api/workouts/{self.workout.id}/device/').json()['platforms']]
        self.assertIn('garmin', keys)
        with override_settings(GARMIN_CLIENT_ID=''):
            info = self.client.get(f'/api/workouts/{self.workout.id}/device/').json()
        self.assertNotIn('garmin', [p['key'] for p in info['platforms']])
        self.assertIn('garmin', [p['key'] for p in info['unavailable']])

    def test_calendar_status_shows_sent_and_a_failed_update(self):
        status = lambda: self.client.get(f'/api/workouts/{self.workout.id}/').json()['device_status']['garmin']
        self.assertIsNone(status())
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='g1', garmin_schedule_id='s1')
        self.assertEqual(status(), 'sent')
        Workout.objects.filter(pk=self.workout.pk).update(garmin_out_of_date=True)
        self.assertEqual(status(), 'out_of_date')


@CONFIGURED
class GarminKeepInSyncTests(TestCase):
    """A workout already on Garmin follows edits, moves and deletes."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('rider2', password='pw-12345678')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=200, performance_data_confirmed=True,
                                              garmin_user_id='g-1', garmin_access_token='access',
                                              garmin_refresh_token='refresh',
                                              garmin_token_expires_at=timezone.now() + timedelta(hours=1))
        self.workout = Workout.objects.create(athlete=self.athlete, scheduled_date=date(2026, 12, 14), name='VO2',
                                              workout_type='VO2', structure=validate_structure(CLASSIC),
                                              garmin_workout_id='555', garmin_schedule_id='777')
        self.client = Client(); self.client.force_login(self.user)
        self.calls = []

    def fake_garmin(self, fail=False):
        def fake(method, url, **kwargs):
            self.calls.append((method, url.replace(garmin.API_BASE, ''), kwargs.get('json')))
            if fail:
                raise garmin.requests.ConnectionError('down')
            if method == 'POST' and url == garmin.WORKOUT_URL:
                return reply(200, {'workoutId': 556})
            if method == 'POST':
                return reply(200, 778)
            return reply(204)
        return patch('training.services.garmin.requests.request', side_effect=fake)

    def patch_workout(self, body):
        return self.client.patch(f'/api/workouts/{self.workout.id}/', body, content_type='application/json')

    def test_moving_a_sent_workout_replaces_the_garmin_copy(self):
        with self.fake_garmin():
            response = self.patch_workout({'scheduled_date': '2026-12-16'})
        self.assertEqual(response.json()['garmin_sync'], 'updated')
        self.assertEqual([c[:2] for c in self.calls[:2]], [('DELETE', '/training-api/schedule/777'),
                                                          ('DELETE', '/training-api/workout/555')])
        self.assertEqual(self.calls[-1][2], {'workoutId': 556, 'date': '2026-12-16'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_schedule_id), ('556', '778'))

    def test_status_change_does_not_touch_garmin(self):
        with self.fake_garmin():
            response = self.patch_workout({'status': 'completed'})
        self.assertEqual((response.json()['garmin_sync'], self.calls), ('unchanged', []))

    def test_workout_that_can_no_longer_be_sent_is_removed_from_garmin(self):
        with self.fake_garmin():
            response = self.patch_workout({'structure': None, 'notes': 'ride how you feel'})
        self.assertEqual(response.json()['garmin_sync'], 'removed')
        self.assertEqual([c[0] for c in self.calls], ['DELETE', 'DELETE'])
        self.workout.refresh_from_db()
        self.assertEqual(self.workout.garmin_workout_id, '')

    def test_garmin_unreachable_keeps_the_move_and_reports_it(self):
        with self.fake_garmin(fail=True):
            response = self.patch_workout({'scheduled_date': '2026-12-16'})
        self.assertEqual((response.status_code, response.json()['garmin_sync']), (200, 'failed'))
        self.workout.refresh_from_db()
        self.assertEqual(self.workout.scheduled_date, date(2026, 12, 16))
        self.assertTrue(self.workout.garmin_out_of_date)

    def test_identical_retry_after_a_failure_syncs(self):
        with self.fake_garmin(fail=True):
            self.patch_workout({'scheduled_date': '2026-12-16'})
        with self.fake_garmin():
            response = self.patch_workout({'scheduled_date': '2026-12-16'})
        self.assertEqual(response.json()['garmin_sync'], 'updated')
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_out_of_date), ('556', False))

    def test_failed_schedule_keeps_the_new_copy_tracked(self):
        def fake(method, url, **kwargs):
            if method == 'POST' and url == garmin.SCHEDULE_URL:
                raise garmin.requests.ConnectionError('down')
            return reply(200, {'workoutId': 556}) if method == 'POST' else reply(204)
        with patch('training.services.garmin.requests.request', side_effect=fake):
            self.patch_workout({'scheduled_date': '2026-12-16'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_schedule_id,
                          self.workout.garmin_out_of_date), ('556', '', True))

    def test_replacement_uses_the_current_garmin_ids_not_a_stale_copy(self):
        stale = Workout.objects.get(pk=self.workout.pk)   # still holds 555 / 777
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='600', garmin_schedule_id='700')
        with self.fake_garmin():
            garmin.sync_change(stale)
        self.assertEqual([c[:2] for c in self.calls[:2]], [('DELETE', '/training-api/schedule/700'),
                                                          ('DELETE', '/training-api/workout/600')])

    def test_deleting_a_sent_workout_deletes_the_garmin_copy(self):
        with self.fake_garmin():
            response = self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual((response.status_code, response.json()['garmin_sync']), (200, 'removed'))
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/training-api/schedule/777'),
                                                      ('DELETE', '/training-api/workout/555')])
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())

    def test_deleting_still_works_when_garmin_is_down_and_says_so(self):
        with self.fake_garmin(fail=True):
            response = self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual((response.status_code, response.json()['garmin_sync']), (200, 'failed'))
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())

    def test_unsent_workout_never_calls_garmin(self):
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='', garmin_schedule_id='')
        with self.fake_garmin():
            self.patch_workout({'scheduled_date': '2026-12-16'})
            self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual(self.calls, [])

    def test_garmin_ids_cannot_be_set_through_the_api(self):
        with self.fake_garmin():
            self.patch_workout({'garmin_workout_id': '999', 'garmin_schedule_id': '888'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_schedule_id), ('555', '777'))

    def test_weekly_plan_move_and_delete_follow_to_garmin(self):
        from training.models import TrainingWeek
        from training.services.coaching import persist
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 12, 14), objective='base',
                                           generator_version='test')
        Workout.objects.filter(pk=self.workout.pk).update(training_week=week, plan={'session_type': 'endurance'})
        self.workout.refresh_from_db()
        with self.fake_garmin():
            persist.adjust(self.workout, 'move', '2026-12-17')
            self.assertEqual(self.calls[-1][2], {'workoutId': 556, 'date': '2026-12-17'})
            self.calls.clear()
            self.workout.refresh_from_db()
            persist.adjust(self.workout, 'delete')
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/training-api/schedule/778'),
                                                      ('DELETE', '/training-api/workout/556')])

    # ---------------------------------------------------- failure handling

    def test_token_refresh_failure_marks_the_workout_out_of_date(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(garmin_token_expires_at=timezone.now())
        with patch('training.services.garmin.requests.post', side_effect=garmin.requests.ConnectionError('down')):
            response = self.patch_workout({'scheduled_date': '2026-12-16'})
        self.assertEqual(response.json()['garmin_sync'], 'failed')
        self.workout.refresh_from_db()
        self.assertTrue(self.workout.garmin_out_of_date)

    def test_rejected_access_disconnects_garmin(self):
        with patch('training.services.garmin.requests.request', return_value=reply(401, {})):
            response = self.patch_workout({'scheduled_date': '2026-12-16'})
        self.assertEqual(response.json()['garmin_sync'], 'disconnected')
        self.athlete.refresh_from_db(); self.workout.refresh_from_db()
        self.assertIsNone(self.athlete.garmin_access_token)
        self.assertEqual(self.workout.garmin_workout_id, '')

    def test_payload_comes_from_the_saved_workout_not_a_stale_copy(self):
        stale = Workout.objects.get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).update(name='Newer name')
        with self.fake_garmin():
            garmin.sync_change(stale)
        created = next(c for c in self.calls if c[0] == 'POST' and c[1] == '/training-api/workout')
        self.assertEqual(created[2]['workoutName'], 'Newer name')

    def test_failed_removal_is_queued_retried_and_reported(self):
        from training.models import PendingGarminDeletion
        with self.fake_garmin(fail=True):
            self.assertEqual(self.client.delete(f'/api/workouts/{self.workout.id}/').json()['garmin_sync'], 'failed')
            # Still unreachable when the dashboard checks in: the removal stays queued.
            self.assertEqual(self.client.get('/api/garmin/status/').json()['pending_removals'], 1)
        self.calls.clear()
        with self.fake_garmin():
            status = self.client.get('/api/garmin/status/').json()   # the dashboard retries the queue
        self.assertEqual(status['pending_removals'], 0)
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/training-api/schedule/777'),
                                                      ('DELETE', '/training-api/workout/555')])
        self.assertFalse(PendingGarminDeletion.objects.exists())

    def test_dashboard_status_check_retries_queued_removals(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='555', garmin_schedule_id='777')
        with self.fake_garmin():
            status = self.client.get('/api/garmin/status/').json()
        self.assertEqual(status['pending_removals'], 0)
        self.assertEqual([c[0] for c in self.calls], ['DELETE', 'DELETE'])

    def test_weekly_plan_delete_failure_is_queued(self):
        from training.models import PendingGarminDeletion, TrainingWeek
        from training.services.coaching import persist
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 12, 14), objective='base',
                                           generator_version='test')
        Workout.objects.filter(pk=self.workout.pk).update(training_week=week, plan={'session_type': 'endurance'})
        self.workout.refresh_from_db()
        with self.fake_garmin(fail=True):
            persist.adjust(self.workout, 'delete')
        self.assertEqual(list(PendingGarminDeletion.objects.values_list('garmin_workout_id', flat=True)), ['555'])

    def test_queued_removals_survive_a_disconnect_and_run_when_the_account_returns(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='1')
        with patch('training.services.garmin.requests.delete'):
            self.client.post('/api/garmin/disconnect/')
        self.assertTrue(PendingGarminDeletion.objects.exists())
        with patch('training.services.garmin.requests.post', return_value=reply(200, {'access_token': 'a2'})), \
             patch('training.services.garmin.requests.get', return_value=reply(200, {'userId': 'g-1'})):
            garmin.connect(self.athlete, 'code', 'verifier')
        with self.fake_garmin():
            self.assertEqual(garmin.flush_removals(self.athlete), 'removed')
        self.assertFalse(PendingGarminDeletion.objects.exists())

    # ------------------------------------------------------ concurrency

    def test_edit_saved_with_a_stale_instance_keeps_the_current_garmin_ids(self):
        from training.views import WorkoutViewSet
        stale = Workout.objects.get(pk=self.workout.pk)          # loaded before a send commits
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='600', garmin_schedule_id='700')
        with patch.object(WorkoutViewSet, 'get_object', return_value=stale), self.fake_garmin():
            self.patch_workout({'status': 'completed'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_schedule_id), ('600', '700'))

    def test_removal_is_recorded_with_the_delete_even_if_the_worker_dies(self):
        from training.models import PendingGarminDeletion
        with patch('training.services.garmin.flush_removals', side_effect=RuntimeError('worker died')):
            with self.assertRaises(RuntimeError):
                garmin.delete_workout(self.workout)
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())
        self.assertEqual(list(PendingGarminDeletion.objects.values_list('garmin_workout_id', flat=True)), ['555'])

    def test_sending_a_workout_deleted_meanwhile_is_handled(self):
        stale = Workout.objects.get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).delete()
        with self.fake_garmin():
            self.assertEqual(garmin.sync_change(stale), 'unchanged')
            with self.assertRaises(garmin.WorkoutGone):
                garmin.send_workout(stale)

    def test_rejected_access_during_queued_cleanup_disconnects(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='555')
        with patch('training.services.garmin.requests.request', return_value=reply(401, {})):
            status = self.client.get('/api/garmin/status/').json()
        self.assertEqual((status['connected'], status['pending_removals']), (False, 0))
        # Kept for a reconnect of the same account, so the copy can still be removed.
        self.assertTrue(PendingGarminDeletion.objects.filter(garmin_workout_id='555').exists())

    def test_weekly_plan_edit_with_an_instance_from_before_the_first_send_still_syncs(self):
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='', garmin_schedule_id='')
        stale = Workout.objects.get(pk=self.workout.pk)       # loaded before the send
        Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='555', garmin_schedule_id='777')
        with self.fake_garmin():
            self.assertEqual(garmin.sync_change(stale), 'updated')

    def test_editing_a_workout_deleted_meanwhile_is_a_404(self):
        from training.views import WorkoutViewSet
        stale = Workout.objects.get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).delete()
        with patch.object(WorkoutViewSet, 'get_object', return_value=stale), self.fake_garmin():
            self.assertEqual(self.patch_workout({'scheduled_date': '2026-12-16'}).status_code, 404)

    def test_status_edit_from_a_stale_load_does_not_restore_an_old_date(self):
        from training.views import WorkoutViewSet
        stale = Workout.objects.get(pk=self.workout.pk)                  # date 14 Dec
        Workout.objects.filter(pk=self.workout.pk).update(scheduled_date=date(2026, 12, 16))
        with patch.object(WorkoutViewSet, 'get_object', return_value=stale), self.fake_garmin():
            self.patch_workout({'status': 'completed'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.scheduled_date, self.workout.status), (date(2026, 12, 16), 'completed'))

    def test_edit_is_marked_for_sync_before_the_sync_runs(self):
        with patch('training.services.garmin.sync_change', side_effect=RuntimeError('worker died')):
            with self.assertRaises(RuntimeError):
                self.patch_workout({'scheduled_date': '2026-12-16'})
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.scheduled_date, self.workout.garmin_out_of_date), (date(2026, 12, 16), True))

    def test_created_garmin_id_survives_a_crash_while_scheduling(self):
        def fake(method, url, **kwargs):
            if method == 'POST' and url == garmin.SCHEDULE_URL:
                raise RuntimeError('worker died')
            return reply(200, {'workoutId': 556}) if method == 'POST' else reply(204)
        with patch('training.services.garmin.requests.request', side_effect=fake):
            with self.assertRaises(RuntimeError):
                garmin.sync_change(self.workout)
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_out_of_date), ('556', True))

    def test_edit_between_create_and_schedule_is_not_scheduled_with_old_content(self):
        real_call = garmin._call

        def call(method, url, token, **kwargs):
            result = real_call(method, url, token, **kwargs)
            if method == 'POST' and url == garmin.WORKOUT_URL:
                # An edit commits right after Garmin created the copy.
                Workout.objects.filter(pk=self.workout.pk).update(name='Edited meanwhile', garmin_out_of_date=True)
            return result

        with self.fake_garmin(), patch('training.services.garmin._call', side_effect=call):
            outcome = garmin.sync_change(self.workout)
        self.assertEqual(outcome, 'superseded')
        self.assertFalse(any(c[1] == '/training-api/schedule' and c[0] == 'POST' for c in self.calls))
        self.workout.refresh_from_db()
        self.assertTrue(self.workout.garmin_out_of_date)   # the edit's own sync will replace the copy

    def test_edit_of_a_workout_deleted_right_after_saving_is_a_404(self):
        real_refresh = Workout.refresh_from_db

        def deleted_meanwhile(instance, *args, **kwargs):
            Workout.objects.filter(pk=instance.pk).delete()
            return real_refresh(instance, *args, **kwargs)

        with patch.object(Workout, 'refresh_from_db', deleted_meanwhile), self.fake_garmin():
            self.assertEqual(self.patch_workout({'scheduled_date': '2026-12-16'}).status_code, 404)

    def test_a_401_for_an_old_token_does_not_undo_a_reconnect(self):
        stale = Workout.objects.select_related('athlete').get(pk=self.workout.pk)   # athlete token 'access'

        def fake(method, url, headers=None, **kwargs):
            # Garmin rejects the old token; meanwhile the rider reconnected.
            Athlete.objects.filter(pk=self.athlete.pk).update(garmin_access_token='new-access',
                                                              garmin_token_expires_at=timezone.now() + timedelta(hours=1))
            return reply(401, {})

        Athlete.objects.filter(pk=self.athlete.pk).update(garmin_access_token='access')
        with patch('training.services.garmin.requests.request', side_effect=fake):
            self.assertEqual(garmin.sync_change(stale), 'failed')   # not "disconnected": the new connection stands
        self.athlete.refresh_from_db(); self.workout.refresh_from_db()
        self.assertEqual(self.athlete.garmin_access_token, 'new-access')
        self.assertTrue(self.workout.garmin_out_of_date)

    def test_one_failing_removal_does_not_block_the_rest(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='bad')
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='good')

        def fake(method, url, **kwargs):
            return reply(403, {}) if url.endswith('/bad') else reply(204)

        with patch('training.services.garmin.requests.request', side_effect=fake):
            self.assertEqual(garmin.flush_removals(self.athlete), 'failed')
        self.assertEqual(list(PendingGarminDeletion.objects.values_list('garmin_workout_id', flat=True)), ['bad'])

    def test_delete_reports_its_own_removal_not_the_queues(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='bad')

        def fake(method, url, **kwargs):
            return reply(403, {}) if url.endswith('/bad') else reply(204)

        with patch('training.services.garmin.requests.request', side_effect=fake):
            response = self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual(response.json()['garmin_sync'], 'removed')

    def test_queued_removals_for_another_garmin_account_are_not_sent_with_this_token(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-old', garmin_workout_id='1')
        with self.fake_garmin():
            garmin.flush_removals(self.athlete)
        self.assertEqual(self.calls, [])

    def test_connecting_a_different_garmin_account_drops_the_old_accounts_links(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='1')
        with patch('training.services.garmin.requests.post', return_value=reply(200, {'access_token': 'a2'})), \
             patch('training.services.garmin.requests.get', return_value=reply(200, {'userId': 'g-2'})):
            self.assertTrue(garmin.connect(self.athlete, 'code', 'verifier'))
        self.workout.refresh_from_db(); self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.garmin_user_id, self.workout.garmin_workout_id), ('g-2', ''))
        # The old account's entry is kept for that account, but not counted or sent for this one.
        self.assertTrue(PendingGarminDeletion.objects.filter(garmin_user_id='g-1').exists())
        self.assertEqual(garmin.pending_for_account(self.athlete).count(), 0)

    def test_send_reports_the_date_garmin_was_given(self):
        from training.views import garmin as garmin_views
        stale = Workout.objects.select_related('athlete').get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).update(scheduled_date=date(2026, 12, 18))
        with patch.object(garmin_views, 'own_workout', return_value=stale), self.fake_garmin():
            response = self.client.post(f'/api/workouts/{self.workout.id}/garmin/')
        self.assertEqual(response.json()['scheduled_date'], '2026-12-18')
        self.assertEqual(self.calls[-1][2]['date'], '2026-12-18')

    def test_failing_removals_rotate_so_later_ones_are_tried(self):
        from training.models import PendingGarminDeletion
        for n in range(garmin.DRAIN_BATCH):
            PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id=f'bad{n}')
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='good')

        def fake(method, url, **kwargs):
            return reply(403, {}) if '/bad' in url else reply(204)

        with patch('training.services.garmin.requests.request', side_effect=fake):
            garmin.flush_removals(self.athlete)   # the five failing ones, now marked as attempted
            garmin.flush_removals(self.athlete)   # the untried one goes first
        self.assertFalse(PendingGarminDeletion.objects.filter(garmin_workout_id='good').exists())

    def test_a_retry_resumes_after_the_schedule_was_already_removed(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1',
                                             garmin_workout_id='555', garmin_schedule_id='777')
        calls = []

        def first(method, url, **kwargs):
            calls.append(url)
            return reply(204) if '/schedule/' in url else reply(500, {})

        def second(method, url, **kwargs):
            calls.append(url)
            return reply(204)

        with patch('training.services.garmin.requests.request', side_effect=first):
            garmin.flush_removals(self.athlete)
        calls.clear()
        with patch('training.services.garmin.requests.request', side_effect=second):
            garmin.flush_removals(self.athlete)
        self.assertEqual([u.replace(garmin.API_BASE, '') for u in calls], ['/training-api/workout/555'])
        self.assertFalse(PendingGarminDeletion.objects.exists())

    def test_queueing_uses_the_current_account_not_a_stale_copy(self):
        stale_athlete = Athlete.objects.get(pk=self.athlete.pk)
        stale_athlete.garmin_access_token = None   # loaded before Garmin was (re)connected
        stale_athlete.garmin_user_id = None
        pending = garmin.queue_removal(stale_athlete, '555', '777')
        self.assertEqual((pending.garmin_user_id, pending.garmin_workout_id), ('g-1', '555'))

    def test_unsendable_workout_whose_removal_fails_is_queued_not_flagged(self):
        from training.models import PendingGarminDeletion
        with self.fake_garmin(fail=True):
            response = self.patch_workout({'structure': None, 'notes': 'ride how you feel'})
        self.assertEqual(response.json()['garmin_sync'], 'removal_pending')
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.garmin_workout_id, self.workout.garmin_out_of_date), ('', False))
        self.assertEqual(list(PendingGarminDeletion.objects.values_list('garmin_workout_id', flat=True)), ['555'])

    def test_drain_tolerates_an_entry_finished_by_another_request(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1',
                                             garmin_workout_id='555', garmin_schedule_id='777')

        def fake(method, url, **kwargs):
            PendingGarminDeletion.objects.all().delete()   # the other request finished it
            return reply(500, {}) if '/workout/' in url else reply(204)

        with patch('training.services.garmin.requests.request', side_effect=fake):
            garmin.flush_removals(self.athlete)   # no error
        self.assertFalse(PendingGarminDeletion.objects.exists())

    def test_drain_stops_at_its_time_budget(self):
        from training.models import PendingGarminDeletion
        PendingGarminDeletion.objects.create(athlete=self.athlete, garmin_user_id='g-1', garmin_workout_id='555')
        with patch.object(garmin, 'DRAIN_BUDGET_SECONDS', 0), self.fake_garmin():
            self.assertEqual(garmin.flush_removals(self.athlete), 'failed')
        self.assertEqual(self.calls, [])

    def test_sync_after_an_account_switch_cleared_the_link_does_nothing(self):
        stale = Workout.objects.get(pk=self.workout.pk)
        # A switch cleared the link between the eligibility check and the lock.
        with patch.object(garmin, 'is_connected', return_value=True), self.fake_garmin():
            Workout.objects.filter(pk=self.workout.pk).update(garmin_workout_id='', garmin_schedule_id='')
            outcome = garmin._replace_copy(stale, 'sync')
        self.assertEqual((outcome, self.calls), ('unchanged', []))
