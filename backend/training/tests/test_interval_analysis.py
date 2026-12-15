from datetime import timedelta
from unittest.mock import patch
from hashlib import sha256

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from garmin_fit_sdk import Encoder, Profile

from training.models import Activity, Athlete, Workout
from training.tests.test_fit_import import START


def recording(*records, start=START, timer_stops=(), timer_starts=(), lap_starts=(), elapsed=100):
    encoder = Encoder()
    messages = Profile['mesg_num']
    encoder.on_mesg(messages['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                         'product': 0, 'serial_number': 1, 'time_created': start})
    for second, sensors in records:
        encoder.on_mesg(messages['RECORD'], {'timestamp': start + timedelta(seconds=second), **sensors})
    for second, event_type in sorted([(s, 'stop_all') for s in timer_stops] + [(s, 'start') for s in timer_starts]):
        encoder.on_mesg(messages['EVENT'], {'timestamp': start + timedelta(seconds=second),
                                           'event': 'timer', 'event_type': event_type})
    for second in lap_starts:
        encoder.on_mesg(messages['LAP'], {
            'timestamp': start + timedelta(seconds=second + 10),
            'start_time': start + timedelta(seconds=second),
        })
    encoder.on_mesg(messages['SESSION'], {
        'timestamp': start + timedelta(seconds=elapsed), 'start_time': start, 'sport': 'cycling',
        'total_timer_time': min(75, elapsed), 'total_elapsed_time': elapsed,
    })
    encoder.on_mesg(messages['ACTIVITY'], {'timestamp': start + timedelta(seconds=elapsed), 'num_sessions': 1})
    return encoder.close()


def step(kind, seconds, **target):
    return {'kind': kind, 'duration': {'type': 'time', 'seconds': seconds}, 'target': target}


class IntervalAnalysisTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('interval-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=75)
        self.first = Workout.objects.create(athlete=self.athlete, scheduled_date=START.date(),
                                            name='Intervals', workout_type='Endurance')
        self.first.structure = {'version': 1, 'steps': [
            {'kind': 'repeat', 'count': 2, 'steps': [
                step('work', 30, type='power_watts', low=200, high=250),
                step('recovery', 15, type='none'),
            ]},
            step('cooldown', 30, type='none'),
        ]}
        self.first.save(update_fields=['structure'])

    def match(self, workout_id):
        return self.client.put(f'/api/activities/{self.ride.pk}/workout-match/',
                               {'workout_id': workout_id}, content_type='application/json')

    def analyze(self, file_bytes):
        return self.client.post(f'/api/activities/{self.ride.pk}/interval-analysis/',
                                {'file': SimpleUploadedFile('ride.fit', file_bytes)})

    def test_repeats_and_boundary_samples_use_elapsed_time(self):
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        data = recording(
            (0, {'power': 200, 'heart_rate': 135}),
            (22, {'power': 240, 'heart_rate': 145}),
            (30, {'power': 0, 'cadence': 0}),
            (46, {'power': 250, 'cadence': 90}),
            (100, {'power': 450}),
        )
        response = self.analyze(data)
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertEqual(body['workout_id'], self.first.pk)
        intervals = body['intervals']
        self.assertEqual([window['start_seconds'] for window in intervals], [0, 30, 45, 75, 90])
        self.assertEqual(intervals[0]['actual'], {
            'power': {'average': 220, 'samples': 2},
            'heart_rate': {'average': 140, 'samples': 2},
            'cadence': None,
        })
        self.assertEqual(intervals[1]['actual']['power'], {'average': 0, 'samples': 1})
        self.assertEqual(intervals[2]['actual']['cadence'], {'average': 90, 'samples': 1})
        self.assertIsNone(intervals[-1]['actual']['power'])
        self.assertEqual(Activity.objects.count(), 1)

    def test_wrong_file_and_missing_samples_fail_explicitly(self):
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        self.assertEqual(self.analyze(recording()).status_code, 422)
        wrong = recording((0, {'power': 200}), start=START + timedelta(hours=1))
        self.assertEqual(self.analyze(wrong).status_code, 422)

        data = recording((0, {'power': 200}))
        self.ride.source_file_sha256 = sha256(data).hexdigest()
        self.ride.save(update_fields=['source_file_sha256'])
        self.assertEqual(self.analyze(recording((0, {'power': 201}))).status_code, 422)
        self.assertEqual(self.analyze(data).status_code, 200)

    def test_requires_consent_link_and_timed_steps(self):
        data = recording((0, {'power': 200}))
        self.assertEqual(self.analyze(data).status_code, 400)
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        self.first.structure = {'version': 1, 'steps': [
            {'kind': 'work', 'duration': {'type': 'open'}, 'target': {'type': 'none'}},
        ]}
        self.first.save(update_fields=['structure'])
        self.assertEqual(self.analyze(data).status_code, 422)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.analyze(data).status_code, 403)

    def test_strava_uses_elapsed_samples_and_ignores_unaligned_streams(self):

        self.ride.source = 'strava'
        self.ride.strava_id = 1024
        self.ride.save(update_fields=['source', 'strava_id'])
        self.athlete.strava_access_token = 'example-test-token'
        self.athlete.save(update_fields=['strava_access_token'])
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        with patch('training.services.strava.requests.get') as request:
            upstream = request.return_value
            upstream.status_code = 200
            upstream.json.return_value = {
                'time': {'data': [0, 20, 30, 45, 75]},
                'watts': {'data': [200, 240, 0, 260, None]},
                'heartrate': {'data': [140, 145]},
                'cadence': {'data': [90, 94, 80, None, 86]},
            }
            response = self.client.post(f'/api/activities/{self.ride.pk}/interval-analysis/', {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        request.assert_called_once_with(
            'https://www.strava.com/api/v3/activities/1024/streams',
            params={'keys': 'time,watts,heartrate,cadence,moving', 'key_by_type': 'true'},
            headers={'Authorization': 'Bearer example-test-token'}, timeout=10,
        )
        result = response.json()['intervals']
        self.assertEqual(result[0]['actual']['power'], {'average': 220, 'samples': 2})
        self.assertEqual(result[1]['actual']['power'], {'average': 0, 'samples': 1})
        self.assertEqual(result[3]['actual']['cadence'], {'average': 86, 'samples': 1})
        self.assertIsNone(result[0]['actual']['heart_rate'])
        self.assertIsNone(result[4]['actual']['power'])

    def test_strava_target_time_skips_pauses_missing_values_and_long_gaps(self):
        self.ride.strava_id = 1024
        self.ride.save(update_fields=['strava_id'])
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        with patch('training.services.interval_analysis.get_activity_streams') as streams:
            streams.return_value = {
                'time': {'data': [0, 5, 10, 15, 20, 25, 30, 45, 50, 56, 60]},
                'watts': {'data': [185, 200, 260, 0, None, 250, 220, 210, 220, 300, 220]},
                'moving': {'data': [True, True, True, False, True, True, True, True, True, True, True]},
            }
            response = self.client.post(f'/api/activities/{self.ride.pk}/interval-analysis/', {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        first, recovery, second, *_ = response.json()['intervals']
        self.assertEqual(first['recorded_seconds']['power'], 20)
        self.assertEqual(first['target_time']['power'], {
            'status': 'recorded', 'below_seconds': 5, 'within_seconds': 10, 'above_seconds': 5,
        })
        self.assertEqual(recovery['target_time'], {})
        self.assertEqual(second['recording_end'], 'during_step')
        self.assertEqual(second['target_time']['power'], {
            'status': 'low_coverage', 'below_seconds': 0, 'within_seconds': 5, 'above_seconds': 4,
        })

    def test_fixed_single_value_targets_allow_small_variations(self):
        power = step('work', 3, type='power_watts', low=120, high=120)
        power['cadence'] = {'low': 90, 'high': 90}
        heart_rate = step('work', 3, type='hr_bpm', low=140, high=140)
        self.first.structure = {'version': 1, 'steps': [power, heart_rate]}
        self.first.save(update_fields=['structure'])
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        data = recording(
            (0, {'power': 115, 'cadence': 87}), (1, {'power': 113, 'cadence': 86}),
            (2, {'power': 127, 'cadence': 94}), (3, {'heart_rate': 137}),
            (4, {'heart_rate': 136}), (5, {'heart_rate': 144}), (6, {}),
        )
        response = self.analyze(data)
        self.assertEqual(response.status_code, 200, response.content)
        first, second = response.json()['intervals']
        expected = {'status': 'recorded', 'below_seconds': 1, 'within_seconds': 1, 'above_seconds': 1}
        self.assertEqual(first['target_time'], {'power': expected, 'cadence': expected})
        self.assertEqual(second['target_time'], {'heart_rate': expected})

    def test_fit_ramp_splits_time_against_the_moving_band(self):
        ramp = step('work', 10, type='power_watts', low=100, high=200)
        ramp['ramp'] = True
        self.first.structure = {'version': 1, 'steps': [step('warmup', 90, type='none'), ramp]}
        self.first.save(update_fields=['structure'])
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        response = self.analyze(recording((90, {'power': 150}), (95, {'power': 150}), (100, {'power': 200})))
        self.assertEqual(response.status_code, 200, response.content)
        result = response.json()['intervals'][1]
        self.assertEqual(result['recorded_seconds']['power'], 10)
        self.assertEqual(result['target_time']['power'], {
            'status': 'recorded', 'below_seconds': 4.211, 'within_seconds': 1.504, 'above_seconds': 4.286,
        })

    def test_strava_errors_and_ineligible_rides_are_reported(self):

        self.assertEqual(self.match(self.first.pk).status_code, 200)
        url = f'/api/activities/{self.ride.pk}/interval-analysis/'
        with patch('training.services.strava.requests.get') as request:
            self.assertEqual(self.client.post(url, {'source': 'strava'}).status_code, 400)
            self.ride.source = 'strava'
            self.ride.strava_id = 1024
            self.ride.save(update_fields=['source', 'strava_id'])
            self.assertEqual(self.client.post(url, {'source': 'strava'}).status_code, 422)
            request.assert_not_called()
            self.athlete.strava_access_token = 'example-test-token'
            self.athlete.save(update_fields=['strava_access_token'])
            for upstream_status, status in [(401, 422), (429, 429)]:
                with self.subTest(upstream_status=upstream_status):
                    request.return_value.status_code = upstream_status
                    self.assertEqual(self.client.post(url, {'source': 'strava'}).status_code, status)
