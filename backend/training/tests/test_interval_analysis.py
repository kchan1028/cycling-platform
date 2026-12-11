from datetime import timedelta
from hashlib import sha256

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from garmin_fit_sdk import Encoder, Profile

from training.models import Activity, Athlete, Workout
from training.tests.test_fit_import import START


def recording(*records, start=START):
    encoder = Encoder()
    messages = Profile['mesg_num']
    encoder.on_mesg(messages['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                         'product': 0, 'serial_number': 1, 'time_created': start})
    for second, sensors in records:
        encoder.on_mesg(messages['RECORD'], {'timestamp': start + timedelta(seconds=second), **sensors})
    encoder.on_mesg(messages['SESSION'], {
        'timestamp': start + timedelta(seconds=100), 'start_time': start, 'sport': 'cycling',
        'total_timer_time': 75, 'total_elapsed_time': 100,
    })
    encoder.on_mesg(messages['ACTIVITY'], {'timestamp': start + timedelta(seconds=100), 'num_sessions': 1})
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
