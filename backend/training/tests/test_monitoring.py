"""Error and uptime monitoring: the error-report scrubber, the public health endpoint and the scheduler's heartbeat
ping (README, "Monitoring")."""
import sys
from datetime import timedelta
from unittest.mock import MagicMock, patch

import requests
from django.core.cache import cache
from django.db import DatabaseError
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from core import error_reporting
from training.models import JobRun
from training.services import scheduler

MINUTE = timedelta(minutes=1)


def sample_event():
    """An error event as the SDK would build it for a failed ride upload, full of things that must not leave."""
    return {
        'event_id': 'abc', 'level': 'error', 'platform': 'python', 'transaction': '/api/calendar/<str:token>.ics',
        'environment': 'production', 'server_name': 'web-1',
        'request': {'method': 'POST', 'url': 'https://api.example.com/api/activities/upload/',
                    'query_string': 'access_token=abc123', 'data': {'notes': 'knee pain after the ride'},
                    'cookies': {'sessionid': 'secret-session'}, 'headers': {'Authorization': 'Bearer abcdefgh1234',
                                                                            'Cookie': 'sessionid=secret-session'},
                    'env': {'REMOTE_ADDR': '203.0.113.9'}},
        'user': {'id': 7, 'email': 'rider@example.com', 'ip_address': '203.0.113.9'},
        'breadcrumbs': {'values': [{'category': 'query', 'message': 'SELECT ... health_check_in ...'}]},
        'extra': {'message_body': 'See you at the race'},
        'contexts': {'runtime': {'name': 'CPython'}, 'response': {'data': 'ride stream'}},
        'tags': {'url': 'https://api.example.com/x?code=oauth-code-123'},
        'exception': {'values': [{
            'type': 'HTTPError',
            'value': ('401 for https://www.strava.com/api/v3/athlete?access_token=a1b2c3d4e5 with refresh_token='
                      'r9s8t7u6v5 for rider@example.com, Bearer zyxw98765432, share slug '
                      'Q3x9pK2mL7vN4bR8tY6wZ1aC'),
            'stacktrace': {'frames': [{'function': 'upload_fit', 'lineno': 40,
                                       'context_line': "    note = 'knee pain'",
                                       'vars': {'ride': {'power': [210, 215]}, 'token': 'abc'}}]},
        }]},
        'logentry': {'message': 'Could not refresh the token for %s', 'params': ['rider@example.com'],
                     'formatted': 'Could not refresh the token for rider@example.com'},
    }


class ScrubberTests(TestCase):
    def test_keeps_what_finds_the_cause(self):
        event = error_reporting.scrub_event(sample_event())
        self.assertEqual(event['request'], {'method': 'POST'})
        self.assertEqual(event['transaction'], '/api/calendar/<str:token>.ics')
        self.assertEqual(event['exception']['values'][0]['type'], 'HTTPError')
        self.assertEqual(event['exception']['values'][0]['stacktrace']['frames'][0]['function'], 'upload_fit')
        self.assertEqual(event['contexts'], {'runtime': {'name': 'CPython'}})
        self.assertEqual(event['environment'], 'production')

    def test_drops_bodies_cookies_headers_users_breadcrumbs_and_extra(self):
        event = error_reporting.scrub_event(sample_event())
        for field in ('user', 'breadcrumbs', 'extra', 'logentry'):   # a log line may be an f-string
            self.assertNotIn(field, event)
        self.assertNotIn('vars', event['exception']['values'][0]['stacktrace']['frames'][0])
        text = repr(event)
        for secret in ('knee pain', 'secret-session', 'abcdefgh1234', 'access_token=abc123', 'rider@example.com',
                       '203.0.113.9', 'See you at the race', 'health_check_in', 'ride stream', 'oauth-code-123',
                       'a1b2c3d4e5', 'r9s8t7u6v5', 'zyxw98765432', 'Q3x9pK2mL7vN4bR8tY6wZ1aC', 'power'):
            self.assertNotIn(secret, text)

    def test_exception_messages_are_never_sent(self):
        report = sample_event()
        report['exception']['values'][0]['value'] = ('null value in column "athlete_id" violates not-null constraint\n'
                                                     'DETAIL:  Failing row contains (5, knee pain after the crash).')
        report['exception']['values'].append({'type': 'ValueError', 'value': 'Invalid check-in: felt awful'})
        values = error_reporting.scrub_event(report)['exception']['values']
        self.assertEqual([value['type'] for value in values], ['HTTPError', 'ValueError'])
        self.assertTrue(all('value' not in value for value in values))

    def test_share_and_calendar_secrets_in_paths_are_taken_out_whatever_their_characters(self):
        self.assertEqual(error_reporting.redact('GET /api/shared/abcdefghijkl/ and /api/calendar/qwertyuiopas.ics'),
                         'GET /api/shared/[Filtered]/ and /api/calendar/[Filtered]')

    def test_plain_messages_are_left_alone(self):
        message = 'Strava returned 500 while importing activity 123 (status_code 500)'
        self.assertEqual(error_reporting.redact(message), message)

    def test_without_a_dsn_nothing_starts(self):
        with patch.dict(sys.modules, {'sentry_sdk': None}):   # importing it would fail
            self.assertFalse(error_reporting.start(''))

    def test_with_a_dsn_the_sdk_starts_with_the_scrubber(self):
        sdk = MagicMock()
        with patch.dict(sys.modules, {'sentry_sdk': sdk}):   # the real SDK isn't needed to check the options
            self.assertTrue(error_reporting.start('https://key@errors.example.com/1', environment='production'))
        options = sdk.init.call_args.kwargs
        self.assertIs(options['before_send'], error_reporting.scrub_event)
        self.assertFalse(options['send_default_pii'])
        self.assertFalse(options['include_local_variables'])
        self.assertEqual(options['max_request_body_size'], 'never')
        self.assertEqual(options['max_breadcrumbs'], 0)


class HealthTests(TestCase):
    def setUp(self):
        cache.clear()   # the throttle counts requests in the cache

    def record_run(self, started_at, **fields):
        return JobRun.objects.create(job='analyse_new_rides', started_at=started_at,
                                     slot=scheduler.JOBS['analyse_new_rides'].slot(started_at), **fields)

    def test_ok_when_the_scheduler_ran_recently(self):
        self.record_run(timezone.now() - 3 * MINUTE, outcome=JobRun.SUCCEEDED, finished_at=timezone.now() - 2 * MINUTE)
        response = self.client.get('/api/health/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok', 'scheduler': 'ok'})

    def test_stale_when_the_scheduler_has_stopped(self):
        self.record_run(timezone.now() - 30 * MINUTE, outcome=JobRun.SUCCEEDED,
                        finished_at=timezone.now() - 29 * MINUTE)
        response = self.client.get('/api/health/')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'down', 'scheduler': 'stale'})

    def test_stale_when_the_scheduler_never_ran(self):
        self.assertEqual(self.client.get('/api/health/').status_code, 503)

    def test_a_long_job_marking_itself_alive_counts(self):
        self.record_run(timezone.now() - 18 * MINUTE, heartbeat_at=timezone.now() - MINUTE)
        self.assertEqual(self.client.get('/api/health/').status_code, 200)

    def test_a_missed_slot_dated_back_does_not_count(self):
        slot = timezone.now() - 20 * MINUTE
        self.record_run(slot, outcome=JobRun.MISSED, finished_at=timezone.now())
        self.assertEqual(self.client.get('/api/health/').status_code, 503)

    def test_needs_no_account_and_says_nothing_else(self):
        self.record_run(timezone.now(), outcome=JobRun.SUCCEEDED, finished_at=timezone.now())
        response = self.client.get('/api/health/')
        self.assertEqual(set(response.json()), {'status', 'scheduler'})

    def test_says_the_database_is_down_when_it_cannot_be_read(self):
        broken = MagicMock()
        broken.get.side_effect = DatabaseError('server closed the connection')
        with patch('training.views.health.HealthThrottle.cache', broken), \
                patch('training.views.health.scheduler.is_alive', side_effect=DatabaseError('down')):
            response = self.client.get('/api/health/')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'down', 'database': 'down'})

    def test_is_rate_limited(self):
        statuses = [self.client.get('/api/health/').status_code for _ in range(31)]
        self.assertEqual(statuses[-1], 429)


class HeartbeatPingTests(TestCase):
    def setUp(self):
        scheduler._last_ping = None

    def test_nothing_is_pinged_without_a_url(self):
        with patch('training.services.scheduler.requests.get') as get:
            self.assertFalse(scheduler.ping_heartbeat_url())
        get.assert_not_called()

    @override_settings(HEARTBEAT_URL='https://ping.example.com/abc')
    def test_pings_at_most_once_a_minute_with_a_short_timeout(self):
        with patch('training.services.scheduler.requests.get') as get, \
                patch('training.services.scheduler.time.monotonic', side_effect=[100, 130, 161, 161]):
            self.assertEqual([scheduler.ping_heartbeat_url() for _ in range(3)], [True, False, True])
        self.assertEqual(get.call_count, 2)
        get.assert_called_with('https://ping.example.com/abc', timeout=scheduler.PING_TIMEOUT)

    @override_settings(HEARTBEAT_URL='https://ping.example.com/abc')
    def test_a_failed_ping_never_stops_the_scheduler(self):
        with patch('training.services.scheduler.requests.get', side_effect=requests.ConnectionError), \
                self.assertLogs('training.services.scheduler', 'WARNING'):
            self.assertFalse(scheduler.ping_heartbeat_url())

    @override_settings(HEARTBEAT_URL='https://ping.example.com/abc')
    def test_a_rejected_ping_is_logged_as_failed(self):
        rejected = requests.Response()
        rejected.status_code = 404
        with patch('training.services.scheduler.requests.get', return_value=rejected), \
                self.assertLogs('training.services.scheduler', 'WARNING'):
            self.assertFalse(scheduler.ping_heartbeat_url())

    @override_settings(HEARTBEAT_URL='https://ping.example.com/abc')
    def test_each_scheduler_pass_pings(self):
        with patch('training.services.scheduler.tick', return_value=[]), \
                patch('training.services.scheduler.requests.get') as get:
            call_command('run_scheduler', '--once')
        get.assert_called_once()
