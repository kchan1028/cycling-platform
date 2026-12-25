"""Heat and altitude: which rides are compared, how they are split, and when a difference is named."""
from datetime import datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete
from training.services.aerobic_progress import POWER_LEVELS
from training.services.best_efforts import DENIED
from training.services.effort_backfill import CONDITIONS_UNAVAILABLE
from training.services.ride_environment import ride_environment

UTC = ZoneInfo('UTC')
NOW = datetime(2026, 12, 25, 12, tzinfo=dt_timezone.utc)
PATH = '/api/performance/environment/'
STEADY_ZONES = {'ftp': 250, 'seconds': [600, 3000] + [0] * (len(POWER_LEVELS) - 2)}


class RideEnvironmentTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=NOW, timezone='UTC')
        self.number = 0

    def ride(self, temperature=20, altitude=100, watts=150, minutes=30, bpm=140, efforts=None, **fields):
        self.number += 1
        saved = {'power': {'5': {'value': 300, 'offset_seconds': 0}},
                 'power_at_heart_rate': {str(bpm): [minutes, watts]} if minutes else {},
                 'ride_conditions': {'temperature_c': temperature, 'altitude_m': altitude}, **(efforts or {})}
        fields = {'sport_type': 'Ride', 'avg_power': 150, 'normalized_power': 200, 'avg_hr': 140, 'source': 'strava',
                  'avg_power_source': 'measured', 'strava_id': self.number, 'duration_seconds': 3600,
                  'started_at': NOW - timedelta(days=self.number), **fields}
        saved = {key: value for key, value in saved.items() if value != 'missing'}
        return Activity.objects.create(athlete=self.athlete, name=f'Ride {self.number}', best_efforts=saved, **fields)

    def result(self):
        return ride_environment(self.athlete, NOW, UTC)

    def test_warmer_rides_against_cooler_ones_at_the_same_heart_rate(self):
        for temperature in (8, 9, 10, 11, 12):
            self.ride(temperature, watts=160)
        for temperature in (24, 25, 26, 27, 28):
            self.ride(temperature, watts=150)
        result = self.result()
        self.assertEqual(result['patterns']['temperature']['watts'], {
            'status': 'lower', 'rides': 10, 'split': 24, 'change_pct': -6.2,
            'more': {'rides': 5, 'average': 150}, 'less': {'rides': 5, 'average': 160}})
        self.assertEqual(result['band'], {'low': 135, 'high': 144})
        self.assertEqual(result['patterns']['altitude']['watts'], {'status': 'too_alike', 'rides': 10})
        # Uneven rides (200 / 150 = 1.33) count for power at the same heart rate, not for Efficiency Factor.
        self.assertEqual(result['patterns']['temperature']['efficiency'], {'status': 'too_few', 'rides': 0})
        self.assertEqual(result['rides'][-1], {'id': Activity.objects.get(name='Ride 1').pk, 'name': 'Ride 1', 'date': '2026-12-24',
                                               'temperature': 8, 'altitude': 100, 'watts': 160, 'efficiency': None})

    def test_efficiency_factor_and_altitude_on_steady_rides(self):
        for altitude, normalized in ((100, 160), (1500, 150)):
            for _ in range(5):
                self.ride(None, altitude, minutes=0, normalized_power=normalized, avg_hr=125,
                          efforts={'power_zones': STEADY_ZONES})
        result = self.result()
        self.assertEqual(result['patterns']['altitude']['efficiency'], {
            'status': 'lower', 'rides': 10, 'split': 1500, 'change_pct': -6.2,
            'more': {'rides': 5, 'average': 1.2}, 'less': {'rides': 5, 'average': 1.28}})
        self.assertEqual(result['patterns']['temperature']['efficiency'], {'status': 'too_few', 'rides': 0})
        self.assertIsNone(result['band'])
        self.assertEqual({ride['watts'] for ride in result['rides']}, {None})

    def test_a_split_needs_enough_rides_far_enough_apart(self):
        for temperature in (20, 20, 20, 20, 22, 22, 22, 22, 22):
            self.ride(temperature)
        self.assertEqual(self.result()['patterns']['temperature']['watts'], {'status': 'too_few', 'rides': 9})
        self.ride(20)
        self.assertEqual(self.result()['patterns']['temperature']['watts'], {'status': 'too_alike', 'rides': 10})

    def test_a_copy_with_enough_minutes_in_one_band_beats_one_with_more_spread_out(self):
        first = self.ride(efforts={'power_at_heart_rate': {'130': [6, 150], '140': [6, 150]}})
        kept = self.ride(minutes=10, started_at=first.started_at, source='fit', strava_id=None)
        self.assertEqual([ride['id'] for ride in self.result()['rides']], [kept.pk])

    def test_the_copy_with_enough_minutes_in_the_compared_band_speaks_for_the_ride(self):
        for _ in range(2):
            self.ride(bpm=140)
        kept = self.ride(bpm=140, minutes=10)
        self.ride(bpm=150, minutes=30, started_at=kept.started_at, source='fit', strava_id=None)
        result = self.result()
        self.assertEqual(result['band'], {'low': 135, 'high': 144})
        self.assertIn(kept.pk, [ride['id'] for ride in result['rides']])
        self.assertEqual((result['considered'], result['left_out']), (3, []))

    def test_a_ride_counts_for_every_band_one_of_its_copies_reaches(self):
        for _ in range(5):
            self.ride(bpm=140, minutes=10)
        for _ in range(5):
            first = self.ride(bpm=140, minutes=10)
            self.ride(bpm=150, minutes=30, started_at=first.started_at, source='fit', strava_id=None)
        result = self.result()
        self.assertEqual((result['band'], len(result['rides'])), ({'low': 135, 'high': 144}, 10))

    def test_a_ride_is_indoor_when_any_copy_says_so(self):
        first = self.ride(sport_type='VirtualRide', altitude=None, temperature=None)
        self.ride(altitude=1500, started_at=first.started_at, source='fit', strava_id=None)
        result = self.result()
        self.assertEqual((result['considered'], result['indoor'], result['band']), (0, 1, None))

    def test_a_virtual_ride_set_aside_as_a_duplicate_still_makes_the_ride_indoor(self):
        kept = self.ride(altitude=1500, source='fit', strava_id=None)
        self.ride(altitude=1500, sport_type='VirtualRide', started_at=kept.started_at, duplicate_of=kept)
        result = self.result()
        self.assertEqual((result['considered'], result['indoor'], result['rides']), (0, 1, []))

    def test_each_value_comes_from_a_copy_that_recorded_it(self):
        first = self.ride(None, 400, minutes=90, watts=160)
        self.ride(21, None, minutes=20, watts=150, started_at=first.started_at, source='fit', strava_id=None,
                  normalized_power=160, efforts={'power_zones': STEADY_ZONES})
        ride, = self.result()['rides']
        self.assertEqual((ride['id'], ride['temperature'], ride['altitude'], ride['watts'], ride['efficiency']),
                         (first.pk, 21, 400, 160, 1.14))

    def test_the_gap_between_the_sides_uses_recorded_values_not_rounded_ones(self):
        for temperature in (10.4, 14.6):   # shown as 10 and 15 °C, but 4.2 °C apart
            for _ in range(5):
                self.ride(temperature)
        self.assertEqual(self.result()['patterns']['temperature']['watts'], {'status': 'too_alike', 'rides': 10})

    def test_a_split_far_enough_apart_with_too_few_rides_on_one_side_is_one_sided(self):
        for temperature in [10] * 9 + [35]:
            self.ride(temperature)
        self.assertEqual(self.result()['patterns']['temperature']['watts'], {'status': 'one_sided', 'rides': 10})

    def test_a_small_difference_is_the_same_and_is_judged_before_rounding(self):
        for watts, status in ((103, 'higher'), (102.9, 'same'), (97, 'lower'), (97.1, 'same')):
            Activity.objects.all().delete()
            for _ in range(5):
                self.ride(10, watts=100)
                self.ride(20, watts=watts)
            self.assertEqual(self.result()['patterns']['temperature']['watts']['status'], status, watts)

    def test_the_band_is_the_one_most_rides_have_enough_minutes_in(self):
        self.ride(bpm=150, minutes=300)
        self.ride(bpm=130, minutes=10)
        self.ride(bpm=130, minutes=10)
        for _ in range(3):
            self.ride(bpm=160, minutes=9)
        result = self.result()
        self.assertEqual(result['band'], {'low': 125, 'high': 134})
        self.assertEqual(len(result['rides']), 2)
        self.assertEqual(result['left_out'], [{'reason': 'no_steady_time', 'count': 4}])

    def test_indoor_rides_are_counted_apart_and_other_rides_left_out_with_the_reason(self):
        self.ride()
        self.ride(is_indoor=True)
        self.ride(sport_type='VirtualRide', altitude=2000)
        self.ride(avg_power_source='estimated')
        self.ride(efforts={'ride_conditions': 'missing'})
        self.ride(efforts={'ride_conditions': 'missing', CONDITIONS_UNAVAILABLE: True})
        self.ride(efforts={'power_at_heart_rate': 'missing'})
        denied = self.ride()
        Activity.objects.filter(pk=denied.pk).update(best_efforts=DENIED)
        self.ride(None, None)
        self.ride(started_at=NOW - timedelta(days=366))
        result = self.result()
        self.assertEqual((result['considered'], result['indoor'], len(result['rides'])), (7, 2, 1))
        self.assertEqual({row['reason']: row['count'] for row in result['left_out']}, {
            'no_power_or_heart_rate': 1, 'waiting': 2, 'denied': 1, 'unavailable': 1, 'no_conditions': 1})

    def test_two_copies_of_one_ride_count_once(self):
        first = self.ride()
        self.ride(started_at=first.started_at, source='fit', strava_id=None)
        self.assertEqual(self.result()['considered'], 1)

    def test_a_copy_without_conditions_takes_them_from_the_other_copy(self):
        first = self.ride(None, None, minutes=90)
        self.ride(18, minutes=30, started_at=first.started_at, source='fit', strava_id=None)
        result = self.result()
        self.assertEqual([(ride['id'], ride['temperature']) for ride in result['rides']], [(first.pk, 18)])
        self.assertEqual(result['left_out'], [])

    def test_a_rider_without_rides(self):
        result = self.result()
        self.assertEqual((result['considered'], result['rides'], result['band'], result['left_out']), (0, [], None, []))

    def test_the_endpoint_needs_a_signed_in_rider_with_consent(self):
        self.assertIn(self.client.get(PATH).status_code, (401, 403))
        self.client.force_login(self.user)
        self.ride(started_at=datetime.now(dt_timezone.utc) - timedelta(days=1))
        response = self.client.get(PATH)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['rides']), 1)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(PATH).status_code, 403)
