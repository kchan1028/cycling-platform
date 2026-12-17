"""Block response: weekly hours, load and high-intensity share against rolling best 5 and 20-minute power and
Efficiency Factor on steady rides, with the plan's blocks and recovery weeks, and gaps where too few rides count."""
from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, TrainingWeek
from training.services.block_response import block_response
from training.services.season_analysis import rider_zone

# Wednesday 16 Dec 2026, 18:00 UTC; the current week starts Monday 14 Dec.
NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
MONDAY = datetime(2026, 12, 14, 8, tzinfo=dt_timezone.utc)
FTP = 250
STEADY_ZONES = [600, 2400, 600, 0, 0, 0]


def efforts(five=None, twenty=None, zones=STEADY_ZONES):
    power = {'5': {'value': 600}}
    if five:
        power['300'] = {'value': five}
    if twenty:
        power['1200'] = {'value': twenty}
    return {'power': power, 'power_zones': {'ftp': FTP, 'seconds': zones}}


@patch('training.views.season_analysis.timezone.now', return_value=NOW)
class BlockResponseTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', timezone='UTC', health_data_consent_at=NOW, ftp=FTP, performance_data_confirmed=True,
            user=get_user_model().objects.create_user('rider'))

    def ride(self, started, saved=None, heart=140, indoor=False, **fields):
        fields.setdefault('avg_power', 170)
        fields.setdefault('normalized_power', 175)
        fields.setdefault('duration_seconds', 3600)
        return Activity.objects.create(
            athlete=self.rider, name='Ride', started_at=started, avg_hr=heart,
            training_load=50, is_indoor=indoor or None, best_efforts=efforts() if saved is None else saved, **fields)

    def result(self, ride_type='all'):
        zone = rider_zone(self.rider)
        return block_response(self.rider, NOW.astimezone(zone).date(), NOW, zone, ride_type)

    def test_twenty_four_weeks_of_hours_load_and_high_intensity_share(self, _now):
        self.ride(MONDAY)
        self.ride(MONDAY + timedelta(days=1), saved=efforts(zones=[0, 1800, 0, 0, 1200, 600]))
        self.ride(MONDAY - timedelta(days=7), duration_seconds=5400)
        self.ride(NOW + timedelta(hours=2), saved=efforts(zones=[0, 0, 0, 0, 3600, 0]))   # after now: left out
        weeks = self.result()['weeks']
        self.assertEqual(len(weeks), 24)
        self.assertEqual((weeks[0]['start'], weeks[-1]['start']), ('2026-07-06', '2026-12-14'))
        latest, before = weeks[-1], weeks[-2]
        self.assertEqual((latest['rides'], latest['hours'], latest['load']), (2, 2.0, 100))
        # Z5 and Z6 are the high band: 1,800 of 7,200 zoned seconds.
        self.assertEqual(latest['high_pct'], 25.0)
        self.assertEqual((before['rides'], before['hours'], before['high_pct']), (1, 1.5, 0.0))
        self.assertEqual((weeks[0]['hours'], weeks[0]['high_pct']), (0, None))

    def test_rolling_best_power_leaves_a_gap_with_too_few_rides(self, _now):
        first = self.ride(MONDAY - timedelta(days=20), saved=efforts(five=330, twenty=280))
        self.ride(MONDAY - timedelta(days=10), saved=efforts(five=310))
        self.ride(MONDAY - timedelta(days=60), saved=efforts(five=400, twenty=350))   # outside the 28 days
        weeks = self.result()['weeks']
        self.assertEqual(weeks[-1]['best_power'], {'300': None, '1200': None})
        self.assertEqual(weeks[-1]['power_rides'], {'300': 2, '1200': 1})
        self.ride(MONDAY, saved=efforts(five=320))
        # Estimated power never sets a best.
        self.ride(MONDAY + timedelta(hours=4), saved=efforts(five=500), avg_power_source='estimated')
        latest = self.result()['weeks'][-1]
        self.assertEqual(latest['best_power']['300'], {'watts': 330, 'ride_id': first.pk, 'date': '2026-11-24'})
        self.assertIsNone(latest['best_power']['1200'])

    def test_a_ride_at_monday_midnight_counts_in_the_new_week_only(self, _now):
        for days in (20, 10, 5):
            self.ride(MONDAY - timedelta(days=days), saved=efforts(five=300))
        midnight = MONDAY.replace(hour=0)
        self.ride(midnight, saved=efforts(five=400))
        weeks = self.result()['weeks']
        self.assertEqual((weeks[-2]['best_power']['300']['watts'], weeks[-2]['power_rides']['300']), (300, 3))
        self.assertEqual((weeks[-1]['best_power']['300']['watts'], weeks[-1]['rides']), (400, 1))

    def test_efficiency_factor_from_steady_rides_in_one_setting(self, _now):
        self.ride(MONDAY - timedelta(days=3))                                    # EF 175 / 140 = 1.25
        self.assertIsNone(self.result()['weeks'][-2]['ef'])                       # one steady ride is too few
        self.ride(MONDAY - timedelta(days=2), heart=125)                         # EF 1.40
        self.ride(MONDAY - timedelta(days=1), normalized_power=230)              # too hard: not steady
        self.ride(MONDAY - timedelta(days=4), heart=100, indoor=True)            # indoor, kept apart
        result = self.result()
        self.assertEqual(result['ef_setting'], 'outdoor')
        self.assertEqual((result['weeks'][-2]['ef'], result['weeks'][-2]['ef_rides']), (1.32, 2))
        self.assertEqual(self.result('indoor')['weeks'][-2]['ef_rides'], 1)

    def test_blocks_and_recovery_weeks_from_the_plan(self, _now):
        TrainingWeek.objects.create(athlete=self.rider, week_start=MONDAY.date() - timedelta(days=7),
                                    objective='recovery', analysis={'season': {'block': 'build'}}, generator_version='1')
        TrainingWeek.objects.create(athlete=self.rider, week_start=MONDAY.date(), objective='vo2_development',
                                    analysis={}, generator_version='1')
        weeks = self.result()['weeks']
        self.assertEqual(weeks[-2]['plan'], {'objective': 'recovery', 'label': 'Recovery', 'block': 'Build',
                                             'recovery': True})
        self.assertEqual(weeks[-1]['plan'], {'objective': 'vo2_development', 'label': 'VO2 development',
                                             'block': None, 'recovery': False})
        self.assertIsNone(weeks[0]['plan'])

    def test_the_rider_and_an_active_coach_see_it_with_consent(self, _now):
        self.ride(MONDAY)
        self.client.force_login(self.rider.user)
        own = self.client.get('/api/performance/block-response/')
        self.assertEqual(own.status_code, 200)
        self.assertEqual(self.client.get('/api/performance/block-response/?ride_type=gravel').status_code, 400)
        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach.user)
        path = f'/api/coach/athletes/{self.rider.pk}/block-response/'
        self.assertEqual(self.client.get(path).json(), own.json())
        self.rider.health_data_consent_at = None
        self.rider.save()
        self.assertEqual(self.client.get(path).status_code, 403)
        link.status = 'pending'
        link.save()
        self.assertEqual(self.client.get(path).status_code, 404)
