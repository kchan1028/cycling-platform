"""Recovery trends: 12 weeks of check-ins against the rider's usual level, beside load and form, with flag days."""
from datetime import datetime, time, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn
from training.services.check_in_flags import check_in_flags, flag_starts
from training.services.recovery import RECOVERY_DAYS, recovery_trends
from training.services.season_analysis import rider_zone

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

    def ride(self, days_ago, hours=3, **fields):
        return Activity.objects.create(**{
            'athlete': self.rider, 'started_at': NOW - timedelta(days=days_ago, hours=hours), 'duration_seconds': 3600,
            'avg_power': 200, 'avg_power_source': 'measured', 'training_load': 50, **fields})

    def test_weight_and_w_per_kg_on_the_days_it_was_logged(self):
        self.log(3, weight_kg='70')
        self.log(2, resting_hr=50)
        self.assertEqual((self.day(recovery_trends(self.rider, NOW), 3)['weight_kg'],
                          self.day(recovery_trends(self.rider, NOW), 3)['w_per_kg']), (70, None))   # FTP not confirmed
        Athlete.objects.filter(pk=self.rider.pk).update(performance_data_confirmed=True)
        self.rider.refresh_from_db()
        self.rider.settings_history.filter(field='ftp').delete()
        for value, effective_at in ((210, None), (280, NOW - timedelta(days=1))):
            self.rider.settings_history.create(field='ftp', value=value, effective_at=effective_at)
        self.log(0, weight_kg='70')
        result = recovery_trends(self.rider, NOW)
        self.assertEqual([self.day(result, ago)['w_per_kg'] for ago in (3, 2, 0)], [3.0, None, 4.0])
        self.assertIsNone(self.day(result, 2)['weight_kg'])
        # An FTP that starts at the next midnight, or later today, isn't used yet.
        midnight = datetime.combine(TODAY - timedelta(days=2), time.min, rider_zone(self.rider))
        for effective_at in (midnight, NOW + timedelta(minutes=5)):
            self.rider.settings_history.create(field='ftp', value=350, effective_at=effective_at)
        result = recovery_trends(self.rider, NOW)
        self.assertEqual([self.day(result, ago)['w_per_kg'] for ago in (3, 0)], [3.0, 4.0])

    def test_weekly_work_counts_each_ride_with_measured_power_once(self):
        self.ride(1)                                                    # 720 kJ
        self.ride(2, avg_power_source='estimated')                      # not measured
        kept = self.ride(3, avg_power=None, source='strava')
        self.ride(3, avg_power=100, source='fit', avg_power_source='unknown', duplicate_of=kept)   # its FIT copy: 360 kJ
        self.ride(4)
        self.ride(4, avg_power=199)                                     # the same ride, imported twice
        self.ride(15, avg_power=None)
        weeks = recovery_trends(self.rider, NOW)['weeks']
        self.assertEqual(len(weeks), 12)
        self.assertEqual(weeks[-1], {'date': (TODAY - timedelta(days=6)).isoformat(), 'end': TODAY.isoformat(),
                                     'work_kj': 1800, 'rides': 4, 'without_power': 1})
        self.assertEqual([week['work_kj'] for week in weeks[-4:-1]], [None, None, 0])   # before the first ride, no power, no ride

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
