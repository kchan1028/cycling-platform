"""Variability Index over time: which rides count, races apart, and the latest rides against the earlier ones."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete
from training.services.season_analysis import rider_zone
from training.services.variability import variability

NOW = datetime(2026, 5, 3, 19, tzinfo=timezone.utc)
PATH = '/api/performance/variability/'


class VariabilityTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', ftp=250, performance_data_confirmed=True, health_data_consent_at=NOW,
            user=get_user_model().objects.create_user('rider'),
        )

    def ride(self, days_ago, average=160, normalized=175, **fields):
        return Activity.objects.create(athlete=self.rider, started_at=NOW - timedelta(days=days_ago, hours=2),
                                       duration_seconds=3600, avg_power=average, normalized_power=normalized, **fields)

    def result(self, ride_type='all'):
        zone = rider_zone(self.rider)
        return variability(self.rider, NOW.astimezone(zone).date(), NOW, zone, ride_type)

    def test_rides_are_chosen_by_intensity_even_when_very_uneven(self):
        self.ride(9, average=100, normalized=175)  # 1.75: the steady-ride rule would leave it out
        self.ride(8, average=190, normalized=200)  # exactly 0.80 of FTP
        self.ride(7, average=130, normalized=137.5)  # exactly 0.55
        self.ride(6, average=190, normalized=201)
        self.ride(5, average=130, normalized=137)
        result = self.result()
        self.assertEqual([r['vi'] for r in result['rides']], [1.75, 1.05, 1.06])
        self.assertEqual(result['left_out'], [{'reason': 'hard', 'count': 1}, {'reason': 'easy', 'count': 1}])
        self.assertEqual(result['considered'], 5)

    def test_races_are_apart_at_any_intensity_and_never_compared(self):
        for days_ago in range(20, 40):
            self.ride(days_ago)
        self.ride(2, average=200, normalized=260, is_race=True)
        self.ride(1, average=150, normalized=165, is_race=True, is_indoor=True)
        result = self.result()
        self.assertEqual([(r['kind'], r['vi'], r['typical']) for r in result['rides'][-2:]],
                         [('race', 1.3, None), ('race', 1.1, None)])
        self.assertEqual(result['races'], {'rides': 2, 'typical': 1.2})
        self.assertEqual((result['settings']['outdoor']['rides'], result['settings']['outdoor']['status']), (20, 'same'))
        self.assertEqual(result['settings']['indoor']['rides'], 0)

    def test_latest_ten_against_the_earlier_rides(self):
        for days_ago in range(30, 40):
            self.ride(days_ago, average=160, normalized=176)  # 1.10
        for days_ago in range(1, 10):
            self.ride(days_ago, average=160, normalized=182.4)  # 1.14
        few = self.result()['settings']['outdoor']
        self.assertEqual((few['status'], few['rides'], few['typical'], few['recent']), ('too_few', 19, 1.1, None))
        self.ride(10, average=100, normalized=190)  # one very uneven ride doesn't move the median
        self.assertEqual(self.result()['settings']['outdoor'], {
            'rides': 20, 'typical': 1.12, 'status': 'less_even', 'recent': 1.14, 'before': 1.1, 'since': '2026-04-23'})
        self.assertEqual([r['typical'] for r in self.result()['rides']][8:10], [None, 1.1])

    def test_medians_are_taken_before_rounding(self):
        for days_ago in range(30, 40):
            self.ride(days_ago, average=1000, normalized=1080)
        for days_ago in range(1, 11):  # 1.104 and 1.114 show as 1.10 and 1.11, but their median is 1.109
            self.ride(days_ago, average=1000, normalized=1104 if days_ago % 2 else 1114)
        AthleteSetting.objects.filter(athlete=self.rider).delete()
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=1600, effective_at=None)
        outdoor = self.result()['settings']['outdoor']
        self.assertEqual((outdoor['recent'], outdoor['before'], outdoor['status']), (1.11, 1.08, 'less_even'))

    def test_a_smaller_difference_is_the_same_and_a_fall_is_more_even(self):
        for normalized, status in ((179.2, 'same'), (171.2, 'more_even')):  # 1.12 and 1.07 against 1.10
            Activity.objects.all().delete()
            for days_ago in range(30, 40):
                self.ride(days_ago, average=160, normalized=176)
            for days_ago in range(1, 11):
                self.ride(days_ago, average=160, normalized=normalized)
            self.assertEqual(self.result()['settings']['outdoor']['status'], status)

    def test_indoor_and_outdoor_are_compared_apart(self):
        self.ride(3)
        self.ride(2, average=170, is_indoor=True)
        self.ride(1, average=170, sport_type='VirtualRide')
        self.assertEqual([r['kind'] for r in self.result()['rides']], ['outdoor', 'indoor', 'indoor'])
        indoor = self.result('indoor')
        self.assertEqual((list(indoor['settings']), indoor['settings']['indoor']['rides']), (['indoor'], 2))

    def test_rides_without_usable_power_or_ftp_are_counted_with_the_reason(self):
        self.ride(1, average=None)
        self.ride(2, average=0)
        self.ride(3, avg_power_source=Activity.PowerSource.ESTIMATED)
        self.ride(4)
        self.ride(5, is_race=True)
        self.ride(6, sport_type='Run')
        self.ride(366)
        self.rider.performance_data_confirmed = False
        self.rider.save()
        result = self.result()
        self.assertEqual(result['left_out'], [{'reason': 'no_power', 'count': 2}, {'reason': 'estimated_power', 'count': 1},
                                              {'reason': 'no_ftp', 'count': 1}])
        self.assertEqual((result['considered'], [r['kind'] for r in result['rides']]), (5, ['race']))

    def test_intensity_uses_the_ftp_in_force_that_day(self):
        AthleteSetting.objects.filter(athlete=self.rider).delete()
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=200, effective_at=None)
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=250, effective_at=NOW - timedelta(days=10))
        self.ride(20)  # 175 / 200 = 0.88
        self.ride(2)  # 175 / 250 = 0.70
        result = self.result()
        self.assertEqual((len(result['rides']), result['left_out']), (1, [{'reason': 'hard', 'count': 1}]))

    def test_how_comes_from_the_rules(self):
        result = self.result()
        self.assertIs(result['rule_confirmed'], False)
        self.assertIn('55% to 80% of the FTP', result['how'])
        self.assertIn('median of the last 10 rides', result['how'])
        self.assertIn('0.03 or more', result['how'])

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_a_coach_sees_it_only_with_an_active_link_and_consent(self, _now):
        self.ride(2)
        self.client.force_login(self.rider.user)
        own = self.client.get(PATH).json()
        self.assertEqual(len(own['rides']), 1)
        self.assertEqual(self.client.get(PATH, {'ride_type': 'gravel'}).status_code, 400)
        path = f'/api/coach/athletes/{self.rider.pk}/variability/'
        self.assertEqual(self.client.get(path).status_code, 403)

        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))
        self.client.force_login(coach.user)
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json(), own)
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)
