"""Fueling and late-ride fade: carbohydrate an hour on long rides against decoupling and power after 2,000 kJ."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete
from training.services import analysis_rules as rules
from training.services.fueling_fade import fueling_fade

NOW = datetime(2026, 6, 30, 18, tzinfo=timezone.utc)
TWO_HOURS = 7200


def efforts(fresh=300, after=None, decoupling=None, analysed=True):
    """Saved best efforts: a fresh 20-minute best, a 20-minute best after 2,000 kJ, and decoupling (False: none found)."""
    if not analysed:
        return {}
    saved = {'power': {'1200': {'value': fresh, 'offset_seconds': 0}}, 'after_kj': {}}
    if after is not None:
        saved['after_kj'] = {'2000': {'1200': {'value': after, 'offset_seconds': 0}}}
    if decoupling is not None:
        saved['aerobic_decoupling'] = {'percent': decoupling} if decoupling is not False else None
    return saved


class FuelingFadeTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(name='Rider', timezone='UTC', health_data_consent_at=NOW,
                                            user=get_user_model().objects.create_user('fuel-rider'))

    def ride(self, days_ago, carbs=None, duration=TWO_HOURS, heart=140, power=200, source='measured', saved=None,
             **fields):
        return Activity.objects.create(
            athlete=self.rider, name=f'Ride {days_ago}', started_at=NOW - timedelta(days=days_ago),
            duration_seconds=duration, carbs_g=carbs, avg_power=power, avg_power_source=source, avg_hr=heart,
            best_efforts=efforts() if saved is None else saved, **fields)

    def fade(self):
        return fueling_fade(self.rider, NOW)

    def test_each_ride_shows_carbohydrate_an_hour_beside_both_measures_of_fade(self):
        # Same month: the month's best fresh 20 minutes is 320 W, so 288 W after 2,000 kJ is 90%.
        self.ride(3, carbs=150, saved=efforts(fresh=320, after=288, decoupling=3.4))
        self.ride(4, carbs=60, saved=efforts(fresh=300, after=240, decoupling=7.1))
        result = self.fade()
        self.assertEqual([(r['name'], r['carbs_per_hour'], r['decoupling'], r['retention_pct']) for r in result['rides']],
                         [('Ride 3', 75, 3.4, 90), ('Ride 4', 30, 7.1, 75)])
        self.assertEqual((result['min_minutes'], result['kj'], result['seconds']), (90, 2000, 1200))
        self.assertEqual(result['considered'], 2)

    def test_rides_without_a_log_power_or_heart_rate_are_counted_with_the_reason(self):
        self.ride(1)                                                       # no log
        self.ride(2, carbs=100, source='estimated')                        # power only estimated
        self.ride(3, carbs=100, saved=efforts(analysed=False))             # never analysed
        self.ride(4, carbs=100, heart=None, saved=efforts(after=270))      # no heart rate: retention only
        self.ride(5, carbs=100, saved=efforts(decoupling=False))           # no steady hour, never reached 2,000 kJ
        self.ride(6, carbs=100, saved=efforts(after=270))                  # decoupling not worked out yet
        self.ride(7, carbs=100, duration=89 * 60)                          # under 90 minutes: not considered
        self.ride(8, carbs=100, sport_type='Run')                          # not a ride
        result = self.fade()
        self.assertEqual(result['considered'], 6)
        reasons = lambda groups: {g['reason']: [r['name'] for r in g['rides']] for g in groups}
        self.assertEqual(reasons(result['left_out']),
                         {'no_log': ['Ride 1'], 'no_power': ['Ride 2'], 'not_analysed': ['Ride 3']})
        self.assertEqual(reasons(result['decoupling']['left_out']), {
            'no_heart_rate': ['Ride 4'], 'no_steady_hour': ['Ride 5'], 'not_worked_out': ['Ride 6']})
        self.assertEqual(reasons(result['retention']['left_out']), {'under_kj': ['Ride 5']})
        self.assertEqual([r['decoupling_missing'] for r in result['rides']],
                         ['no_heart_rate', 'no_steady_hour', 'not_worked_out'])
        self.assertEqual([r['retention_missing'] for r in result['rides']], [None, 'under_kj', None])
        self.assertEqual(result['retention']['rides'], 2)

    @patch('training.services.fueling_fade.month_fresh', return_value=None)
    def test_an_effort_after_the_work_without_a_fresh_best_says_so(self, _fresh):
        self.ride(1, carbs=100, saved=efforts(after=270, decoupling=4))
        result = self.fade()
        self.assertEqual(result['rides'][0]['retention_missing'], 'no_fresh')
        self.assertEqual([g['reason'] for g in result['retention']['left_out']], ['no_fresh'])

    def test_too_few_rides_to_see_a_pattern(self):
        for day in range(1, 2 * rules.FUELING_MIN_RIDES_PER_SIDE):
            self.ride(day, carbs=60 * day, saved=efforts(after=270, decoupling=4))
        pattern = self.fade()['decoupling']
        self.assertEqual(pattern['status'], 'too_few')
        self.assertEqual((pattern['rides'], pattern['needed_per_side']), (7, 4))

    def test_rides_logged_at_one_amount_cannot_be_split(self):
        for day in range(1, 10):
            self.ride(day, carbs=120 if day > 1 else 60, saved=efforts(after=270, decoupling=4))
        self.assertEqual(self.fade()['decoupling']['status'], 'too_alike')

    def test_the_split_halves_the_rides_and_compares_each_sides_average(self):
        # 30, 40, 50, 60 g/h faded more than 70, 80, 90, 90 g/h; month's fresh best is 300 W.
        for day, (grams, decoupling, after) in enumerate(
                [(30, 8.0, 240), (40, 7.0, 246), (50, 6.5, 252), (60, 6.0, 258),
                 (70, 4.0, 270), (80, 3.5, 276), (90, 3.0, 282), (90, 2.5, 288)], start=1):
            self.ride(day, carbs=grams * 2, saved=efforts(after=after, decoupling=decoupling))
        result = self.fade()
        self.assertEqual(result['decoupling'], {
            'status': 'shown', 'rides': 8, 'needed_per_side': 4, 'split_g_per_hour': 70,
            'more': {'rides': 4, 'average': 3.2}, 'less': {'rides': 4, 'average': 6.9}, 'left_out': []})
        self.assertEqual((result['retention']['more'], result['retention']['less']),
                         ({'rides': 4, 'average': 93}, {'rides': 4, 'average': 83}))
        self.assertFalse(result['confirmed'])
        self.assertIn('4 rides on each side', result['how'])

    def test_rides_before_the_retention_months_are_left_out(self):
        self.ride(400, carbs=100, saved=efforts(after=270, decoupling=4))
        self.assertEqual(self.fade()['considered'], 0)


@patch('django.utils.timezone.now', return_value=NOW)
class FuelingFadeReplyTests(TestCase):
    def test_the_performance_reply_carries_the_comparison(self, _now):
        user = get_user_model().objects.create_user('fuel-reply')
        athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=NOW)
        Activity.objects.create(athlete=athlete, name='Long ride', started_at=NOW - timedelta(days=2),
                                duration_seconds=TWO_HOURS, carbs_g=120, avg_power=200, avg_power_source='measured',
                                avg_hr=140, best_efforts=efforts(after=270, decoupling=4))
        self.client.force_login(user)
        reply = self.client.get('/api/performance/').json()['fueling_fade']
        self.assertEqual([(r['name'], r['carbs_per_hour']) for r in reply['rides']], [('Long ride', 60)])
        self.assertEqual(reply['decoupling']['status'], 'too_few')
