from datetime import datetime, timezone

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete


class CyclingComparisonTests(TestCase):
    path = '/api/performance/trends/compare/'

    def setUp(self):
        rider = get_user_model().objects.create_user(username='rider')
        self.athlete = Athlete.objects.create(user=rider, name='Rider')
        self.client.force_login(rider)

    def ride(self, utc, sport='Ride', athlete=None, seconds=3600, **metrics):
        return Activity.objects.create(
            athlete=athlete or self.athlete, started_at=datetime.fromisoformat(utc).replace(tzinfo=timezone.utc),
            duration_seconds=seconds, distance_km=20, training_load=40, sport_type=sport, **metrics,
        )

    def compare(self, **overrides):
        query = {
            'first_start': '2023-03-31', 'first_end': '2023-03-31',
            'second_start': '2023-04-01', 'second_end': '2023-04-01',
            'timezone': 'America/Los_Angeles',
        }
        return self.client.get(self.path, {**query, **overrides})

    def test_period_uses_local_dates_and_excludes_runs_and_other_athletes(self):
        self.ride('2023-04-01T04:00', elevation_m=154, power_bests={'5min': 285})
        self.ride('2023-04-01T07:00', sport='VirtualRide', avg_power=180)
        self.ride('2023-04-01T08:00', sport='Run')
        self.ride('2023-04-01T08:00', athlete=Athlete.objects.create(name='Other'))

        response = self.compare()
        self.assertEqual(response.status_code, 200)
        first, second = response.json()['first'], response.json()['second']
        self.assertEqual(first['days'], 1)
        self.assertEqual(first['ride_count'], 1)
        self.assertEqual(first['total_distance_km'], 20)
        self.assertEqual(first['total_duration_hours'], 1)
        self.assertEqual(first['total_training_load'], 40)
        self.assertEqual(first['elevation_m'], 154)
        self.assertEqual(first['best_5_min_watts'], 285)
        self.assertIsNone(first['best_20_min_watts'])
        self.assertEqual(second['ride_count'], 1)
        self.assertEqual(second['rides_with_power'], 1)
        self.assertIsNone(second['elevation_m'])
        self.assertEqual(self.compare(ride_type='indoor').json()['first']['ride_count'], 0)
        self.assertEqual(self.compare(ride_type='outdoor').json()['second']['ride_count'], 0)

    def test_effort_winners_link_to_the_source_ride_and_keep_legacy_strava_bests(self):
        legacy = self.ride('2023-04-01T04:00', power_bests={'5min': 285})
        stored = self.ride('2023-04-01T05:00', best_efforts={
            'power': {'300': {'value': 280, 'offset_seconds': 25},
                      '1200': {'value': 255, 'offset_seconds': 60}},
        })
        self.ride('2023-04-01T06:00', best_efforts={'power': [{'value': 999}]})
        self.ride('2023-04-01T06:01', best_efforts={'power': {'300': {'value': '999'}}})
        self.ride('2023-04-01T04:30', athlete=Athlete.objects.create(name='Other'), power_bests={'5min': 999})

        records = self.compare().json()['first']['efforts']['records']['power']
        self.assertEqual((records['300']['ride_id'], records['300']['value']), (legacy.pk, 285))
        self.assertIsNone(records['300']['offset_seconds'])
        self.assertEqual((records['1200']['ride_id'], records['1200']['value']), (stored.pk, 255))
        self.assertEqual(records['1200']['offset_seconds'], 60)

    def test_coverage_counts_each_qualifying_ride_once(self):
        self.ride('2023-04-01T03:00', avg_hr=145, normalized_power=210, avg_power=190,
                  power_bests={'5min': 210, '20min': 180}, best_efforts={
                      'power': {'300': {'value': 220, 'offset_seconds': 0}},
                  })
        self.ride('2023-04-01T04:00', avg_hr=0, normalized_power=190, power_bests={'5min': 200})
        self.ride('2023-04-01T05:00', avg_hr=145, normalized_power=0,
                  best_efforts={'power': {'300': {'value': '300'}}})
        self.ride('2023-04-01T06:00', avg_power=180, avg_hr=140)
        self.ride('2023-04-01T08:00', avg_power=145)
        result = self.compare().json()
        self.assertEqual(result['first']['efforts']['power_rides'], 2)
        self.assertEqual(result['first']['rides_with_paired_power_hr'], 1)
        self.assertEqual(result['first']['sensors']['power']['rides'], 2)
        self.assertEqual(result['second']['efforts']['power_rides'], 0)
        self.assertEqual(result['second']['rides_with_paired_power_hr'], 0)
        self.assertEqual(result['second']['sensors']['power']['rides'], 1)

    def test_efficiency_averages_only_paired_rides_and_leaves_empty_buckets(self):
        self.ride('2023-04-01T03:00', normalized_power=180, avg_hr=120)
        self.ride('2023-04-01T04:00', normalized_power=300, avg_hr=150)
        self.ride('2023-04-01T05:00', normalized_power=400)
        self.ride('2023-04-01T08:00', avg_hr=160)
        result = self.compare().json()
        self.assertEqual(result['first']['sensors']['efficiency_factor'], {
            'average': 1.75, 'rides': 2, 'buckets': [{'average': 1.75, 'rides': 2}],
        })
        self.assertEqual(result['second']['sensors']['efficiency_factor'], {
            'average': None, 'rides': 0, 'buckets': [{'average': None, 'rides': 0}],
        })

    def test_power_source_averages_stay_separate_and_include_valid_zeroes(self):
        self.ride('2023-04-01T02:00', avg_power=240, avg_power_source=Activity.PowerSource.MEASURED)
        self.ride('2023-04-01T03:00', avg_power=120, avg_power_source=Activity.PowerSource.ESTIMATED)
        self.ride('2023-04-01T04:00', avg_power=0, avg_power_source=Activity.PowerSource.ESTIMATED)
        self.ride('2023-04-01T05:00', avg_power=200)
        self.ride('2023-04-01T06:00', normalized_power=210)
        self.ride('2023-04-01T07:00', avg_power=175, avg_power_source=Activity.PowerSource.MEASURED)
        result = self.compare().json()
        self.assertEqual(result['first']['power_by_source'], {
            'measured': {'average': 240, 'rides': 1},
            'estimated': {'average': 60, 'rides': 2},
            'unknown': {'average': 200, 'rides': 1},
        })
        self.assertEqual(result['first']['sensors']['power']['rides'], 4)
        self.assertEqual(result['second']['power_by_source']['measured'], {'average': 175, 'rides': 1})
        self.assertEqual(result['second']['power_by_source']['estimated'], {'average': None, 'rides': 0})

    def test_indoor_filter_includes_fit_rides_explicitly_marked_indoor(self):
        self.ride('2023-04-01T03:00', is_indoor=True, source='fit')
        self.ride('2023-04-01T04:00', sport='VirtualRide', is_indoor=None)
        self.ride('2023-04-01T05:00', is_indoor=False)
        self.ride('2023-04-01T06:00', is_indoor=None)
        self.assertEqual(self.compare(ride_type='indoor').json()['first']['ride_count'], 2)
        self.assertEqual(self.compare(ride_type='outdoor').json()['first']['ride_count'], 2)

    def test_validates_ranges_and_filters(self):
        for invalid in ({'first_end': '2023-03-30'}, {'first_start': '2020-03-31'},
                        {'timezone': 'No/Such_Zone'}, {'ride_type': 'run'}):
            with self.subTest(invalid=invalid):
                self.assertEqual(self.compare(**invalid).status_code, 400)

    def test_extremes_rank_complete_months_and_include_zero_ride_months(self):
        self.ride('2023-01-15T12:00', seconds=7200)
        self.ride('2023-02-10T12:00', seconds=5400)
        self.ride('2023-03-10T12:00', sport='Run', seconds=10800)
        self.ride('2023-04-15T12:00', seconds=10800)
        result = self.client.get('/api/performance/trends/extremes/', {'scale': 'month'})
        self.assertEqual(result.json()['periods'], {
            'first': {'year': 2023, 'month': 1}, 'second': {'year': 2023, 'month': 2},
        })
        result = self.client.get('/api/performance/trends/extremes/', {'scale': 'year'})
        self.assertIsNone(result.json()['periods'])

    def test_sensor_averages_exclude_missing_values_and_keep_empty_buckets(self):
        self.ride('2023-04-01T04:00', avg_hr=150, avg_power=210)
        self.ride('2023-04-01T07:00', sport='VirtualRide', avg_power=0, avg_cadence=90)
        self.ride('2023-04-02T08:00', avg_hr=130, avg_cadence=0)
        self.ride('2023-04-01T10:00', sport='Run', avg_hr=170, avg_power=350, avg_cadence=180)
        response = self.compare(first_end='2023-04-03', second_start='2023-03-01', second_end='2023-03-04')
        body = response.json()
        self.assertEqual(body['sensor_interval'], 'day')
        first = body['first']['sensors']
        self.assertEqual(first['heart_rate']['average'], 140)
        self.assertEqual(first['heart_rate']['rides'], 2)
        self.assertEqual(first['power']['average'], 105)
        self.assertEqual(first['power']['buckets'][1], {'average': 0, 'rides': 1})
        self.assertEqual(first['cadence']['average'], 90)
        self.assertEqual(first['cadence']['rides'], 1)
        self.assertEqual(first['cadence']['buckets'][3], {'average': None, 'rides': 0})
        self.assertIsNone(body['second']['sensors']['power']['average'])

    def test_sensor_buckets_follow_weekly_windows_and_calendar_months(self):
        self.ride('2023-02-01T05:00', avg_hr=140)
        self.ride('2023-02-01T09:00', avg_hr=150)
        by_month = self.compare(first_start='2023-01-01', first_end='2023-12-31').json()
        self.assertEqual(by_month['sensor_interval'], 'month')
        buckets = by_month['first']['sensors']['heart_rate']['buckets']
        self.assertEqual(len(buckets), 12)
        self.assertEqual(buckets[:2], [{'average': 140, 'rides': 1}, {'average': 150, 'rides': 1}])

        by_week = self.compare(first_start='2023-01-25', first_end='2023-02-07').json()
        self.assertEqual(by_week['sensor_interval'], 'week')
        self.assertEqual(by_week['first']['sensors']['heart_rate']['buckets'], buckets[:2])
