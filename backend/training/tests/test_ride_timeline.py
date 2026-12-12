from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.tests.test_interval_analysis import START, recording, step


class RideTimelineTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('timeline-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Timeline Rider', health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=75)
        self.url = f'/api/activities/{self.ride.pk}/timeline/'

    def test_fit_timeline_supports_an_unmatched_ride_and_preserves_missing_samples(self):
        data = recording((0, {'power': 0, 'cadence': 95}), (5, {'power': 220, 'heart_rate': 141}),
                         (10, {'altitude': -5, 'speed': 5}))
        result = self.client.post(self.url, {'file': SimpleUploadedFile('ride.fit', data)})
        self.assertEqual(result.status_code, 200, result.content)
        timeline = result.json()
        self.assertEqual(timeline['elapsed_seconds'], 100)
        self.assertEqual(timeline['bucket_seconds'], 1)
        self.assertEqual(timeline['series']['power'][0], {'average': 0, 'low': 0, 'high': 0})
        self.assertIsNone(timeline['series']['power'][1])
        self.assertEqual(timeline['series']['heart_rate'][5]['average'], 141)
        self.assertEqual(timeline['series']['elevation'][10]['average'], -5)
        self.assertEqual(timeline['intervals'], [])

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_timeline_uses_bounded_series_and_original_samples_for_intervals(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 11
        self.ride.save(update_fields=['source', 'strava_id'])
        Workout.objects.create(
            athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(), name='Sprint work',
            workout_type='Sprint', structure={'version': 1, 'steps': [step('work', 30, type='none')]},
        )
        streams.return_value = {
            'time': {'data': [0, 1, 7000]},
            'watts': {'data': [0, 600, 80]},
            'cadence': {'data': [91, 95, 30]},
            'velocity_smooth': {'data': [6, 7, 2]},
            'altitude': {'data': [10, 11, 14]},
            'heartrate': {'data': [130]},  # Misaligned stream is ignored.
        }
        result = self.client.post(self.url, {'source': 'strava'})
        self.assertEqual(result.status_code, 200, result.content)
        timeline = result.json()
        self.assertLessEqual(len(timeline['series']['power']), 600)
        self.assertEqual(timeline['series']['power'][0], {'average': 300, 'low': 0, 'high': 600})
        self.assertEqual(timeline['series']['speed'][0]['average'], 6.5)
        self.assertNotIn('heart_rate', timeline['series'])
        self.assertEqual(timeline['workout_name'], 'Sprint work')
        self.assertEqual(timeline['intervals'][0]['actual']['power'], {'average': 300, 'samples': 2})
        streams.assert_called_once()

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_requires_ownership_and_consent(self, streams):
        user = get_user_model().objects.create_user('other-rider')
        self.client.force_login(user)
        self.assertEqual(self.client.post(self.url).status_code, 404)
        self.client.force_login(self.athlete.user)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.post(self.url, {'source': 'strava'}).status_code, 403)
        streams.assert_not_called()

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_strava_route_is_available_without_sensors_and_does_not_bridge_missing_gps(self, streams):
        self.ride.source = 'strava'
        self.ride.strava_id = 22
        self.ride.save(update_fields=['source', 'strava_id'])
        streams.return_value = {
            'time': {'data': [0, 1, 2, 3, 4, 5]},
            'latlng': {'data': [[37.1, -122.4], [37.2, -122.5], None, [91, 0],
                                [37.3, -122.6], [37.4, -122.7]]},
        }
        response = self.client.post(self.url, {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['series'], {})
        self.assertEqual(response.json()['route'], [
            [[37.1, -122.4], [37.2, -122.5]], [[37.3, -122.6], [37.4, -122.7]],
        ])
        self.assertIn('latlng', streams.call_args.kwargs['keys'])

    def test_fit_gps_records_are_converted_from_semicircles(self):
        def gps(latitude, longitude):
            return {'position_lat': round(latitude * 2 ** 31 / 180),
                    'position_long': round(longitude * 2 ** 31 / 180)}

        data = recording((0, gps(37.1, -122.4)), (1, gps(37.2, -122.5)))
        response = self.client.post(self.url, {'file': SimpleUploadedFile('route.fit', data)})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['route'], [[[37.1, -122.4], [37.2, -122.5]]])
