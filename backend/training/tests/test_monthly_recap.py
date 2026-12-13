"""The monthly recap: a calendar month in the rider's time zone, with time
ridden, power bests that beat everything earlier, the biggest ride and the
change in fitness."""
from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete

# Wednesday 16 Dec 2026, 18:00 UTC: 10:00 in Los Angeles.
NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
URL = '/api/performance/monthly-recap/'


def efforts(**watts):
    """best_efforts as stored on a ride: power keyed by duration in seconds."""
    return {'power': {str(seconds): {'value': value, 'offset_seconds': 0} for seconds, value in watts.items()}}


@patch('training.views.trends.django_timezone.now', return_value=NOW)
class MonthlyRecapTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=250, timezone='America/Los_Angeles',
                                              health_data_consent_at=timezone.now())

    def ride(self, started, seconds=3600, **fields):
        return Activity.objects.create(athlete=self.athlete, name=fields.pop('name', 'Ride'), started_at=started,
                                       duration_seconds=seconds, distance_km=fields.pop('distance_km', 30), **fields)

    def test_november_totals_in_the_riders_month(self, _now):
        self.ride(datetime(2026, 11, 3, 16, tzinfo=dt_timezone.utc), 3600, elevation_m=300)
        long = self.ride(datetime(2026, 11, 20, 16, tzinfo=dt_timezone.utc), 4 * 3600, name='Gran fondo', distance_km=120, elevation_m=1500)
        # 1 Dec 02:00 UTC is still 30 Nov in Los Angeles.
        self.ride(datetime(2026, 12, 1, 2, tzinfo=dt_timezone.utc), 1800)
        self.ride(datetime(2026, 10, 10, 16, tzinfo=dt_timezone.utc), 2 * 3600)
        self.ride(datetime(2026, 11, 5, 16, tzinfo=dt_timezone.utc), 3600, sport_type='Run')  # not cycling
        data = self.client.get(URL + '?month=2026-11').json()
        self.assertEqual((data['month'], data['start'], data['end'], data['complete']), ('2026-11', '2026-11-01', '2026-11-30', True))
        self.assertEqual((data['rides'], data['hours'], data['distance_km'], data['elevation_m']), (3, 5.5, 180, 1800))
        self.assertEqual(data['previous_hours'], 2.0)
        self.assertEqual(data['biggest_ride'], {'id': long.id, 'name': 'Gran fondo', 'date': '2026-11-20', 'hours': 4.0, 'distance_km': 120})

    def test_new_bests_beat_every_earlier_ride(self, _now):
        self.ride(datetime(2026, 6, 1, 16, tzinfo=dt_timezone.utc), best_efforts=efforts(**{'300': 300, '1200': 270}))
        tempo = self.ride(datetime(2026, 11, 14, 16, tzinfo=dt_timezone.utc), name='Hill repeats',
                          best_efforts=efforts(**{'300': 312, '1200': 260, '60': 450}))
        data = self.client.get(URL + '?month=2026-11').json()
        self.assertTrue(data['has_earlier_power'])
        self.assertEqual(data['new_bests'], [
            {'seconds': 60, 'watts': 450, 'previous_watts': None, 'ride_id': tempo.id, 'ride_name': 'Hill repeats', 'ride_date': '2026-11-14'},
            {'seconds': 300, 'watts': 312, 'previous_watts': 300, 'ride_id': tempo.id, 'ride_name': 'Hill repeats', 'ride_date': '2026-11-14'},
        ])

    def test_a_first_month_of_power_says_so(self, _now):
        self.ride(datetime(2026, 11, 14, 16, tzinfo=dt_timezone.utc), best_efforts=efforts(**{'300': 280}))
        data = self.client.get(URL + '?month=2026-11').json()
        self.assertFalse(data['has_earlier_power'])
        self.assertEqual([best['seconds'] for best in data['new_bests']], [300])

    def test_fitness_rises_across_a_month_of_riding(self, _now):
        for day in range(1, 31, 2):
            self.ride(datetime(2026, 11, day, 16, tzinfo=dt_timezone.utc), training_load=80)
        fitness = self.client.get(URL + '?month=2026-11').json()['fitness']
        self.assertEqual(fitness['start'], 0)
        self.assertGreater(fitness['end'], 20)

    def test_this_month_runs_to_today_and_is_the_default(self, _now):
        self.ride(datetime(2026, 12, 10, 16, tzinfo=dt_timezone.utc))
        # Dated later this month (a wrong device clock): not counted until that day comes.
        self.ride(datetime(2026, 12, 24, 16, tzinfo=dt_timezone.utc), 5 * 3600, best_efforts=efforts(**{'300': 999}))
        data = self.client.get(URL).json()
        self.assertEqual((data['month'], data['end'], data['complete'], data['rides']), ('2026-12', '2026-12-16', False, 1))
        self.assertEqual((data['hours'], data['new_bests']), (1.0, []))

    def test_an_empty_month_has_no_biggest_ride_or_fitness(self, _now):
        data = self.client.get(URL + '?month=2026-08').json()
        self.assertEqual((data['rides'], data['hours'], data['biggest_ride'], data['new_bests'], data['fitness']), (0, 0, None, [], None))

    def test_bad_and_future_months_are_refused(self, _now):
        self.assertEqual(self.client.get(URL + '?month=2026-13').status_code, 400)
        self.assertEqual(self.client.get(URL + '?month=nope').status_code, 400)
        self.assertEqual(self.client.get(URL + '?month=2027-01').status_code, 400)
        self.assertEqual(self.client.get(URL + '?month=0001-01').status_code, 400)
        self.assertEqual(self.client.get(URL + '?month=1999-12').status_code, 400)

    def test_needs_training_data_consent(self, _now):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(URL).status_code, 403)

    def test_a_best_must_beat_the_old_one_by_a_whole_watt(self, _now):
        self.ride(datetime(2026, 6, 1, 16, tzinfo=dt_timezone.utc), best_efforts=efforts(**{'300': 300.2, '1200': 270.4}))
        self.ride(datetime(2026, 11, 14, 16, tzinfo=dt_timezone.utc), best_efforts=efforts(**{'300': 300.4, '1200': 271.2}))
        bests = self.client.get(URL + '?month=2026-11').json()['new_bests']
        self.assertEqual([(b['seconds'], b['watts'], b['previous_watts']) for b in bests], [(1200, 271, 270)])

    def test_strava_rides_not_yet_analysed_are_counted(self, _now):
        self.ride(datetime(2026, 6, 1, 16, tzinfo=dt_timezone.utc), source='strava', strava_id=71)
        self.ride(datetime(2026, 11, 14, 16, tzinfo=dt_timezone.utc), source='strava', strava_id=72, best_efforts=efforts(**{'300': 280}))
        self.ride(datetime(2026, 11, 15, 16, tzinfo=dt_timezone.utc), source='strava', strava_id=73)
        self.ride(datetime(2026, 11, 16, 16, tzinfo=dt_timezone.utc), source='fit')  # uploads are analysed on import
        self.assertEqual(self.client.get(URL + '?month=2026-11').json()['unanalyzed_rides'], 2)
