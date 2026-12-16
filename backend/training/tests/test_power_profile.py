from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete

NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
PATH = '/api/performance/power-profile/'


def efforts(**watts_by_seconds):
    return {'power': {key.lstrip('s'): {'value': watts, 'offset_seconds': 0} for key, watts in watts_by_seconds.items()}}


@patch('django.utils.timezone.now', return_value=NOW)
class PowerProfileTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(name='Rider', ftp=280, weight_kg=70, performance_data_confirmed=True,
                                            health_data_consent_at=NOW, user=get_user_model().objects.create_user('rider'))
        self.coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))

    def ride(self, days_ago, name='Ride', **watts):
        return Activity.objects.create(athlete=self.rider, name=name, sport_type='Ride', duration_seconds=3600,
                                       started_at=NOW - timedelta(days=days_ago), best_efforts=efforts(**watts))

    def profile(self):
        self.client.force_login(self.rider.user)
        return self.client.get(PATH).json()

    def test_a_relative_sprint_strength_names_a_sprinter_profile_and_its_efforts(self, _now):
        sprint = self.ride(3, 'Town sign', s5=1400, s60=600)
        self.ride(10, 'Climb', s300=330, s1200=300)
        self.ride(20, 'Easy', s5=500)
        current = self.profile()['periods'][0]
        self.assertTrue(current['judged'])
        # 5 s is 4.67x the 20-minute best against an even 3.9x: above the rider's own average.
        self.assertEqual(current['relative'], {'5': 114, '60': 98, '300': 93, '1200': 95})
        self.assertEqual((current['strengths'], current['limiters'], current['type']), ([5], [], 'sprinter'))
        five = current['efforts'][0]
        self.assertEqual((five['ride_id'], five['ride'], five['watts'], five['w_kg']), (sprint.pk, 'Town sign', 1400, 20.0))
        self.assertEqual((current['rides'], current['rides_with_power']), (3, 3))

    def test_a_relative_sustained_strength_names_a_time_trial_profile_and_its_limiter(self, _now):
        self.ride(3, s5=900, s60=480)
        self.ride(5, s300=340, s1200=300)
        self.ride(8, s1200=250)
        current = self.profile()['periods'][0]
        self.assertEqual(current['relative'], {'5': 85, '60': 91, '300': 112, '1200': 111})
        self.assertEqual((current['strengths'], current['limiters'], current['type']), ([300, 1200], [5], 'time_trial'))

    def test_an_even_shape_is_an_all_rounder(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=1170, s60=585, s300=336, s1200=300)
        current = self.profile()['periods'][0]
        self.assertEqual((current['strengths'], current['limiters'], current['type']), ([], [], 'all_rounder'))

    def test_the_margin_uses_exact_values_not_rounded_ones(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=1326, s60=585, s300=336, s1200=300)
        current = self.profile()['periods'][0]
        # 5 s sits 9.7% above the average: shown as 110, but not a strength.
        self.assertEqual(current['relative']['5'], 110)
        self.assertEqual((current['strengths'], current['type']), ([], 'all_rounder'))

    def test_a_value_exactly_on_the_margin_counts(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=935, s60=394, s300=252, s1200=205)
        current = self.profile()['periods'][0]
        self.assertEqual((current['relative']['5'], current['strengths']), (110, [5]))

    def test_a_tie_between_sprint_and_sustained_strength_leans_neither_way(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=1170, s60=390, s300=320, s1200=300)
        current = self.profile()['periods'][0]
        self.assertEqual(current['relative']['5'], current['relative']['1200'])
        self.assertEqual(current['type'], 'all_rounder')
        self.assertIn(60, current['limiters'])

    def test_says_why_a_block_cant_be_judged_instead_of_guessing(self, _now):
        self.ride(3, s5=1000, s60=500, s300=330, s1200=300)
        self.ride(4, s5=900)
        data = self.profile()
        current = data['periods'][0]
        self.assertEqual((current['judged'], current['reason']), (False, 'few_rides'))
        self.assertNotIn('relative', current)
        self.assertEqual(len(current['efforts']), 4)   # the efforts are still shown

        self.ride(5, s5=950)
        self.ride(100, s5=1000, s60=500, s300=330)
        self.ride(110, s5=1000)
        self.ride(120, s5=1000)
        self.assertEqual(self.profile()['periods'][0]['judged'], True)
        older = self.profile()['periods'][1]
        self.assertEqual((older['judged'], older['reason']), (False, 'no_20_min'))
        self.assertEqual([period['rides'] for period in self.profile()['periods']], [3, 3, 0, 0])
        self.assertEqual(self.profile()['periods'][3]['reason'], 'few_rides')

    def test_the_season_is_split_into_90_day_blocks_and_future_rides_are_left_out(self, _now):
        for days in (100, 120, 150):
            self.ride(days, s5=900, s60=480, s300=340, s1200=300)
        self.ride(-5, s5=3000, s1200=600)   # a wrong device clock
        self.ride(400, s5=3000, s1200=600)  # older than the season shown
        periods = self.profile()['periods']
        self.assertEqual([p['judged'] for p in periods], [False, True, False, False])
        self.assertEqual(periods[1]['type'], 'time_trial')
        self.assertEqual((periods[0]['end'], periods[0]['start'], periods[1]['end']),
                         ('2026-12-16', '2026-09-17', '2026-09-17'))

    def test_w_kg_uses_the_weight_on_the_efforts_day(self, _now):
        AthleteSetting.objects.filter(athlete=self.rider, field='weight_kg').update(effective_at=NOW - timedelta(days=30))
        AthleteSetting.objects.create(athlete=self.rider, field='weight_kg', value=80, effective_at=NOW - timedelta(days=200))
        self.ride(40, s1200=320)
        self.ride(10, s1200=300)
        effort = self.profile()['periods'][0]['efforts'][0]
        self.assertEqual((effort['watts'], effort['weight_kg'], effort['w_kg']), (320, 80, 4.0))

    def test_coach_reads_it_only_with_an_active_link_and_consent(self, _now):
        for days in (1, 2, 3):
            self.ride(days, s5=1170, s60=585, s300=336, s1200=300)
        own = self.profile()
        path = f'/api/coach/athletes/{self.rider.pk}/power-profile/'
        self.assertEqual(self.client.get(path).status_code, 403)   # a rider isn't a coach

        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json(), own)
        self.assertEqual(self.client.post(path).status_code, 405)   # read-only

        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)
        link.status = 'ended'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).status_code, 404)

    def test_rejects_an_unknown_ride_type(self, _now):
        self.client.force_login(self.rider.user)
        self.assertEqual(self.client.get(PATH + '?ride_type=gravel').status_code, 400)
        self.assertEqual(self.client.get(PATH + '?ride_type=indoor').json()['periods'][0]['rides'], 0)
