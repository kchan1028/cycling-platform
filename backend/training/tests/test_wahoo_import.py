from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone as django_timezone

from training.models import Activity, Athlete, Workout
from training.services.strava import _save_synced_activities
from training.tests.test_wahoo import CONFIGURED, reply

START = datetime(2026, 12, 9, 18, tzinfo=timezone.utc)


def record(workout_id=101, start=START, **overrides):
    return {
        'id': workout_id, 'workout_type_id': 61, 'starts': start.isoformat(), 'name': 'Trainer ride',
        'workout_summary': {
            'duration_active_accum': '3600', 'duration_total_accum': '3700', 'distance_accum': '23000',
            'power_avg': '0', 'power_bike_np_last': '173', 'cadence_avg': '92',
            'heart_rate_avg': '154', 'power_bike_tss_last': '42.5',
            'file': {'url': 'https://example.test/recording.fit'},
        },
        **overrides,
    }


@CONFIGURED
class WahooImportTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('wahoo-rider')
        self.athlete = Athlete.objects.create(
            user=user, name='Rider', wahoo_user_id='w-ride-test', wahoo_access_token='test-access',
            wahoo_token_expires_at=django_timezone.now() + timedelta(hours=1),
            health_data_consent_at=django_timezone.now(),
            strava_athlete_id=555, strava_access_token='test-strava',
        )
        self.client.force_login(user)
        self.url = '/api/wahoo/sync/'

    def test_imports_completed_cycling_summaries_once(self):
        data = {'workouts': [record(), record(102, workout_summary=None), record(103, workout_type_id=1)],
                'total': 3}
        with patch('training.services.wahoo.requests.request', return_value=reply(200, data)) as upstream:
            self.assertEqual(self.client.post(self.url).json(), {'imported': 1, 'duplicates': 0})
            self.assertEqual(self.client.post(self.url).json(), {'imported': 0, 'duplicates': 1})
            self.assertEqual(upstream.call_count, 2)
            self.assertEqual(upstream.call_args.kwargs['params'], {'page': 1, 'per_page': 30})
        ride = self.athlete.activities.get()
        self.assertEqual((ride.name, ride.wahoo_activity_id, ride.source, ride.sport_type),
                         ('Trainer ride', 101, 'wahoo', 'VirtualRide'))
        self.assertEqual((ride.duration_seconds, ride.distance_km, ride.avg_power, ride.normalized_power),
                         (3600, 23, 0, 173))
        self.assertEqual((ride.avg_hr, ride.avg_cadence, ride.training_load), (154, 92, 42.5))

    def test_refreshes_wahoo_source_details_without_replacing_the_ride_or_guessing_power_origin(self):
        initial = record()
        summary = initial['workout_summary']
        summary.update({'fitness_app_id': 1002, 'manual': False, 'edited': True, 'laps': [0, 90]})
        later = record()
        later['workout_summary'].update({'manual': True, 'fitness_app_id': False, 'edited': 'false', 'power_avg': '180'})
        with patch('training.services.wahoo.requests.request', side_effect=[
            reply(200, {'workouts': [initial]}), reply(200, {'workouts': [later]}),
        ]):
            self.assertEqual(self.client.post(self.url).json(), {'imported': 1, 'duplicates': 0})
            ride = self.athlete.activities.get()
            self.assertEqual(self.client.post(self.url).json(), {'imported': 0, 'duplicates': 1})
        ride.refresh_from_db()
        self.assertEqual(ride.avg_power, 0)
        self.assertEqual(ride.avg_power_source, Activity.PowerSource.UNKNOWN)
        self.assertEqual(ride.import_context, {'fitness_app_id': 1002, 'manual': True, 'edited': True})

    def test_pagination_and_existing_strava_and_fit_rides(self):
        self.athlete.activities.create(source='strava', started_at=START, duration_seconds=3500)
        self.athlete.activities.create(source='fit', started_at=START + timedelta(days=1), duration_seconds=3500)
        first = [record(i, workout_summary=None) for i in range(30)]
        second = [record(101, START + timedelta(seconds=60)), record(102, START + timedelta(days=1)), record(103, START + timedelta(days=2))]
        with patch('training.services.wahoo.requests.request', side_effect=[
            reply(200, {'workouts': first, 'total': 33}), reply(200, {'workouts': second, 'total': 33}),
        ]) as upstream:
            self.assertEqual(self.client.post(self.url).json(), {'imported': 1, 'duplicates': 2})
            self.assertEqual([call.kwargs['params']['page'] for call in upstream.call_args_list], [1, 2])
        self.assertEqual(self.athlete.activities.filter(source='wahoo').get().wahoo_activity_id, 103)

    def test_later_strava_sync_reuses_the_ride_and_preserves_its_match(self):
        ride = self.athlete.activities.create(source='wahoo', started_at=START, duration_seconds=3600,
                                             wahoo_activity_id=101, elevation_m=250,
                                             import_context={'fitness_app_id': 1002, 'edited': True})
        workout = Workout.objects.create(athlete=self.athlete, scheduled_date=START.date(),
                                         name='Endurance', workout_type='Endurance', completed_activity=ride)
        result = _save_synced_activities(self.athlete, [
            {'id': 300, 'start_date': START.isoformat(), 'moving_time': 3500, 'sport_type': 'Ride'},
        ])
        self.assertEqual((result['new'], result['updated']), (0, 1))
        with patch('training.services.wahoo.requests.request', return_value=reply(204)):
            self.assertEqual(self.client.post('/api/wahoo/disconnect/').status_code, 200)
        imported = self.athlete.activities.get()
        self.assertEqual((imported.pk, imported.source, imported.strava_id), (ride.pk, 'strava', 300))
        self.assertIsNone(imported.wahoo_activity_id)
        self.assertIsNone(imported.elevation_m)
        self.assertEqual(imported.import_context, {})
        workout.refresh_from_db()
        self.assertEqual(workout.completed_activity_id, ride.pk)

    def test_requires_consent_and_reports_history_permission(self):
        with patch('training.services.wahoo.requests.request', return_value=reply(403)) as upstream:
            forbidden = self.client.post(self.url)
            self.assertEqual(forbidden.status_code, 403)
            self.assertIn('allow workout history', forbidden.json()['detail'])
            self.athlete.refresh_from_db()
            self.assertTrue(self.athlete.wahoo_access_token)
            self.athlete.health_data_consent_at = None
            self.athlete.save(update_fields=['health_data_consent_at'])
            self.assertEqual(self.client.post(self.url).status_code, 403)
            self.assertEqual(upstream.call_count, 1)

    def test_rechecks_consent_after_fetch(self):
        def fetch(*args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            return reply(200, {'workouts': [record()], 'total': 1})
        with patch('training.services.wahoo.requests.request', side_effect=fetch):
            self.assertEqual(self.client.post(self.url).status_code, 403)
        self.assertFalse(Activity.objects.exists())

    def test_disconnect_keeps_other_sources(self):
        self.athlete.activities.create(source='wahoo', started_at=START, duration_seconds=3600, wahoo_activity_id=101)
        self.athlete.activities.create(source='fit', started_at=START, duration_seconds=3600)
        with patch('training.services.wahoo.requests.request', return_value=reply(204)):
            self.assertEqual(self.client.post('/api/wahoo/disconnect/').status_code, 200)
        self.assertEqual(self.athlete.activities.get().source, 'fit')
