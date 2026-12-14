"""Heart-rate zones are kept with the moment they took effect, so each ride uses the zones of its day."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, HeartRateZoneSetting
from training.services.ride_zones import heart_rate_zones, past_heart_rate_shares

NOW = timezone.now()
OLD = [[100, 129], [130, 149], [150, -1]]
NEW = [[110, 139], [140, 159], [160, -1]]


def bounds(zones):
    return [[100, 130], [130, 150], [150, None]] if zones is OLD else [[110, 140], [140, 160], [160, None]]


class HeartRateZoneHistoryTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('hr-history')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW)

    def set_zones(self, zones, moment):
        with patch('django.utils.timezone.now', return_value=moment):
            self.athlete.training_zones = {'hr_zones': zones} if zones is not None else None
            self.athlete.save(update_fields=['training_zones'])

    def history(self):
        rows = HeartRateZoneSetting.objects.filter(athlete=self.athlete).values_list('zones', 'effective_at')
        # Undated first: databases disagree on where nulls sort.
        return sorted(rows, key=lambda row: (row[1] is not None, row[1] or NOW))

    def test_the_first_zones_stand_for_every_earlier_ride_and_later_changes_are_dated(self):
        self.assertEqual(self.history(), [(None, None)])               # a new account: no zones yet
        self.set_zones(OLD, NOW - timedelta(days=60))                   # the first Strava import
        self.assertEqual(self.history(), [(OLD, None)])
        self.set_zones(NEW, NOW - timedelta(days=20))
        self.set_zones(NEW, NOW - timedelta(days=10))                   # the same zones again: nothing new
        self.assertEqual(self.history(), [(OLD, None), (NEW, NOW - timedelta(days=20))])
        self.assertEqual(heart_rate_zones(self.athlete, NOW - timedelta(days=300))[0]['min'], 100)
        self.assertEqual(heart_rate_zones(self.athlete, NOW - timedelta(days=5))[0]['min'], 110)

    def test_disconnecting_clears_the_zones_from_then_on(self):
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.set_zones(None, NOW - timedelta(days=3))
        self.assertEqual(heart_rate_zones(self.athlete, NOW - timedelta(days=10))[0]['min'], 100)
        self.assertEqual(heart_rate_zones(self.athlete, NOW), [])

    def test_saving_other_fields_records_nothing(self):
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.athlete.name = 'Renamed'
        self.athlete.save(update_fields=['name'])
        self.athlete.weekly_hours = 9
        self.athlete.save()
        self.assertEqual(len(self.history()), 1)

    def test_an_account_without_history_uses_its_current_zones(self):
        HeartRateZoneSetting.objects.filter(athlete=self.athlete).delete()
        Athlete.objects.filter(pk=self.athlete.pk).update(training_zones={'hr_zones': OLD})
        self.athlete.refresh_from_db()
        self.assertEqual(heart_rate_zones(self.athlete, NOW)[0]['min'], 100)

    def test_rides_count_with_the_zones_of_their_own_day(self):
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.set_zones(NEW, NOW - timedelta(days=20))
        ride = Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600)

        def past(days_ago, zones, seconds):
            Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW - timedelta(days=days_ago),
                                    duration_seconds=3600,
                                    best_efforts={'heart_rate_zones': {'bounds': bounds(zones), 'seconds': seconds}})
        past(40, OLD, [600, 0, 0])      # zoned with the zones of its day (OLD): counts
        past(10, NEW, [0, 600, 0])      # zoned with the zones of its day (NEW): counts
        past(30, NEW, [0, 0, 600])      # zoned with zones that weren't in force that day: left out
        shares = past_heart_rate_shares(ride, {'bounds': bounds(NEW), 'seconds': [0, 0, 60]})
        self.assertEqual(shares['rides'], 2)
        self.assertEqual([zone['pct'] for zone in shares['zones']], [50.0, 50.0, 0])
        self.assertEqual([zone['this_ride_pct'] for zone in shares['zones']], [0, 0, 100.0])

    def test_a_past_ride_with_a_different_number_of_zones_is_left_out(self):
        five = [[90, 109], [110, 129], [130, 149], [150, 169], [170, -1]]
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.set_zones(five, NOW - timedelta(days=20))
        ride = Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW, duration_seconds=3600)
        Activity.objects.create(athlete=self.athlete, sport_type='Ride', started_at=NOW - timedelta(days=40),
                                duration_seconds=3600,
                                best_efforts={'heart_rate_zones': {'bounds': bounds(OLD), 'seconds': [600, 0, 0]}})
        self.assertEqual(past_heart_rate_shares(ride, None)['rides'], 0)

    def test_removing_strava_data_removes_the_zone_history_and_derived_records(self):
        from training.services.strava import purge_strava_data
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.set_zones(NEW, NOW - timedelta(days=20))
        uploaded = Activity.objects.create(athlete=self.athlete, sport_type='Ride', source='fit', started_at=NOW,
                                           duration_seconds=60, best_efforts={'power': {}, 'heart_rate_zones': {
                                               'bounds': bounds(NEW), 'seconds': [1, 0, 0]}})
        purge_strava_data(self.athlete)
        self.assertFalse(HeartRateZoneSetting.objects.filter(athlete=self.athlete).exists())
        self.assertEqual(heart_rate_zones(self.athlete, NOW - timedelta(days=30)), [])
        uploaded.refresh_from_db()
        self.assertEqual(uploaded.best_efforts, {'power': {}})

    def test_a_record_worked_out_before_a_disconnect_is_not_saved_after_it(self):
        from training.services.ride_zones import save_timeline_records
        from training.services.strava import purge_strava_data
        self.set_zones(OLD, NOW - timedelta(days=60))
        uploaded = Activity.objects.create(athlete=self.athlete, sport_type='Ride', source='fit', started_at=NOW,
                                           duration_seconds=60, best_efforts={'power': {}})
        record = {'bounds': bounds(OLD), 'seconds': [60.0, 0, 0]}       # worked out while the zones existed
        purge_strava_data(self.athlete)                                  # then Strava is disconnected
        save_timeline_records(uploaded, {'heart_rate_zones': record}, self.athlete.health_data_consent_at)
        uploaded.refresh_from_db()
        self.assertEqual(uploaded.best_efforts, {'power': {}})

    def test_a_fit_import_drops_a_record_whose_zones_changed_meanwhile(self):
        from training.services.ride_zones import heart_rate_record_current
        self.set_zones(OLD, NOW - timedelta(days=60))
        record = {'bounds': bounds(OLD), 'seconds': [60.0, 0, 0]}
        self.assertTrue(heart_rate_record_current(self.athlete, NOW, record))
        self.set_zones(NEW, NOW - timedelta(days=1))
        self.athlete.refresh_from_db()
        self.assertFalse(heart_rate_record_current(self.athlete, NOW, record))
        self.assertTrue(heart_rate_record_current(self.athlete, NOW - timedelta(days=5), record))

    def test_an_unusable_first_list_still_leaves_room_for_the_first_real_zones(self):
        self.set_zones([], NOW - timedelta(days=90))                     # Strava sent an empty list
        self.set_zones(OLD, NOW - timedelta(days=60))
        self.assertEqual(self.history(), [(OLD, None)])
        self.assertEqual(heart_rate_zones(self.athlete, NOW - timedelta(days=300))[0]['min'], 100)
