"""Pedalling time by torque and cadence: the usual cadence, the four quadrants, and which rides count."""
from datetime import datetime, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase

from training.models import Activity, Athlete, CoachAthlete
from training.services.best_efforts import DENIED
from training.services.effort_backfill import CONDITIONS_UNAVAILABLE
from training.services.pedal_quadrants import _quadrants, _usual_cadence, pedal_quadrants
from training.services.pedalling import pedalling

UTC = ZoneInfo('UTC')
NOW = datetime(2026, 12, 25, 12, tzinfo=dt_timezone.utc)
PATH = '/api/performance/pedalling/'


class WorkingTests(SimpleTestCase):
    def test_the_usual_cadence_is_the_median_by_time(self):
        self.assertEqual(_usual_cadence({(80, 20): 100, (90, 20): 60, (90, 40): 40}), 85)
        self.assertEqual(_usual_cadence({(80, 20): 100, (85, 20): 300}), 87)   # a third of the way into 85 to 90
        self.assertIsNone(_usual_cadence({}))

    def test_a_cell_a_line_runs_through_is_shared(self):
        shared = _quadrants({(85, 20): 100}, 86, 20.5)
        self.assertEqual({key: round(seconds, 6) for key, seconds in shared.items()}, {
            'high_torque_high_cadence': 60, 'high_torque_low_cadence': 15, 'low_torque_low_cadence': 5,
            'low_torque_high_cadence': 20})


class PedalQuadrantsTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=NOW, timezone='UTC',
                                              ftp=250, performance_data_confirmed=True)
        self.number = 0

    def ride(self, days_ago=None, watts=150, cadence=92, minutes=60, efforts=None, **fields):
        self.number += 1
        days_ago = self.number if days_ago is None else days_ago   # a day each, so none are copies of one ride
        grid = pedalling([(second, watts, cadence) for second in range(0, minutes * 60 + 1, 5)])
        saved = {'power': {'5': {'value': 300, 'offset_seconds': 0}}, 'pedalling': grid, **(efforts or {})}
        fields = {'sport_type': 'Ride', 'avg_power': watts, 'avg_cadence': cadence, 'avg_power_source': 'measured',
                  'source': 'strava', 'strava_id': self.number, 'duration_seconds': 3600,
                  'started_at': NOW - timedelta(days=days_ago, hours=self.number % 20), **fields}
        return Activity.objects.create(athlete=self.athlete, name=f'Ride {self.number}', **fields,
                                       best_efforts={key: value for key, value in saved.items() if value != 'missing'})

    def test_a_block_of_weeks(self):
        for _ in range(4):
            self.ride()
        self.ride(watts=400, cadence=62)
        result = pedal_quadrants(self.athlete, NOW, UTC, weeks=4)
        self.assertEqual((result['status'], result['rides'], result['seconds'], result['ftp']), ('shown', 5, 18000, 250))
        self.assertEqual(result['usual_cadence'], 92)   # 1.5 of the 4 hours in the 90 to 95 rpm row
        self.assertEqual(result['threshold_torque'], 25.9)
        shares = {row['key']: row['pct'] for row in result['quadrants']}
        self.assertEqual(shares, {'high_torque_high_cadence': 0, 'high_torque_low_cadence': 20,
                                  'low_torque_low_cadence': 32, 'low_torque_high_cadence': 48})
        self.assertEqual(result['cells'], [[60, 60, 3600], [90, 12, 14400]])

    def test_one_ride_uses_the_ftp_and_usual_cadence_of_its_day(self):
        for days_ago in (151, 152, 153, 154):
            self.ride(days_ago, cadence=72)
        old = self.ride(150, cadence=72)
        for _ in range(5):
            self.ride(cadence=97)
        result = pedal_quadrants(self.athlete, NOW, UTC, activity=old)
        self.assertEqual((result['status'], result['rides'], result['usual_cadence'], result['weeks']), ('shown', 1, 72, None))

    def test_copies_of_one_ride_count_once_and_an_indoor_copy_makes_it_indoor(self):
        for _ in range(4):
            self.ride()
        first = self.ride(minutes=30)
        self.ride(minutes=60, started_at=first.started_at, source='fit', strava_id=None, is_indoor=True)
        result = pedal_quadrants(self.athlete, NOW, UTC, weeks=4)
        self.assertEqual((result['rides'], result['considered'], result['seconds']), (5, 5, 18000))
        self.assertEqual(pedal_quadrants(self.athlete, NOW, UTC, weeks=4, ride_type='outdoor')['rides'], 4)
        self.assertEqual(pedal_quadrants(self.athlete, NOW, UTC, weeks=4, ride_type='indoor')['rides'], 1)

    def test_why_there_is_no_split(self):
        self.assertEqual(pedal_quadrants(self.athlete, NOW, UTC, weeks=4)['status'], 'no_pedalling')
        ride = self.ride()
        self.assertEqual(pedal_quadrants(self.athlete, NOW, UTC, activity=ride)['status'], 'no_usual_cadence')
        self.athlete.performance_data_confirmed = False
        self.assertEqual(pedal_quadrants(self.athlete, NOW, UTC, activity=ride)['status'], 'no_ftp')

    def test_rides_left_out_are_counted_with_the_reason(self):
        self.ride()
        self.ride(avg_power_source='estimated')
        self.ride(efforts={'pedalling': None})
        self.ride(efforts={'pedalling': {}})
        self.ride(efforts={'pedalling': 'missing'}, avg_cadence=None)
        self.ride(efforts={'pedalling': 'missing'})
        self.ride(efforts={'pedalling': 'missing', CONDITIONS_UNAVAILABLE: True})
        self.ride(efforts={'pedalling': 'missing', 'corrected_sensors': ['cadence']})
        self.ride(efforts={'pedalling': None, 'corrected_sensors': ['power']})
        self.ride(efforts={'pedalling': 'missing', 'corrected_sensors': ['cadence'], 'sensor_refresh_pending': True})
        self.ride(efforts={'pedalling': 'missing', 'power': 'missing', 'cadence': {}})
        denied = self.ride()
        Activity.objects.filter(pk=denied.pk).update(best_efforts=DENIED)
        self.ride(days_ago=28)
        result = pedal_quadrants(self.athlete, NOW, UTC, weeks=4)
        self.assertEqual((result['rides'], result['considered']), (1, 12))
        self.assertEqual({row['reason']: row['count'] for row in result['left_out']},
                         {'no_power_or_cadence': 4, 'never_pedalled': 1, 'waiting': 2, 'denied': 1, 'unavailable': 1, 'sensor_excluded': 2})

    def test_a_correction_that_clears_an_average_is_not_a_missing_sensor(self):
        excluded = {'pedalling': 'missing', 'corrected_sensors': ['cadence']}
        cases = [(self.ride(efforts=excluded, avg_cadence=None), 'sensor_excluded'),
                 (self.ride(efforts={**excluded, 'corrected_sensors': ['power']}, avg_power=None), 'sensor_excluded'),
                 (self.ride(efforts={**excluded, 'sensor_refresh_pending': True}, avg_cadence=None), 'waiting'),
                 (self.ride(efforts={**excluded, 'corrected_sensors': ['heart_rate']}, avg_cadence=None), 'no_power_or_cadence')]
        for ride, reason in cases:
            result = pedal_quadrants(self.athlete, NOW, UTC, activity=ride)
            self.assertEqual(result['left_out'], [{'reason': reason, 'count': 1}])

    def test_a_copy_still_to_be_read_comes_before_one_without_pedalling(self):
        ride = self.ride(efforts={'pedalling': {}})
        self.ride(efforts={'pedalling': 'missing'}, started_at=ride.started_at, source='strava')
        result = pedal_quadrants(self.athlete, NOW, UTC, weeks=4)
        self.assertEqual(result['left_out'], [{'reason': 'waiting', 'count': 1}])

    def test_the_endpoint_serves_a_block_a_ride_and_an_active_coach(self):
        rides = [self.ride(is_indoor=index == 0) for index in range(5)]
        coach_user = get_user_model().objects.create_user('coach', email='coach@example.com')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        stranger = Activity.objects.create(athlete=coach, name='Other', started_at=NOW, duration_seconds=60)
        self.assertIn(self.client.get(PATH).status_code, (401, 403))
        self.client.force_login(self.user)
        real = datetime.now(dt_timezone.utc)
        for index, ride in enumerate(rides, 1):
            Activity.objects.filter(pk=ride.pk).update(started_at=real - timedelta(days=index))
        self.assertEqual(self.client.get(PATH).json()['rides'], 5)
        self.assertEqual(self.client.get(PATH, {'weeks': 12, 'ride_type': 'indoor'}).json()['rides'], 1)
        self.assertEqual(self.client.get(PATH, {'activity': rides[1].pk}).json()['rides'], 1)
        self.assertEqual(self.client.get(PATH, {'weeks': 5}).status_code, 400)
        for wrong in (stranger.pk, 'x', '', '²', '9' * 18, '9' * 5000):
            self.assertEqual(self.client.get(PATH, {'activity': wrong}).status_code, 404, wrong)
        coached = f'/api/coach/athletes/{self.athlete.pk}/pedalling/'
        self.client.force_login(coach_user)
        self.assertEqual(self.client.get(coached).status_code, 404)
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.assertEqual(self.client.get(coached, {'activity': rides[1].pk}).json()['rides'], 1)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(coached).status_code, 403)
