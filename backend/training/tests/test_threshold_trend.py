from datetime import date, datetime, time, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete, Event, PerformanceGoal
from training.services.season_analysis import FIT_DURATIONS
from training.services.threshold_trend import wkg_change

NOW = datetime(2026, 6, 10, 18, tzinfo=timezone.utc)


def at(day):
    return datetime.combine(day, time(12), timezone.utc)


def efforts(cp, w_prime):
    return {'power': {str(t): {'value': cp + w_prime / t} for t in FIT_DURATIONS}}


@patch('training.views.season_analysis.timezone.now', return_value=NOW)
class ThresholdTrendTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('trend-rider')
        user.date_joined = at(date(2025, 1, 1))
        user.save()
        self.rider = Athlete.objects.create(user=user, name='Rider', timezone='UTC', performance_data_confirmed=True,
                                            health_data_consent_at=NOW)
        self.rider.settings_history.all().delete()
        for field, value, effective in (('ftp', 250, None), ('ftp', 265, date(2026, 3, 4)), ('ftp', 265, date(2026, 4, 1)),
                                        ('weight_kg', 70, None), ('weight_kg', 68, date(2026, 5, 2))):
            AthleteSetting.objects.create(athlete=self.rider, field=field, value=value, effective_at=effective and at(effective))
        self.client.force_login(user)

    def ride(self, day, cp, w_prime):
        Activity.objects.create(athlete=self.rider, started_at=at(day), duration_seconds=3600, best_efforts=efforts(cp, w_prime))

    def trend(self, path='/api/performance/analysis/'):
        return self.client.get(path).json()['threshold_trend']

    def test_months_carry_fits_set_ftp_and_wkg_and_leave_gaps_with_their_status(self, _now):
        self.ride(date(2026, 5, 20), 280, 20000)
        months = {month['date']: month for month in self.trend()['months']}
        self.assertEqual(len(months), 12)
        today = months['2026-06-10']
        self.assertEqual((today['status'], today['cp_watts'], today['w_prime_joules']), ('estimated', 280, 20000))
        self.assertEqual((today['ftp'], today['wkg']), (265, 3.9))
        # Months before the ride have no fit: a labelled gap, not a zero.
        july = months['2025-07-31']
        self.assertEqual((july['status'], july['efforts'], july['cp_watts']), ('insufficient_efforts', 0, None))
        self.assertEqual((july['ftp'], july['wkg']), (250, 3.57))

    def test_an_accepted_test_stands_for_the_months_it_falls_in(self, _now):
        self.rider.tested_power_model = {'tested_at': at(date(2026, 4, 10)).isoformat(), 'tested_on': '2026-04-10',
                                         'cp_watts': 275, 'w_prime_joules': 19000}
        self.rider.save()
        months = {month['date']: month for month in self.trend()['months']}
        self.assertEqual((months['2026-04-30']['status'], months['2026-04-30']['cp_watts']), ('tested', 275))
        self.assertEqual(months['2026-03-31']['status'], 'insufficient_efforts')

    def test_ftp_changes_are_the_dated_settings_and_skip_repeats(self, _now):
        self.assertEqual(self.trend()['ftp_changes'], [{'date': '2026-03-04', 'from': 250, 'to': 265}])
        self.rider.performance_data_confirmed = False
        self.rider.save()
        trend = self.trend()
        self.assertEqual(trend['ftp_changes'], [])
        self.assertTrue(all(month['ftp'] is None and month['wkg'] is None for month in trend['months']))
        self.assertIsNone(trend['wkg_change'])

    def test_wkg_change_says_whether_watts_or_weight_moved_it(self, _now):
        change = self.trend()['wkg_change']
        # 250/70 -> 265/68: 0.21 from watts, 0.11 from weight.
        self.assertEqual((change['since'], change['from'], change['to']), ('2025-07-31', 3.57, 3.9))
        self.assertEqual((change['watts_part'], change['weight_part'], change['driver']), (0.21, 0.11, 'both'))

    def test_wkg_driver_rules(self, _now):
        def month(ftp, weight):
            return {'date': 'd', 'wkg': round(ftp / weight, 2), '_ftp': ftp, '_wkg': ftp / weight}
        self.assertEqual(wkg_change([month(250, 70), month(280, 70)])['driver'], 'watts')
        self.assertEqual(wkg_change([month(250, 70), month(250, 65)])['driver'], 'weight')
        self.assertEqual(wkg_change([month(250, 70), month(251, 70)])['driver'], 'steady')
        # Watts up, but weight up more: weight explains the fall.
        self.assertEqual(wkg_change([month(250, 70), month(255, 75)])['driver'], 'weight')
        self.assertIsNone(wkg_change([month(250, 70)]))
        # Exactly 0.05 W/kg (3.00 to 3.05) is a change, not steady.
        self.assertEqual(wkg_change([month(183, 61), month(183, 60)])['driver'], 'weight')

    def test_marks_the_next_a_race_and_the_goal(self, _now):
        self.assertIsNone(self.trend()['a_race'])
        self.assertIsNone(self.trend()['goal'])
        Event.objects.create(athlete=self.rider, created_by=self.rider, event_type='race', priority='A', title='Gran Fondo', event_date=date(2026, 8, 1))
        Event.objects.create(athlete=self.rider, created_by=self.rider, event_type='race', priority='A', title='Past race', event_date=date(2026, 5, 1))
        PerformanceGoal.objects.create(athlete=self.rider, metric='wkg', target=4.1, target_date=date(2026, 9, 30))
        trend = self.trend()
        self.assertEqual(trend['a_race'], {'date': '2026-08-01', 'title': 'Gran Fondo'})
        self.assertEqual(trend['goal'], {'metric': 'wkg', 'target': 4.1, 'target_date': '2026-09-30'})

    def test_coach_sees_it_only_with_an_active_link_and_consent(self, _now):
        own = self.trend()
        coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('trend-coach'))
        path = f'/api/coach/athletes/{self.rider.pk}/analysis/'
        self.client.force_login(coach.user)
        self.assertEqual(self.client.get(path).status_code, 404)
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.assertEqual(self.trend(path), own)
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)
