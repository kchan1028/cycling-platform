from hashlib import sha256
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.best_efforts import recorded_effort
from training.services.effort_backfill import analyse_ride, unanalysed_rides
from training.services.strava import StravaStreamError
from training.tests.test_interval_analysis import START, recording


class SensorCorrectionsTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('sensor-owner')
        self.client.force_login(self.user)
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.data = recording(
            (0, {'power': 100, 'cadence': 90, 'heart_rate': 130}),
            (3, {'power': 900, 'cadence': 86, 'heart_rate': 200}),
            (6, {'power': 200, 'cadence': 82, 'heart_rate': 135}),
            (10, {'power': 220, 'cadence': 85}),
        )
        self.ride = Activity.objects.create(
            athlete=self.athlete, started_at=START, duration_seconds=100, avg_power=350,
            source_file_sha256=sha256(self.data).hexdigest(), power_bests={'1s': 900},
        )
        self.url = f'/api/activities/{self.ride.pk}/'
        self.corrections = self.url + 'sensor-corrections/'

    def upload(self):
        return SimpleUploadedFile('ride.fit', self.data)

    def load(self):
        response = self.client.post(self.url + 'timeline/', {'file': self.upload()})
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def exclude(self, timeline, **kwargs):
        source = timeline['sensor_correction']
        return self.client.post(self.corrections, {
            'recording_key': source['recording_key'], 'recording_token': source['recording_token'],
            'sensor': 'power', 'start': 3, 'end': 6, **kwargs,
        }, content_type='application/json')

    def test_exclude_and_undo_refresh_series_intervals_and_saved_efforts(self):
        before = self.load()
        self.assertEqual(before['series']['power'][3]['average'], 900)
        intervals = self.url + 'recorded-intervals/'
        added = self.client.post(intervals, {
            'file': self.upload(), 'source': 'fit', 'name': 'Surge', 'start_seconds': 0, 'end_seconds': 10,
        })
        self.assertEqual(added.status_code, 201, added.content)
        excluded = self.exclude(before)
        self.assertEqual(excluded.status_code, 200, excluded.content)
        state = excluded.json()[0]
        self.assertTrue(state['needs_refresh'])
        exclusion = state['exclusions'][0]['id']
        self.assertTrue(self.client.get(intervals).json()[0]['needs_refresh'])
        self.ride.refresh_from_db()
        self.assertIsNone(recorded_effort(self.ride.best_efforts, self.ride.power_bests, 'power', 1))
        after = self.load()
        self.assertIsNone(after['series']['power'][3])
        self.assertEqual(after['series']['heart_rate'][3]['average'], 200)
        self.assertEqual(after['best_efforts']['power']['1']['value'], 200)
        self.assertEqual(after['sensor_correction']['averages']['power'], {'average': 157.1, 'recorded_seconds': 7})
        item = self.client.get(intervals).json()[0]
        self.assertEqual(item['metrics']['power'], {'average': 157.1, 'recorded_seconds': 7})
        self.assertFalse(item['needs_refresh'])
        self.assertFalse(self.client.get(self.corrections).json()[0]['needs_refresh'])
        self.ride.refresh_from_db()
        self.assertEqual((self.ride.avg_power, self.ride.power_bests), (350, {'1s': 900}))
        self.assertEqual(recorded_effort(self.ride.best_efforts, self.ride.power_bests, 'power', 1)['value'], 200)
        self.assertEqual(self.client.delete(self.corrections + exclusion + '/').status_code, 200)
        self.assertTrue(self.client.get(intervals).json()[0]['needs_refresh'])
        self.assertEqual(self.load()['series']['power'][3]['average'], 900)
        self.assertEqual(self.client.get(intervals).json()[0]['metrics'], added.json()['metrics'])

    def test_invalid_ranges_mismatched_recording_and_owner_permissions(self):
        before = self.load()
        for overrides in ({'end': 101}, {'sensor': 'speed'}, {'recording_key': 'strava:99'}, {'recording_token': 'invalid'}):
            self.assertEqual(self.exclude(before, **overrides).status_code, 400)
        self.assertEqual(self.client.get(self.corrections).json(), [])
        self.client.force_login(get_user_model().objects.create_user('other'))
        self.assertEqual(self.client.get(self.corrections).status_code, 404)
        self.assertEqual(self.exclude(before).status_code, 404)
        self.client.force_login(self.user)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.exclude(before).status_code, 403)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_whole_strava_sensor_exclusion_does_not_change_linked_fit_samples(self, streams):
        self.ride.strava_id = 17
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {'time': {'data': [0, 3, 6]}, 'cadence': {'data': [90, 100, 80]}}
        timeline = self.url + 'timeline/'
        before = self.client.post(timeline, {'source': 'strava'}).json()
        self.assertEqual(self.exclude(before, sensor='cadence', start=0, end=None).status_code, 200)
        after = self.client.post(timeline, {'source': 'strava'})
        self.assertEqual(after.status_code, 200, after.content)
        self.assertNotIn('cadence', after.json()['series'])
        self.assertEqual(self.load()['series']['cadence'][3]['average'], 86)


    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_backfill_retries_pending_corrections_without_reviving_the_spike(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 18
        self.ride.power_bests = {'1s': 900}
        self.ride.save()
        streams.return_value = {'time': {'data': [0, 3, 6, 10]}, 'watts': {'data': [100, 900, 200, 220]}}
        before = self.client.post(self.url + 'timeline/', {'source': 'strava'}).json()
        self.assertEqual(self.exclude(before).status_code, 200)
        self.ride.refresh_from_db()
        self.assertTrue(unanalysed_rides(self.athlete).filter(pk=self.ride.pk).exists())
        with patch('training.services.interval_analysis.get_activity_streams',
                   side_effect=StravaStreamError('Unavailable', 422, unavailable=True)):
            self.assertEqual(analyse_ride(self.ride), 'unavailable')
        self.assertTrue(unanalysed_rides(self.athlete).filter(pk=self.ride.pk).exists())
        self.assertEqual(analyse_ride(self.ride), 'analysed')
        self.ride.refresh_from_db()
        self.assertFalse(unanalysed_rides(self.athlete).filter(pk=self.ride.pk).exists())
        self.assertFalse(self.client.get(self.corrections).json()[0]['needs_refresh'])
        self.assertEqual(recorded_effort(self.ride.best_efforts, self.ride.power_bests, 'power', 1)['value'], 200)
        exclusion = self.client.get(self.corrections).json()[0]['exclusions'][0]['id']
        self.assertEqual(self.client.delete(self.corrections + exclusion + '/').status_code, 200)
        self.assertEqual(self.client.post(self.url + 'best-efforts/').status_code, 200)
        self.ride.refresh_from_db()
        self.assertFalse(unanalysed_rides(self.athlete).filter(pk=self.ride.pk).exists())
        self.assertEqual(recorded_effort(self.ride.best_efforts, self.ride.power_bests, 'power', 1)['value'], 900)
