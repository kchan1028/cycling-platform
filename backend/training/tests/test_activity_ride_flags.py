from django.test import TestCase
from django.utils import timezone

from training.models import Athlete
from training.services.strava import _save_synced_activities


class ActivityRideFlagsTests(TestCase):
    def test_strava_sync_preserves_and_updates_indoor_and_race_flags(self):
        athlete = Athlete.objects.create(name='Rider', health_data_consent_at=timezone.now(),
                                         strava_access_token='test', strava_athlete_id=20)
        ride = {'id': 7, 'start_date': '2026-10-01T20:00:00Z', 'moving_time': 3600}

        _save_synced_activities(athlete, [{**ride, 'trainer': True, 'workout_type': 11}])
        activity = athlete.activities.get()
        self.assertTrue(activity.is_indoor)
        self.assertTrue(activity.is_race)

        _save_synced_activities(athlete, [ride])
        activity.refresh_from_db()
        self.assertTrue(activity.is_indoor)
        self.assertTrue(activity.is_race)

        _save_synced_activities(athlete, [{**ride, 'trainer': False, 'workout_type': 10}])
        activity.refresh_from_db()
        self.assertFalse(activity.is_indoor)
        self.assertFalse(activity.is_race)

        _save_synced_activities(athlete, [{**ride, 'tags': ['Competition']}])
        activity.refresh_from_db()
        self.assertTrue(activity.is_race)
