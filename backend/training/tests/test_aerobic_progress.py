"""Aerobic progress: Efficiency Factor and decoupling from steady endurance rides only, indoor and outdoor apart."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete
from training.services.aerobic_progress import aerobic_progress, steady_reason
from training.services.season_analysis import rider_zone

NOW = datetime(2026, 6, 30, 18, tzinfo=timezone.utc)
FTP = 250
# Seconds in each of the six power zones: mostly endurance, a little tempo.
STEADY_ZONES = [600, 2400, 600, 0, 0, 0]


def efforts(zones=STEADY_ZONES, decoupling=None, **extra):
    saved = {'power': {'5': {'value': 400}}, 'power_zones': {'ftp': FTP, 'seconds': zones}, **extra}
    if decoupling is not None:
        saved['aerobic_decoupling'] = decoupling if decoupling else None
    return saved


class SteadyRuleTests(TestCase):
    def test_each_reason_a_ride_is_left_out(self):
        def reason(duration=3600, power=170, normalized=175, heart=140, source='measured', saved=None):
            return steady_reason(duration, power, normalized, heart, source, efforts() if saved is None else saved)
        self.assertIsNone(reason())
        self.assertEqual(reason(duration=44 * 60), 'short')
        self.assertEqual(reason(heart=None), 'no_power_or_heart_rate')
        self.assertEqual(reason(source='estimated'), 'no_power_or_heart_rate')
        self.assertEqual(reason(saved={}), 'not_analysed')
        self.assertEqual(reason(saved={'power': {'5': {}}}), 'no_zones')            # no FTP for that day
        self.assertEqual(reason(power=150, normalized=170), 'uneven')               # variability 1.13
        self.assertEqual(reason(power=205, normalized=210), 'hard')                 # intensity 0.84
        self.assertEqual(reason(saved=efforts([0, 2400, 900, 0, 300, 0])), 'hard')  # a third above endurance
        self.assertEqual(reason(power=125, normalized=130), 'easy')                 # intensity 0.52


@patch('training.views.season_analysis.timezone.now', return_value=NOW)
class AerobicProgressTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', timezone='UTC', health_data_consent_at=NOW, ftp=FTP, performance_data_confirmed=True,
            user=get_user_model().objects.create_user('rider'),
        )

    def ride(self, days_ago, ef=1.25, heart=140, indoor=False, duration=4200, saved=None, **fields):
        normalized = round(ef * heart)
        return Activity.objects.create(
            athlete=self.rider, name=f'Ride {days_ago}', started_at=NOW - timedelta(days=days_ago),
            duration_seconds=duration, avg_power=normalized - 5, normalized_power=normalized, avg_hr=heart,
            is_indoor=indoor or None, best_efforts=efforts() if saved is None else saved, **fields)

    def progress(self, ride_type='all'):
        return aerobic_progress(self.rider, NOW, rider_zone(self.rider), ride_type)

    def test_ride_by_ride_efficiency_with_a_rolling_line_kept_apart_indoors_and_out(self, _now):
        self.ride(40, ef=1.20)
        self.ride(20, ef=1.30)
        self.ride(10, ef=1.40)
        self.ride(15, ef=1.00, indoor=True)
        self.ride(5, ef=1.10, indoor=True, sport_type='VirtualRide')
        self.ride(400, ef=2.0)                                  # older than a year
        result = self.progress()
        outdoor = [(r['ef'], r['rolling_ef']) for r in result['rides'] if not r['indoor']]
        indoor = [(r['ef'], r['rolling_ef']) for r in result['rides'] if r['indoor']]
        # The rolling line averages the same setting's steady rides in the 28 days up to each ride.
        self.assertEqual(outdoor, [(1.2, 1.2), (1.3, 1.25), (1.4, 1.35)])
        self.assertEqual(indoor, [(1.0, 1.0), (1.1, 1.05)])
        self.assertEqual(result['considered'], 5)
        self.assertEqual(set(result['trends']), {'outdoor', 'indoor'})
        self.assertEqual(result['trends']['outdoor'], {'status': 'too_few', 'rides': 3, 'needed': 6, 'needed_days': 56})

        only_indoor = self.progress('indoor')
        self.assertEqual(set(only_indoor['trends']), {'indoor'})
        self.assertTrue(all(r['indoor'] for r in only_indoor['rides']))

    def test_trend_compares_the_first_and_latest_28_day_averages(self, _now):
        for days_ago, ef in ((90, 1.20), (85, 1.22), (60, 1.25), (40, 1.28), (20, 1.30), (5, 1.32)):
            self.ride(days_ago, ef=ef)
        trend = self.progress()['trends']['outdoor']
        self.assertEqual(trend['status'], 'up')
        self.assertEqual((trend['first'], trend['latest'], trend['since']), (1.21, 1.31, '2026-04-01'))
        self.assertEqual(trend['change_pct'], 8.3)
        self.assertEqual(self.progress()['trends']['indoor']['status'], 'too_few')

    def test_the_trend_uses_unrounded_efficiency(self, _now):
        # 170 W to 174.5 W at 140 bpm is a 2.6% gain: rounded to 1.21 and 1.25 first it would read as 3.3%.
        for days_ago, normalized in ((90, 170), (85, 170), (60, 171), (40, 172), (20, 174.5), (5, 174.5)):
            Activity.objects.create(athlete=self.rider, name='Steady', started_at=NOW - timedelta(days=days_ago),
                                    duration_seconds=4200, avg_power=normalized - 5, normalized_power=normalized,
                                    avg_hr=140, best_efforts=efforts())
        trend = self.progress()['trends']['outdoor']
        self.assertEqual((trend['status'], trend['change_pct']), ('flat', 2.6))

    def test_an_exact_threshold_change_counts_both_ways(self, _now):
        for later, status in ((154.5, 'up'), (145.5, 'down')):   # exactly +3% and -3% from 150 W at 140 bpm
            Activity.objects.all().delete()
            for days_ago, normalized in ((90, 150), (85, 150), (80, 150), (20, later), (10, later), (5, later)):
                Activity.objects.create(athlete=self.rider, name='Steady', started_at=NOW - timedelta(days=days_ago),
                                        duration_seconds=4200, avg_power=normalized - 5, normalized_power=normalized,
                                        avg_hr=140, best_efforts=efforts())
            trend = self.progress()['trends']['outdoor']
            self.assertEqual((trend['status'], abs(trend['change_pct'])), (status, 3.0))

    def test_hard_or_short_rides_are_left_out_with_the_reason(self, _now):
        self.ride(3)
        short = self.ride(2, duration=30 * 60)
        hard = self.ride(1, ef=1.6)                             # 224 W normalized: intensity 0.90
        result = self.progress()
        self.assertEqual([r['id'] for r in result['rides']], [Activity.objects.get(name='Ride 3').pk])
        self.assertEqual({group['reason']: [r['id'] for r in group['rides']] for group in result['left_out']},
                         {'short': [short.pk], 'hard': [hard.pk]})
        self.assertIn('at least 45 minutes', result['how'])
        self.assertIn('138 to 200 W normalized power at your FTP of 250 W', result['how'])
        self.assertIs(result['rule_confirmed'], False)

    def test_decoupling_comes_from_the_saved_value(self, _now):
        self.ride(4, saved=efforts(decoupling={'percent': 3.4}))
        self.ride(3, saved=efforts(decoupling=False))           # worked out: no steady hour
        self.ride(2, saved=efforts())                           # analysed before decoupling was saved
        self.ride(1, duration=50 * 60, saved=efforts(decoupling={'percent': 1.0}))
        self.ride(0, saved=efforts(decoupling_unavailable=True))  # Strava no longer has the recording
        result = self.progress()
        self.assertEqual([(r['decoupling'], r['decoupling_status']) for r in result['rides']],
                         [(3.4, 'measured'), (None, 'none'), (None, 'pending'), (None, 'short'), (None, 'unavailable')])

    def test_training_analysis_carries_it_for_the_rider_and_an_active_coach(self, _now):
        self.ride(3)
        self.client.force_login(self.rider.user)
        own = self.client.get('/api/performance/analysis/').json()['aerobic_progress']
        self.assertEqual(len(own['rides']), 1)
        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach.user)
        path = f'/api/coach/athletes/{self.rider.pk}/analysis/'
        self.assertEqual(self.client.get(path).json()['aerobic_progress'], own)
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)
