"""Wahoo Cloud API: OAuth binding, the plan.json mapping, sending, resending,
removal on delete, token refresh and disconnect."""
import base64
import json
from datetime import date, timedelta
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import Athlete, PendingWahooDeletion, Workout
from training.services import wahoo
from training.services.workout_structure import normalize_workout, validate_structure
from training.tests.test_workout_export import CLASSIC

CONFIGURED = override_settings(WAHOO_CLIENT_ID='wid', WAHOO_CLIENT_SECRET='wsecret',
                               WAHOO_REDIRECT_URI='https://example.test/api/wahoo/callback/',
                               FRONTEND_URL='https://example.test')
TIMED = {'version': 1, 'steps': [
    {'kind': 'warmup', 'label': 'Warmup', 'duration': {'type': 'time', 'seconds': 600},
     'target': {'type': 'power_ftp', 'low': 50, 'high': 65}},
    {'kind': 'repeat', 'count': 4, 'steps': [
        {'kind': 'work', 'label': 'Work', 'duration': {'type': 'time', 'seconds': 300},
         'target': {'type': 'power_ftp', 'low': 105, 'high': 110}, 'cadence': {'low': 90, 'high': 100}},
        {'kind': 'recovery', 'label': 'Rec', 'duration': {'type': 'time', 'seconds': 180},
         'target': {'type': 'power_watts', 'low': 120, 'high': 140}}]},
    {'kind': 'cooldown', 'label': 'Cool', 'duration': {'type': 'distance', 'meters': 2000},
     'target': {'type': 'hr_bpm', 'low': 0, 'high': 130}},
]}


def reply(status=200, payload=None):
    response = MagicMock(status_code=status, ok=200 <= status < 300, content=b'{}' if payload is not None else b'')
    response.json.return_value = payload
    return response


@CONFIGURED
class WahooTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.user = users.create_user('rider', password='pw-12345678')
        self.other_user = users.create_user('other', password='pw-12345678')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=250, performance_data_confirmed=True)
        self.other = Athlete.objects.create(user=self.other_user, name='Other')
        self.workout = Workout.objects.create(athlete=self.athlete, scheduled_date=date(2026, 12, 14), name='VO2',
                                              workout_type='VO2', duration_minutes=60,
                                              structure=validate_structure(TIMED))
        self.client = Client(); self.client.force_login(self.user)
        self.calls = []

    def connect_athlete(self, expires_in=timedelta(hours=1)):
        Athlete.objects.filter(pk=self.athlete.pk).update(
            wahoo_user_id='w-1', wahoo_access_token='access', wahoo_refresh_token='refresh',
            wahoo_token_expires_at=timezone.now() + expires_in)
        self.athlete.refresh_from_db()

    def fake_wahoo(self):
        def fake(method, url, **kwargs):
            self.calls.append((method, url.replace(wahoo.API_BASE, ''), kwargs.get('data')))
            if method == 'POST' and url == wahoo.PLANS_URL:
                return reply(200, {'id': 31})
            if method == 'POST':
                return reply(200, {'id': 41})
            return reply(204)
        return patch('training.services.wahoo.requests.request', side_effect=fake)

    # ---------------------------------------------------------------- OAuth

    def start_connect(self):
        url = self.client.get('/api/wahoo/connect/', {'return_to': '/today'}).json()['auth_url']
        return parse_qs(urlparse(url).query)

    def test_connect_asks_only_for_the_scopes_it_needs_and_binds_to_user(self):
        params = self.start_connect()
        self.assertEqual(params['scope'], ['user_read plans_write workouts_write workouts_read'])
        self.assertEqual(params['code_challenge_method'], ['S256'])
        verifier = self.client.session['wahoo_oauth']['verifier']
        with patch('training.services.wahoo.requests.post', return_value=reply(200, {
                'access_token': 'a', 'refresh_token': 'r', 'expires_in': 7200})) as post, \
             patch('training.services.wahoo.requests.get', return_value=reply(200, {'id': 77})):
            response = self.client.get('/api/wahoo/callback/', {'state': params['state'][0], 'code': 'c'})
        self.assertEqual(response.url, 'https://example.test/today?wahoo=connected')
        self.assertEqual(post.call_args.kwargs['data']['code_verifier'], verifier)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.wahoo_user_id, self.athlete.wahoo_access_token), ('77', 'a'))

    def test_callback_rejects_bad_state_and_another_user(self):
        self.start_connect()
        self.assertEqual(self.client.get('/api/wahoo/callback/', {'state': 'wrong', 'code': 'c'}).status_code, 400)
        params = self.start_connect()
        other = Client(); other.force_login(self.other_user)
        self.assertEqual(other.get('/api/wahoo/callback/', {'state': params['state'][0], 'code': 'c'}).status_code, 400)

    def test_wahoo_user_linked_elsewhere_is_refused(self):
        Athlete.objects.filter(pk=self.other.pk).update(wahoo_user_id='77')
        params = self.start_connect()
        with patch('training.services.wahoo.requests.post', return_value=reply(200, {'access_token': 'a'})), \
             patch('training.services.wahoo.requests.get', return_value=reply(200, {'id': 77})):
            response = self.client.get('/api/wahoo/callback/', {'state': params['state'][0], 'code': 'c'})
        self.assertIn('wahoo=linked_elsewhere', response.url)

    # ------------------------------------------------------------ plan.json

    def test_plan_follows_the_plan_json_format(self):
        plan = wahoo.build_plan(normalize_workout(self.workout)['workout'], self.athlete)
        self.assertEqual(plan['header']['version'], '1.0.0')
        self.assertEqual((plan['header']['workout_type_family'], plan['header']['ftp']), (0, 250))
        warmup, repeat, cooldown = plan['intervals']
        self.assertEqual((warmup['exit_trigger_type'], warmup['exit_trigger_value'], warmup['intensity_type']),
                         ('time', 600, 'wu'))
        self.assertEqual(warmup['targets'], [{'type': 'ftp', 'low': 0.5, 'high': 0.65}])
        # "repeat" counts iterations AFTER the first: 4x -> 3.
        self.assertEqual((repeat['exit_trigger_type'], repeat['exit_trigger_value']), ('repeat', 3))
        work, rec = repeat['intervals']
        self.assertEqual([t['type'] for t in work['targets']], ['ftp', 'rpm'])   # power first, the ELEMNT uses it
        self.assertEqual(rec['targets'], [{'type': 'watts', 'low': 120, 'high': 140}])
        self.assertEqual((cooldown['exit_trigger_type'], cooldown['exit_trigger_value']), ('distance', 2000))
        self.assertEqual(cooldown['targets'], [{'type': 'hr', 'low': 0, 'high': 130}])

    def test_what_wahoo_cant_express_is_reported(self):
        canonical = normalize_workout(Workout(athlete=self.athlete, scheduled_date=date(2026, 12, 14), name='x',
                                              workout_type='x', structure=validate_structure(CLASSIC)))['workout']
        codes = [i['code'] for i in wahoo.check(canonical, self.athlete)]
        self.assertIn('unsupported_duration', codes)   # CLASSIC ends with an open cooldown
        self.athlete.performance_data_confirmed = False
        self.assertIn('ftp_required', [i['code'] for i in wahoo.check(canonical, self.athlete)])

    # ----------------------------------------------------------------- send

    def test_send_uploads_the_plan_and_schedules_it_then_resend_replaces(self):
        self.connect_athlete()
        with self.fake_wahoo():
            response = self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(response.status_code, 200, response.content)
        plan_call, schedule_call = self.calls
        encoded = plan_call[2]['plan[file]'].split('base64,', 1)[1]
        self.assertEqual(json.loads(base64.b64decode(encoded))['header']['name'], 'VO2')
        self.assertEqual(schedule_call[2]['workout[plan_id]'], '31')
        self.assertEqual(schedule_call[2]['workout[starts]'], '2026-12-14T12:00:00+00:00')
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.wahoo_plan_id, self.workout.wahoo_workout_id), ('31', '41'))
        self.calls.clear()
        with self.fake_wahoo():
            self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual([c[:2] for c in self.calls[:2]], [('DELETE', '/v1/workouts/41'), ('DELETE', '/v1/plans/31')])

    def test_send_requires_owner_and_connection(self):
        other = Client(); other.force_login(self.other_user)
        self.assertEqual(other.post(f'/api/workouts/{self.workout.id}/wahoo/').status_code, 404)
        self.assertEqual(self.client.post(f'/api/workouts/{self.workout.id}/wahoo/').status_code, 409)

    def test_deleting_a_sent_workout_removes_it_from_wahoo(self):
        self.connect_athlete()
        Workout.objects.filter(pk=self.workout.pk).update(wahoo_plan_id='31', wahoo_workout_id='41')
        with self.fake_wahoo():
            response = self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual(response.json()['wahoo_sync'], 'removed')
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/v1/workouts/41'), ('DELETE', '/v1/plans/31')])

    def failing_wahoo(self, status=503):
        def fake(method, url, **kwargs):
            self.calls.append((method, url.replace(wahoo.API_BASE, ''), kwargs.get('data')))
            return reply(status)
        return patch('training.services.wahoo.requests.request', side_effect=fake)

    def test_a_removal_wahoo_refuses_stays_queued_and_is_retried_on_the_status_check(self):
        self.connect_athlete()
        Workout.objects.filter(pk=self.workout.pk).update(wahoo_plan_id='31', wahoo_workout_id='41')
        with self.failing_wahoo():
            response = self.client.delete(f'/api/workouts/{self.workout.id}/')
        self.assertEqual(response.json()['wahoo_sync'], 'failed')
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())
        self.assertEqual(list(PendingWahooDeletion.objects.values_list('wahoo_plan_id', 'wahoo_workout_id')), [('31', '41')])

        with self.failing_wahoo():
            self.assertEqual(self.client.get('/api/wahoo/status/').json()['pending_removals'], 1)
        self.calls.clear()
        with self.fake_wahoo():
            status = self.client.get('/api/wahoo/status/').json()
        self.assertEqual((status['connected'], status['pending_removals']), (True, 0))
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/v1/workouts/41'), ('DELETE', '/v1/plans/31')])
        self.assertFalse(PendingWahooDeletion.objects.exists())

    def test_a_retry_resumes_at_the_plan_when_the_workout_was_already_removed(self):
        self.connect_athlete()
        pending = PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1',
                                                      wahoo_plan_id='31', wahoo_workout_id='41')

        def plan_fails(method, url, **kwargs):
            self.calls.append((method, url.replace(wahoo.API_BASE, '')))
            return reply(204 if '/workouts/' in url else 503)
        with patch('training.services.wahoo.requests.request', side_effect=plan_fails):
            self.assertEqual(wahoo.flush_removals(self.athlete), 'failed')
        pending.refresh_from_db()
        self.assertEqual((pending.wahoo_workout_id, pending.wahoo_plan_id), ('', '31'))
        self.assertIsNotNone(pending.last_attempt_at)
        self.calls.clear()
        with self.fake_wahoo():
            self.assertEqual(wahoo.flush_removals(self.athlete), 'removed')
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/v1/plans/31')])

    def test_a_background_retry_never_disconnects_or_touches_imported_rides(self):
        from training.models import Activity
        self.connect_athlete()
        Activity.objects.create(athlete=self.athlete, source='wahoo', started_at=timezone.now(), duration_seconds=600)
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='41')
        with self.failing_wahoo(status=401):
            status = self.client.get('/api/wahoo/status/').json()
        self.assertEqual((status['connected'], status['pending_removals']), (True, 1))
        self.assertTrue(Activity.objects.filter(athlete=self.athlete, source='wahoo').exists())
        # A refused token refresh during a retry doesn't disconnect either.
        Athlete.objects.filter(pk=self.athlete.pk).update(wahoo_token_expires_at=timezone.now())
        with patch('training.services.wahoo.requests.post', return_value=reply(401)), self.failing_wahoo(status=401):
            self.assertEqual(wahoo.flush_removals(self.athlete), 'failed')
        self.athlete.refresh_from_db()
        self.assertTrue(wahoo.is_connected(self.athlete))

    def test_a_rejected_grant_on_the_riders_own_delete_disconnects_and_keeps_the_removal(self):
        self.connect_athlete()
        Workout.objects.filter(pk=self.workout.pk).update(wahoo_workout_id='41')
        with self.failing_wahoo(status=401):
            self.assertEqual(self.client.delete(f'/api/workouts/{self.workout.id}/').json()['wahoo_sync'], 'disconnected')
        self.athlete.refresh_from_db()
        self.assertFalse(wahoo.is_connected(self.athlete))
        self.assertTrue(PendingWahooDeletion.objects.filter(wahoo_user_id='w-1').exists())

    def test_no_call_starts_after_the_budget(self):
        self.connect_athlete()
        for n in range(3):
            PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id=str(n),
                                                wahoo_plan_id=f'p{n}')
        clock = [timezone.now()]

        def slow(method, url, **kwargs):
            self.calls.append((method, url.replace(wahoo.API_BASE, ''), kwargs.get('timeout')))
            clock[0] += timedelta(seconds=3)
            return reply(204)
        with patch('training.services.wahoo.requests.request', side_effect=slow), \
             patch('training.services.wahoo.timezone.now', side_effect=lambda: clock[0]):
            self.assertEqual(wahoo.flush_removals(self.athlete), 'failed')
        self.assertEqual(len(self.calls), 2)
        self.assertEqual([call[2] for call in self.calls], [wahoo.REMOVAL_TIMEOUT, 2])   # the second gets what's left
        # The first entry's two deletes take 6 s, past the 5 s budget, so the other two wait for the next try.
        self.assertEqual(PendingWahooDeletion.objects.count(), 2)

    def test_only_the_connected_account_removals_are_tried(self):
        self.connect_athlete()
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-old', wahoo_workout_id='9')
        with self.fake_wahoo():
            self.assertEqual(wahoo.flush_removals(self.athlete), 'unchanged')
        self.assertEqual(self.calls, [])

    def test_a_removal_for_another_account_is_never_reported_as_removed(self):
        self.connect_athlete()
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='1')
        old = PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-old', wahoo_workout_id='9')
        with self.fake_wahoo():
            self.assertEqual(wahoo.flush_removals(self.athlete, only=old), 'failed')
        self.assertTrue(PendingWahooDeletion.objects.filter(pk=old.pk).exists())
        self.assertEqual(self.calls, [])

    def test_a_spent_budget_makes_no_call_and_a_refresh_gets_only_whats_left(self):
        self.connect_athlete(expires_in=timedelta(seconds=0))
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='41')
        with patch('training.services.wahoo.requests.post') as post, self.fake_wahoo():
            self.assertEqual(wahoo.flush_removals(self.athlete, deadline=timezone.now()), 'failed')
        post.assert_not_called()
        self.assertEqual(self.calls, [])
        with patch('training.services.wahoo.requests.post',
                   return_value=reply(200, {'access_token': 'new', 'refresh_token': 'r2', 'expires_in': 3600})) as post, \
             self.fake_wahoo():
            wahoo.flush_removals(self.athlete, deadline=timezone.now() + timedelta(seconds=3))
        self.assertLessEqual(post.call_args.kwargs['timeout'], 3)

    def test_a_retry_never_waits_for_a_held_athlete_lock(self):
        from django.db import OperationalError
        self.connect_athlete()
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='41')
        with patch('training.services.wahoo._flush_locked', side_effect=OperationalError('lock not available')):
            self.assertEqual(wahoo.flush_removals(self.athlete), 'failed')
        self.assertTrue(PendingWahooDeletion.objects.exists())

    def test_an_account_switch_before_the_drain_reports_the_copy_as_not_removed(self):
        self.connect_athlete()
        old = PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='9')
        Athlete.objects.filter(pk=self.athlete.pk).update(wahoo_user_id='w-2')   # empty queue for the new account
        with self.fake_wahoo():
            self.assertEqual(wahoo.flush_removals(self.athlete, only=old), 'failed')

    def test_an_unreadable_token_response_is_a_failed_retry(self):
        self.connect_athlete(expires_in=timedelta(seconds=0))
        PendingWahooDeletion.objects.create(athlete=self.athlete, wahoo_user_id='w-1', wahoo_workout_id='41')
        for body in ({'access_token': 'new', 'refresh_token': 'r', 'expires_in': 'soon'}, None, ['token'],
                     {'access_token': 'new', 'refresh_token': 'r', 'expires_in': 10 ** 20}):
            with patch('training.services.wahoo.requests.post', return_value=reply(200, body)):
                self.assertEqual(self.client.get('/api/wahoo/status/').status_code, 200, body)
        self.assertTrue(PendingWahooDeletion.objects.exists())

    def test_nothing_is_queued_once_wahoo_is_disconnected(self):
        self.assertIsNone(wahoo.queue_removal(self.athlete, '31', '41'))
        self.connect_athlete()
        self.assertIsNone(wahoo.queue_removal(self.athlete, '', ''))

    def week_session(self):
        from training.models import TrainingWeek
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 12, 14), objective='base',
                                           generator_version='test')
        Workout.objects.filter(pk=self.workout.pk).update(training_week=week, plan={'session_type': 'endurance'},
                                                          wahoo_plan_id='31', wahoo_workout_id='41')
        self.workout.refresh_from_db()
        return week

    def test_deleting_a_this_week_session_removes_its_wahoo_copy(self):
        from training.services.coaching import persist
        self.connect_athlete()
        self.week_session()
        with self.fake_wahoo():
            persist.adjust(self.workout, 'delete')
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())
        self.assertEqual([c[:2] for c in self.calls], [('DELETE', '/v1/workouts/41'), ('DELETE', '/v1/plans/31')])

    def test_a_rejected_grant_on_a_this_week_delete_keeps_wahoo_and_its_rides(self):
        from training.models import Activity
        from training.services.coaching import persist
        self.connect_athlete()
        self.week_session()
        Activity.objects.create(athlete=self.athlete, source='wahoo', started_at=timezone.now(), duration_seconds=600)
        with self.failing_wahoo(status=401):
            persist.adjust(self.workout, 'delete')
        self.athlete.refresh_from_db()
        self.assertTrue(wahoo.is_connected(self.athlete))
        self.assertTrue(Activity.objects.filter(source='wahoo').exists())
        self.assertTrue(PendingWahooDeletion.objects.exists())

    def test_regenerating_a_week_queues_the_replaced_sessions_wahoo_copies(self):
        from types import SimpleNamespace
        from training.services.coaching import persist
        self.connect_athlete()
        week = self.week_session()
        plan = SimpleNamespace(week_start=week.week_start, objective='base', sessions=[], coach_notes={})
        with patch('training.services.coaching.persist.analysis_json', return_value={}), \
             patch('training.services.coaching.persist.to_json', return_value={}), self.failing_wahoo():
            persist.save_plan(self.athlete, plan, {})
        self.assertFalse(Workout.objects.filter(pk=self.workout.pk).exists())
        self.assertEqual(list(PendingWahooDeletion.objects.values_list('wahoo_plan_id', 'wahoo_workout_id')), [('31', '41')])

    def test_wahoo_ids_cannot_be_set_through_the_api(self):
        self.client.patch(f'/api/workouts/{self.workout.id}/', {'wahoo_plan_id': '9'}, content_type='application/json')
        self.workout.refresh_from_db()
        self.assertEqual(self.workout.wahoo_plan_id, '')

    # ------------------------------------------------------- tokens, status

    def test_expired_token_is_refreshed_and_rotated(self):
        self.connect_athlete(expires_in=timedelta(minutes=1))
        with patch('training.services.wahoo.requests.post', return_value=reply(200, {
                'access_token': 'new', 'refresh_token': 'new-refresh', 'expires_in': 7200})):
            self.assertEqual(wahoo.valid_token(self.athlete), 'new')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.wahoo_refresh_token, 'new-refresh')

    def test_refused_refresh_disconnects(self):
        self.connect_athlete(expires_in=timedelta(minutes=-1))
        with patch('training.services.wahoo.requests.post', return_value=reply(400, {})):
            response = self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(response.json()['code'], 'wahoo_not_connected')
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.wahoo_user_id)

    def test_disconnect_revokes_and_clears_links(self):
        self.connect_athlete()
        Workout.objects.filter(pk=self.workout.pk).update(wahoo_plan_id='31', wahoo_workout_id='41')
        with self.fake_wahoo():
            self.assertEqual(self.client.post('/api/wahoo/disconnect/').status_code, 200)
        self.assertEqual(self.calls[0][:2], ('DELETE', '/v1/permissions'))
        self.athlete.refresh_from_db(); self.workout.refresh_from_db()
        self.assertIsNone(self.athlete.wahoo_access_token)
        self.assertEqual(self.workout.wahoo_plan_id, '')

    def test_disconnect_keeps_the_connection_when_wahoo_cant_be_reached(self):
        self.connect_athlete()
        with patch('training.services.wahoo.requests.request', side_effect=wahoo.requests.ConnectionError('down')):
            self.assertEqual(self.client.post('/api/wahoo/disconnect/').status_code, 502)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.wahoo_access_token, 'access')

    def test_disconnect_refreshes_an_expired_token_before_revoking(self):
        self.connect_athlete(expires_in=timedelta(minutes=-1))
        with patch('training.services.wahoo.requests.post', return_value=reply(200, {
                'access_token': 'fresh', 'refresh_token': 'r2', 'expires_in': 7200})), self.fake_wahoo() as request:
            self.client.post('/api/wahoo/disconnect/')
        self.assertEqual(request.call_args.kwargs['headers']['Authorization'], 'Bearer fresh')

    def test_rejected_access_during_a_send_disconnects(self):
        self.connect_athlete()
        with patch('training.services.wahoo.requests.request', return_value=reply(401, {})):
            response = self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(response.json()['code'], 'wahoo_not_connected')
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.wahoo_access_token)

    def test_failed_schedule_keeps_the_uploaded_plan_tracked(self):
        self.connect_athlete()

        def fake(method, url, **kwargs):
            if url == wahoo.WORKOUTS_URL:
                return reply(500, {})
            return reply(200, {'id': 31})

        with patch('training.services.wahoo.requests.request', side_effect=fake):
            self.assertEqual(self.client.post(f'/api/workouts/{self.workout.id}/wahoo/').status_code, 502)
        self.workout.refresh_from_db()
        self.assertEqual((self.workout.wahoo_plan_id, self.workout.wahoo_workout_id), ('31', ''))

    def test_panel_shows_the_date_sent_and_flags_a_later_move(self):
        self.connect_athlete()
        with self.fake_wahoo():
            self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        Workout.objects.filter(pk=self.workout.pk).update(scheduled_date=date(2026, 12, 16))
        info = self.client.get(f'/api/workouts/{self.workout.id}/device/').json()
        platform = next(p for p in info['platforms'] if p['key'] == 'wahoo')
        self.assertEqual((platform['scheduled_date'], platform['out_of_date']), ('2026-12-14', True))

    def wahoo_status(self):
        info = self.client.get(f'/api/workouts/{self.workout.id}/device/').json()
        panel = next(p for p in info['platforms'] if p['key'] == 'wahoo')['out_of_date']
        listed = self.client.get(f'/api/workouts/{self.workout.id}/').json()['device_status']['wahoo']
        return panel, listed

    def test_an_edit_after_sending_shows_the_wahoo_copy_out_of_date_until_resent(self):
        self.connect_athlete()
        self.assertEqual(self.wahoo_status(), (False, None))                          # never sent
        with self.fake_wahoo():
            self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(self.wahoo_status(), (False, 'sent'))
        self.client.patch(f'/api/workouts/{self.workout.id}/', {'duration_minutes': 45}, content_type='application/json')
        self.assertEqual(self.wahoo_status(), (True, 'out_of_date'))                  # steps the device has are stale
        with self.fake_wahoo():
            self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(self.wahoo_status(), (False, 'sent'))
        self.client.patch(f'/api/workouts/{self.workout.id}/', {'status': 'completed'}, content_type='application/json')
        self.assertEqual(self.wahoo_status(), (False, 'sent'))                        # completing it changes nothing on the device

    def test_copies_sent_before_snapshots_only_flag_a_move(self):
        Workout.objects.filter(pk=self.workout.pk).update(wahoo_plan_id='31', wahoo_workout_id='41',
                                                          wahoo_scheduled_date=date(2026, 12, 14), name='Renamed')
        self.assertEqual(self.wahoo_status(), (False, 'sent'))
        Workout.objects.filter(pk=self.workout.pk).update(scheduled_date=date(2026, 12, 15))
        self.assertEqual(self.wahoo_status(), (True, 'out_of_date'))

    def test_device_info_offers_wahoo_only_when_configured(self):
        keys = [p['key'] for p in self.client.get(f'/api/workouts/{self.workout.id}/device/').json()['platforms']]
        self.assertIn('wahoo', keys)
        with override_settings(WAHOO_CLIENT_ID=''):
            info = self.client.get(f'/api/workouts/{self.workout.id}/device/').json()
        self.assertNotIn('wahoo', [p['key'] for p in info['platforms']])

    def test_data_export_contains_no_oauth_tokens(self):
        self.connect_athlete()
        Athlete.objects.filter(pk=self.athlete.pk).update(garmin_access_token='g-secret', garmin_refresh_token='g-r')
        body = self.client.get('/api/account/export/').content.decode()
        for secret in ('access', 'refresh', 'g-secret', 'g-r'):
            self.assertNotIn(f'"{secret}"', body)
        self.assertIn('"wahoo_connected": true', body)

    def test_malformed_state_is_a_400_not_a_500(self):
        self.start_connect()
        self.assertEqual(self.client.get('/api/wahoo/callback/', {'state': 'é' * 10, 'code': 'c'}).status_code, 400)

    def test_send_stops_if_wahoo_was_reconnected_to_another_account_meanwhile(self):
        self.connect_athlete()
        real_valid_token = wahoo.valid_token

        def token_then_switch(athlete):
            token = real_valid_token(athlete)
            Athlete.objects.filter(pk=self.athlete.pk).update(wahoo_user_id='w-2', wahoo_access_token='other')
            return token

        with patch.object(wahoo, 'valid_token', token_then_switch), self.fake_wahoo():
            response = self.client.post(f'/api/workouts/{self.workout.id}/wahoo/')
        self.assertEqual(response.status_code, 502)
        self.assertEqual(self.calls, [])

    def test_send_uses_the_workout_as_saved_under_the_lock(self):
        self.connect_athlete()
        stale = Workout.objects.select_related('athlete').get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).update(name='Edited meanwhile')
        with self.fake_wahoo():
            wahoo.send_workout(stale)
        encoded = self.calls[0][2]['plan[file]'].split('base64,', 1)[1]
        self.assertEqual(json.loads(base64.b64decode(encoded))['header']['name'], 'Edited meanwhile')

    def test_sending_a_workout_deleted_meanwhile_is_a_404(self):
        self.connect_athlete()
        from training.views import wahoo as wahoo_views
        stale = Workout.objects.select_related('athlete').get(pk=self.workout.pk)
        Workout.objects.filter(pk=self.workout.pk).delete()
        with patch.object(wahoo_views, 'own_workout', return_value=stale), self.fake_wahoo():
            self.assertEqual(self.client.post(f'/api/workouts/{self.workout.id}/wahoo/').status_code, 404)

    def test_simultaneous_link_of_the_same_wahoo_user_is_linked_elsewhere_not_a_500(self):
        from django.db import IntegrityError
        params = self.start_connect()
        with patch('training.services.wahoo.requests.post', return_value=reply(200, {'access_token': 'a'})), \
             patch('training.services.wahoo.requests.get', return_value=reply(200, {'id': 77})), \
             patch.object(wahoo, '_link', side_effect=IntegrityError('unique')):
            response = self.client.get('/api/wahoo/callback/', {'state': params['state'][0], 'code': 'c'})
        self.assertIn('wahoo=linked_elsewhere', response.url)
