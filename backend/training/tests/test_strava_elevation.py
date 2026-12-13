from datetime import datetime, timezone as utc_timezone

from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.strava import _save_synced_activities


class StravaElevationTests(TestCase):
    def setUp(self):
        self.athlete = Athlete.objects.create(
            name='Test rider', strava_access_token='test-token', strava_athlete_id=200,
            health_data_consent_at=timezone.now(),
        )

    def sync(self, **fields):
        return _save_synced_activities(self.athlete, [{
            'id': 25, 'start_date': '2026-04-28T23:12:23Z', 'sport_type': 'Ride',
            'moving_time': 3600, 'distance': 25000, **fields,
        }])

    def test_saves_climbing_on_import_and_preserves_it_if_an_update_omits_it(self):
        self.assertEqual(self.sync(total_elevation_gain=163)['new'], 1)
        self.assertEqual(Activity.objects.get().elevation_m, 163)
        self.assertEqual(self.sync()['updated'], 1)
        self.assertEqual(Activity.objects.get().elevation_m, 163)
        self.sync(total_elevation_gain=0)
        self.assertEqual(Activity.objects.get().elevation_m, 0)

    def test_fills_missing_climbing_for_an_existing_strava_ride(self):
        self.sync()
        self.assertIsNone(Activity.objects.get().elevation_m)
        self.sync(total_elevation_gain=420)
        self.assertEqual(Activity.objects.get().elevation_m, 420)

    def test_power_source_uses_explicit_strava_device_flags(self):
        self.sync(average_watts=210)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.UNKNOWN)
        self.sync(average_watts=210, device_watts=True)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.MEASURED)
        self.sync(average_watts=210)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.MEASURED)
        self.sync(average_watts=200)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.UNKNOWN)
        self.sync(average_watts=0, device_watts=False)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.ESTIMATED)
        self.sync(device_watts=True)
        self.assertEqual(Activity.objects.get().avg_power_source, Activity.PowerSource.UNKNOWN)

    def test_does_not_retain_wahoo_climbing_when_strava_omits_it(self):
        wahoo = Activity.objects.create(
            athlete=self.athlete, started_at=datetime(2026, 4, 28, 23, 12, 23, tzinfo=utc_timezone.utc),
            source='wahoo', sport_type='Ride', duration_seconds=3600, elevation_m=500,
        )
        self.assertEqual(self.sync()['updated'], 1)
        wahoo.refresh_from_db()
        self.assertEqual(wahoo.source, 'strava')
        self.assertIsNone(wahoo.elevation_m)
