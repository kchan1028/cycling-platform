"""A ride's average temperature and altitude, and its seconds at each torque and cadence, saved when it is analysed."""
from datetime import datetime, timedelta, timezone
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase

from training.models import Activity, Athlete
from training.services.best_efforts import merge_efforts, strava_efforts
from training.services.effort_backfill import (
    CONDITIONS_UNAVAILABLE, STREAM_KEYS, refresh_zone_records, rides_lacking_conditions,
)
from training.services.pedalling import pedalling, torque
from training.services.ride_conditions import ride_conditions
from training.services.sensor_corrections import CACHE_KEYS
from training.services.strava import StravaStreamError

NOW = datetime(2026, 5, 3, 19, tzinfo=timezone.utc)


def streams(seconds=61, **extra):
    data = {'time': list(range(seconds)), 'watts': [200] * seconds, 'cadence': [90] * seconds,
            'temp': [28] * seconds, 'altitude': [1500.0] * seconds, **extra}
    return {key: {'data': values} for key, values in data.items() if values is not None}


class ConditionsTests(SimpleTestCase):
    def test_averages_are_weighted_by_time_ridden(self):
        samples = [(0, 10, 100), (1, 20, 200), (4, 20, 200)]     # 1 s at 10 °C, 3 s at 20 °C
        self.assertEqual(ride_conditions(samples), {'temperature_c': 17.5, 'altitude_m': 175.0})
        self.assertEqual(ride_conditions(samples, [(1, 4)]), {'temperature_c': 10.0, 'altitude_m': 100.0})
        self.assertEqual(ride_conditions([(0, 10, 100), (60, 20, 200)]), {'temperature_c': None, 'altitude_m': None})

    def test_zero_and_below_are_readings_and_impossible_values_are_not(self):
        self.assertEqual(ride_conditions([(0, 0, -5), (1, 0, -5)]), {'temperature_c': 0.0, 'altitude_m': -5.0})
        self.assertEqual(ride_conditions([(0, -10, 0), (1, 127, 12000), (2, None, None)]),
                         {'temperature_c': -10.0, 'altitude_m': 0.0})


class PedallingTests(SimpleTestCase):
    def test_seconds_are_kept_by_cadence_and_torque(self):
        self.assertAlmostEqual(torque(200, 90), 21.22, 2)
        self.assertAlmostEqual(torque(300, 60), 47.75, 2)
        samples = [(0, 200, 90), (2, 200, 90), (4, 260, 92), (5, 300, 60), (8, 300, 60)]
        # 4 s at 21.2 N·m (the 20 cell) and 1 s at 27.0 (the 26 cell), both in the 90 rpm row; 3 s at 47.7 (the 46 cell).
        self.assertEqual(pedalling(samples), {'60': [23, 3], '90': [10, 4, 0, 0, 1]})

    def test_coasting_pauses_gaps_and_sensor_errors_do_not_count(self):
        self.assertEqual(pedalling([(0, 0, 90), (1, 200, 0), (2, 200, 250), (3, 900, 5), (4, 200, 90)]), {})
        self.assertIsNone(pedalling([(0, 200, 90), (2, 200, 90), (60, 200, 90)], [(1, 2)]))
        self.assertIsNone(pedalling([(0, 200, None), (1, None, 90), (2, 200, 90)]))


class AnalysisTests(SimpleTestCase):
    def test_a_strava_analysis_saves_both_and_leaves_out_time_not_moving(self):
        moving = [True] * 30 + [False] * 31
        efforts = strava_efforts(streams(moving=moving, temp=[28] * 30 + [40] * 31))
        self.assertEqual(efforts['ride_conditions'], {'temperature_c': 28.0, 'altitude_m': 1500.0})
        self.assertEqual(efforts['pedalling'], {'90': [10, 30]})

    def test_missing_streams_are_recorded_as_missing(self):
        efforts = strava_efforts(streams(temp=None, cadence=None))
        self.assertEqual(efforts['ride_conditions'], {'temperature_c': None, 'altitude_m': 1500.0})
        self.assertIsNone(efforts['pedalling'])
        self.assertNotIn('ride_conditions', strava_efforts(streams(watts=None)))

    def test_a_later_analysis_adds_them_and_an_exclusion_drops_only_pedalling(self):
        merged = merge_efforts({'power': {}}, {'power': {}, 'ride_conditions': {'temperature_c': 1.0}, 'pedalling': {}})
        self.assertEqual((merged['ride_conditions'], merged['pedalling']), ({'temperature_c': 1.0}, {}))
        self.assertEqual([sensor for sensor, keys in CACHE_KEYS.items() if 'pedalling' in keys], ['power', 'cadence'])
        self.assertFalse(any('ride_conditions' in keys for keys in CACHE_KEYS.values()))


@patch('training.management.commands.backfill_best_efforts.time.sleep')
@patch('training.services.effort_backfill.get_activity_streams')
class BackfillTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW, ftp=250,
                                              performance_data_confirmed=True, strava_refresh_token='r',
                                              training_zones={'hr_zones': [[100, 139], [140, -1]]})

    def ride(self, days_ago, efforts=None, **fields):
        # Everything saved before conditions were, so only they can be missing.
        done = {'power': {'5': {'value': 300, 'offset_seconds': 0}}, 'aerobic_decoupling': None, 'repeatability': {},
                'power_at_heart_rate': {}, 'zones_refreshed': True}
        return Activity.objects.create(**{
            'athlete': self.athlete, 'started_at': NOW - timedelta(days=days_ago), 'source': 'strava',
            'strava_id': 9000 + Activity.objects.count(), 'duration_seconds': 3600, 'avg_power': 200, 'sport_type': 'Ride',
            'climbs_checked': True, 'best_efforts': {**done, **(efforts or {})}, **fields})

    def test_each_older_ride_is_fetched_once(self, fetch, sleep):
        ride, gone = self.ride(10), self.ride(20)
        self.ride(366)
        self.ride(30, {'ride_conditions': {'temperature_c': None, 'altitude_m': None}})
        self.ride(31, avg_power_source='estimated')
        pending = self.ride(32, {'sensor_refresh_pending': True})        # its corrected analysis saves them
        self.ride(33, {'zones_refresh_denied': True})
        self.ride(34, source='fit', strava_id=None)
        self.assertEqual([r.pk for r in rides_lacking_conditions(self.athlete, NOW)], [ride.pk, gone.pk])
        self.assertEqual([r.pk for r in rides_lacking_conditions(self.athlete, NOW, NOW - timedelta(days=15))], [gone.pk])
        pending.delete()
        fetch.side_effect = [streams(), StravaStreamError('gone', 422, unavailable=True)]
        out = StringIO()
        with patch('django.utils.timezone.now', return_value=NOW):
            call_command('backfill_best_efforts', email='rider@example.com', stdout=out)
            self.assertIn('1 refreshed, 1 unavailable', out.getvalue())
            self.assertIn('0 rides left to refresh', out.getvalue())
            call_command('backfill_best_efforts', email='rider@example.com', stdout=out)
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(fetch.call_args.kwargs['keys'], STREAM_KEYS)
        self.assertTrue({'temp', 'altitude', 'cadence'} <= set(STREAM_KEYS.split(',')))
        ride.refresh_from_db()
        gone.refresh_from_db()
        self.assertEqual(ride.best_efforts['ride_conditions'], {'temperature_c': 28.0, 'altitude_m': 1500.0})
        self.assertEqual(ride.best_efforts['pedalling'], {'90': [10, 60]})
        self.assertEqual(ride.best_efforts['power']['5']['value'], 300)      # saved efforts untouched
        self.assertTrue(gone.best_efforts[CONDITIONS_UNAVAILABLE])

    def test_corrected_rides_gain_only_what_their_excluded_sensor_does_not_touch(self, fetch, sleep):
        fetch.return_value = streams(heartrate=[145] * 61)
        for sensor, added in (('heart_rate', {'ride_conditions', 'pedalling', 'power_zones'}),
                              ('cadence', {'ride_conditions', 'power_zones', 'heart_rate_zones'}),
                              ('power', {'ride_conditions', 'heart_rate_zones'})):
            ride = self.ride(10, {'corrected_sensors': [sensor]})
            self.assertIn(ride, rides_lacking_conditions(self.athlete, NOW))
            before = set(ride.best_efforts)
            self.assertEqual(refresh_zone_records(ride), 'refreshed')
            ride.refresh_from_db()
            self.assertEqual(set(ride.best_efforts) - before, added, sensor)
            self.assertNotIn(ride, rides_lacking_conditions(self.athlete, NOW))
