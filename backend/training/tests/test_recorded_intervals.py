from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from training.models import Activity, Athlete, RecordedInterval
from training.services.strava import purge_strava_data
from training.tests.test_interval_analysis import START, recording


class RecordedIntervalTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user('interval-owner')
        self.athlete = Athlete.objects.create(user=self.owner, name='Rider', health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=75)
        self.client = APIClient()
        self.client.force_authenticate(self.owner)
        self.url = f'/api/activities/{self.ride.pk}/recorded-intervals/'
        self.data = recording(
            (0, {'power': 100, 'heart_rate': 0, 'cadence': 90}),
            (5, {'power': 200, 'heart_rate': 140, 'cadence': 0}),
            (10, {'power': 300, 'heart_rate': 150}),
            (15, {'power': 400, 'heart_rate': 160, 'cadence': 95}),
            (19, {'power': 500}), timer_stops=(11,), timer_starts=(15,),
        )

    def payload(self, **overrides):
        return {'name': 'Hill repeat', 'start_seconds': 2, 'end_seconds': 19, 'source': 'fit',
                'file': SimpleUploadedFile('ride.fit', self.data), **overrides}

    def test_fit_interval_stores_time_weighted_averages_and_edits_only_requested_fields(self):
        saved = self.client.post(self.url, self.payload(), format='multipart')
        self.assertEqual(saved.status_code, 201, saved.data)
        self.assertEqual(saved.data['metrics'], {
            'power': {'average': 241.7, 'recorded_seconds': 12},
            'heart_rate': {'average': 148.9, 'recorded_seconds': 9},
            'cadence': {'average': 54.2, 'recorded_seconds': 12},
        })
        self.assertEqual(self.client.get(self.url).data, [saved.data])
        detail = f"{self.url}{saved.data['id']}/"

        renamed = self.client.patch(detail, {'name': 'Seated climb'}, format='json')
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.data, {**saved.data, 'name': 'Seated climb'})

        different = SimpleUploadedFile('other.fit', recording((0, {'power': 100}), (5, {'power': 200})))
        failed = self.client.patch(detail, self.payload(start_seconds=5, end_seconds=10, file=different), format='multipart')
        self.assertEqual(failed.status_code, 400)
        self.assertEqual(self.client.get(self.url).data, [renamed.data])
        updated = self.client.patch(detail, self.payload(name='Seated climb', start_seconds=5, end_seconds=10),
                                    format='multipart')
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data['metrics']['power'], {'average': 200, 'recorded_seconds': 5})
        self.assertEqual(updated.data['metrics']['cadence'], {'average': 0, 'recorded_seconds': 5})
        self.assertEqual(self.client.delete(detail).status_code, 204)
        self.assertEqual(self.client.get(self.url).data, [])

    def test_validate_bounds_and_original_ride(self):
        for overrides, status in [
            ({'start_seconds': 20, 'end_seconds': 20}, 400),
            ({'end_seconds': 101}, 422),
            ({'name': '   '}, 400),
            ({'file': SimpleUploadedFile('other.fit', recording((0, {'power': 100}),
                                                                start=START + timedelta(hours=1)))}, 422),
        ]:
            response = self.client.post(self.url, self.payload(**overrides), format='multipart')
            self.assertEqual(response.status_code, status, response.data)
        self.assertFalse(RecordedInterval.objects.exists())

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_interval_on_a_linked_fit_ride_is_removed_when_strava_is_disconnected(self, streams):
        self.ride.strava_id = 19
        self.ride.save(update_fields=['strava_id'])
        streams.return_value = {
            'time': {'data': [0, 3, 6, 10, 16, 20]},
            'watts': {'data': [90, 210, 100, 350, 310, 240]},
            'moving': {'data': [True, False, True, True, True, True]},
        }
        fit_interval = self.client.post(self.url, self.payload(), format='multipart')
        result = self.client.post(self.url, {'name': 'Surge', 'source': 'strava', 'start_seconds': 1, 'end_seconds': 18},
                                  format='json')
        streams.assert_called_once_with(self.athlete, 19, keys='time,watts,heartrate,cadence,moving')
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(result.data['metrics']['power'], {'average': 150, 'recorded_seconds': 8})
        self.assertEqual(result.data['metrics']['cadence'], {'average': None, 'recorded_seconds': 0})

        purge_strava_data(self.athlete)
        self.assertEqual(self.client.get(self.url).data, [fit_interval.data])

    def test_access_is_limited_to_the_owner_with_training_consent(self):
        result = self.client.post(self.url, self.payload(), format='multipart')
        self.assertEqual(result.status_code, 201)
        detail = f"{self.url}{result.data['id']}/"
        self.client.force_authenticate(get_user_model().objects.create_user('not-the-owner'))
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.client.delete(detail).status_code, 404)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.patch(detail, {'start_seconds': 3}, format='json').status_code, 400)
        self.assertEqual(len(self.client.get('/api/account/export/').json()['recorded_intervals']), 1)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(self.url).status_code, 403)

    @patch('training.views.recorded_intervals.summarize_interval')
    def test_consent_withdrawal_during_analysis_prevents_a_write(self, summary):
        def withdraw(*args):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            return {}

        summary.side_effect = withdraw
        response = self.client.post(self.url, self.payload(), format='multipart')
        self.assertEqual(response.status_code, 403)
        self.assertFalse(RecordedInterval.objects.exists())
