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
        first, second = response.json().values()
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
