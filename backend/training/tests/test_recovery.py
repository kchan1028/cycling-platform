"""Recovery trends: 12 weeks of check-ins against the rider's usual level, beside load and form, with flag days."""
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn
from training.services.check_in_flags import check_in_flags, flag_starts
from training.services.recovery import RECOVERY_DAYS, recovery_trends

NOW = datetime(2027, 3, 15, 19, tzinfo=timezone.utc)
TODAY = NOW.date()


class RecoveryTrendTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(name='Rider', health_data_consent_at=NOW,
                                            user=get_user_model().objects.create_user('rider'))
        self.coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))

    def log(self, days_ago, **fields):
        DailyCheckIn.objects.create(athlete=self.rider, date=TODAY - timedelta(days=days_ago), **fields)

    def day(self, result, days_ago):
        return next(d for d in result['days'] if d['date'] == (TODAY - timedelta(days=days_ago)).isoformat())

    def test_twelve_weeks_with_gaps_not_zeros(self):
        self.log(3, resting_hr=50, sleep_hours='7.5')
        result = recovery_trends(self.rider, NOW)
        self.assertEqual(len(result['days']), RECOVERY_DAYS)
        self.assertEqual(result['days'][-1]['date'], TODAY.isoformat())
        self.assertEqual(result['check_ins'], 1)
        logged = self.day(result, 3)
        self.assertEqual((logged['resting_hr'], logged['sleep_hours'], logged['hrv_ms']), (50, 7.5, None))
        gap = self.day(result, 2)
        self.assertFalse(gap['checked_in'])
        self.assertEqual([gap[m] for m in ('resting_hr', 'hrv_ms', 'sleep_hours', 'soreness', 'status')], [None] * 5)
        # No rides at all: no load or form either, rather than zeros.
        self.assertEqual((gap['load'], gap['form']), (None, None))

    def test_usual_level_and_flag_days_come_from_the_flag_rules(self):
        for days_ago in range(8, 18, 2):
            self.log(days_ago, resting_hr=48, hrv_ms=80)
        for days_ago in (0, 1, 3):
            self.log(days_ago, resting_hr=54, hrv_ms=66)
        result = recovery_trends(self.rider, NOW)
        today = self.day(result, 0)
        self.assertEqual(today['usual']['resting_hr'], 48)
        self.assertEqual(today['flag_line']['resting_hr'], 53)
        self.assertAlmostEqual(today['flag_line']['hrv_ms'], 68.0)
        self.assertEqual(today['flag_line']['sleep_hours'], 6)
        self.assertEqual(result['current_flags'], check_in_flags(self.rider, TODAY))
        raised = [(d['date'], flag) for d in result['days'] for flag in d['flags']]
        expected = [(day.isoformat(), flag) for day, flag in flag_starts(self.rider, TODAY - timedelta(days=RECOVERY_DAYS - 1), TODAY)]
        self.assertEqual(raised, expected)
        self.assertEqual([flag['kind'] for _, flag in raised], ['resting_hr', 'hrv'])
        self.assertEqual(raised[0][0], TODAY.isoformat())
        # Too few earlier check-ins on the first day of the chart: no usual level and no heart-rate flag line.
        self.assertIsNone(result['days'][0]['usual']['resting_hr'])
        self.assertIsNone(result['days'][0]['flag_line']['resting_hr'])

    def test_load_and_form_come_from_the_season_model(self):
        Activity.objects.create(athlete=self.rider, started_at=NOW - timedelta(days=2, hours=3), duration_seconds=3600,
                                training_load=80)
        result = recovery_trends(self.rider, NOW)
        self.assertEqual(self.day(result, 2)['load'], 80)
        self.assertEqual(self.day(result, 1)['load'], 0)
        self.assertLess(self.day(result, 0)['form'], 0)

    def test_flag_starts_reads_check_ins_once(self):
        for days_ago in range(0, 40):
            self.log(days_ago, resting_hr=48)
        with self.assertNumQueries(1):
            flag_starts(self.rider, TODAY - timedelta(days=30), TODAY)

    @patch('training.views.recovery.timezone.now', return_value=NOW)
    def test_rider_and_active_coach_see_it_only_with_consent(self, _now):
        self.log(1, resting_hr=50)
        own_path, coach_path = '/api/performance/recovery/', f'/api/coach/athletes/{self.rider.pk}/recovery/'
        self.client.force_login(self.rider.user)
        own = self.client.get(own_path).json()
        self.assertEqual(own['check_ins'], 1)
        self.assertEqual(self.client.get(coach_path).status_code, 403)

        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(coach_path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(coach_path).json(), own)

        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(coach_path).status_code, 403)
        self.client.force_login(self.rider.user)
        self.assertEqual(self.client.get(own_path).status_code, 403)
