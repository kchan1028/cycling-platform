"""RPE drift: session RPE against Intensity Factor, and when the same intensity is rated clearly harder."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete
from training.services import analysis_rules as rules
from training.services.rpe_drift import band_of, rpe_drift
from training.services.season_analysis import rider_zone

NOW = datetime(2026, 5, 3, 19, tzinfo=timezone.utc)


class RpeDriftTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', ftp=250, performance_data_confirmed=True, health_data_consent_at=NOW,
            user=get_user_model().objects.create_user('rider'),
        )
        self.coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))

    def ride(self, days_ago, rpe, normalized=175, **fields):
        return Activity.objects.create(athlete=self.rider, started_at=NOW - timedelta(days=days_ago, hours=2),
                                       duration_seconds=3600, rpe=rpe, normalized_power=normalized, **fields)

    def drift(self, ride_type='all'):
        zone = rider_zone(self.rider)
        return rpe_drift(self.rider, NOW.astimezone(zone).date(), NOW, zone, ride_type)

    def steady(self, band='steady'):
        return next(c for c in self.drift()['comparisons'] if c['band'] == band)

    def test_bands_follow_the_rule_edges(self):
        self.assertEqual(rules.RPE_DRIFT_IF_EDGES, (0.65, 0.80, 0.95))
        self.assertEqual([band_of(value) for value in (0.5, 0.65, 0.79, 0.80, 0.95, 1.2)],
                         ['easy', 'steady', 'steady', 'hard', 'very_hard', 'very_hard'])

    def test_same_intensity_rated_clearly_harder_is_flagged(self):
        for days_ago in (30, 40, 50):
            self.ride(days_ago, rpe=4)  # 175 / 250 = 0.70: steady
        for days_ago in (2, 9, 16):
            self.ride(days_ago, rpe=6)
        result = self.steady()
        self.assertEqual((result['status'], result['change']), ('harder', 2.0))
        self.assertEqual((result['recent_rides'], result['baseline_rides']), (3, 3))
        self.assertEqual((result['recent_if'], result['baseline_if']), (0.7, 0.7))
        rides = self.drift()['rides']
        self.assertEqual([r['intensity_factor'] for r in rides], [0.7] * 6)
        # The line is the band's average over the 21 days up to each ride: the ride 16 days ago shares its window
        # with the one 30 days ago.
        self.assertEqual([r['rolling_rpe'] for r in rides], [4, 4, 4, 5, 6, 6])

    def test_small_rise_harder_rides_and_too_few_are_not_flagged(self):
        for days_ago in (30, 40, 50):
            self.ride(days_ago, rpe=5)
        for days_ago, rpe in ((2, 6), (9, 6), (16, 5)):
            self.ride(days_ago, rpe=rpe)
        self.assertEqual((self.steady()['status'], self.steady()['change']), ('same', 0.7))
        Activity.objects.all().delete()
        for days_ago in (30, 40, 50):
            self.ride(days_ago, rpe=4, normalized=165)  # 0.66
        for days_ago in (2, 9, 16):
            self.ride(days_ago, rpe=7, normalized=195)  # 0.78: same band, but a harder ride
        self.assertEqual(self.steady()['status'], 'harder_rides')
        Activity.objects.all().delete()
        for days_ago in (2, 9, 16):
            self.ride(days_ago, rpe=8)
        self.ride(30, rpe=4)
        self.ride(40, rpe=4)
        self.ride(70, rpe=4)  # before the 42-day comparison window
        self.assertEqual(self.steady()['status'], 'too_few')
        Activity.objects.all().delete()
        for days_ago in (30, 40, 50):
            self.ride(days_ago, rpe=4)
        self.ride(2, rpe=8)
        self.ride(9, rpe=8)
        self.assertEqual(self.steady()['status'], 'too_few')

    def test_rides_without_rpe_power_or_confirmed_ftp_are_counted_with_reasons(self):
        self.ride(1, rpe=5)
        self.ride(2, rpe=None)
        self.ride(3, rpe=6, normalized=None)
        self.ride(4, rpe=6, avg_power_source=Activity.PowerSource.ESTIMATED)
        self.ride(5, rpe=6, sport_type='Run')
        self.ride(200, rpe=6)  # older than the chart
        result = self.drift()
        self.assertEqual(result['considered'], 4)
        self.assertEqual(len(result['rides']), 1)
        self.assertEqual(result['left_out'], [{'reason': 'no_rpe', 'count': 1}, {'reason': 'no_power', 'count': 1},
                                              {'reason': 'estimated_power', 'count': 1}])
        self.rider.performance_data_confirmed = False
        self.rider.save()
        self.assertEqual(self.drift()['left_out'][-1], {'reason': 'no_ftp', 'count': 1})
        self.assertFalse(self.drift()['rides'])

    def test_intensity_uses_the_ftp_in_force_that_day(self):
        AthleteSetting.objects.filter(athlete=self.rider).delete()
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=200, effective_at=None)
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=250, effective_at=NOW - timedelta(days=10))
        self.ride(20, rpe=5)
        self.ride(2, rpe=5)
        self.assertEqual([r['intensity_factor'] for r in self.drift()['rides']], [0.88, 0.7])
        self.assertEqual([r['band'] for r in self.drift()['rides']], ['hard', 'steady'])

    def test_how_and_confirmation_come_from_the_rules(self):
        result = self.drift()
        self.assertIs(result['rule_confirmed'], False)
        self.assertEqual((result['window_days'], result['baseline_days'], result['rise'], result['min_rides']),
                         (21, 42, 1.0, 3))
        self.assertIn('steady 0.65 to 0.80', result['how'])
        self.assertIn('last 21 days is compared with the 42 days before', result['how'])

    @patch('training.views.rpe_drift.timezone.now', return_value=NOW)
    def test_coach_sees_it_only_with_an_active_link_and_consent(self, _now):
        self.ride(2, rpe=6)
        self.client.force_login(self.rider.user)
        own = self.client.get('/api/performance/rpe-drift/').json()
        self.assertEqual(len(own['rides']), 1)
        self.assertEqual(self.client.get('/api/performance/rpe-drift/', {'ride_type': 'indoor'}).json()['rides'], [])
        self.assertEqual(self.client.get('/api/performance/rpe-drift/', {'ride_type': 'gravel'}).status_code, 400)
        path = f'/api/coach/athletes/{self.rider.pk}/rpe-drift/'
        self.assertEqual(self.client.get(path).status_code, 403)

        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json(), own)

        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)

    def test_boundaries_are_judged_unrounded_and_the_line_follows_ride_order(self):
        # 5.25 against 4.29 is a rise of 0.96: it rounds to 1.0 for display but isn't clearly harder.
        for days_ago, rpe in ((30, 4), (31, 4), (32, 4), (33, 4), (34, 5), (35, 5), (36, 4)):
            self.ride(days_ago, rpe=rpe)
        for days_ago, rpe in ((2, 5), (3, 5), (4, 5), (5, 6)):
            self.ride(days_ago, rpe=rpe)
        self.assertEqual((self.steady()['status'], self.steady()['change']), ('same', 1.0))
        Activity.objects.all().delete()
        # Recent rides exactly 0.03 higher in Intensity Factor (0.73 against 0.70) are still the same intensity.
        for days_ago in (30, 40, 50):
            self.ride(days_ago, rpe=4, normalized=175)
        for days_ago in (2, 9, 16):
            self.ride(days_ago, rpe=6, normalized=182.5)
        self.assertEqual(self.steady()['status'], 'harder')
        Activity.objects.all().delete()
        first = self.ride(1, rpe=3)
        Activity.objects.create(athlete=self.rider, started_at=first.started_at + timedelta(hours=1),
                                duration_seconds=3600, rpe=9, normalized_power=175)
        self.assertEqual([r['rolling_rpe'] for r in self.drift()['rides']], [3, 6])

    def test_the_first_rides_on_the_chart_take_their_line_from_rides_before_it(self):
        self.ride(185, rpe=4)  # before the 182-day chart, inside the first ride's 21-day window
        self.ride(180, rpe=8)
        result = self.drift()
        self.assertEqual([(r['rpe'], r['rolling_rpe']) for r in result['rides']], [(8, 6)])
        self.assertEqual(result['considered'], 1)

    def test_a_ride_is_banded_on_the_intensity_factor_it_shows(self):
        self.ride(1, rpe=5, normalized=162)  # 162 / 250 = 0.648, shown as 0.65
        self.assertEqual([(r['intensity_factor'], r['band']) for r in self.drift()['rides']], [(0.65, 'steady')])

