from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Athlete, CoachAthlete, DailyCheckIn
from training.services.challenges import athlete_today
from training.services.check_in_flags import check_in_flags

TODAY = date(2027, 3, 15)


class CheckInFlagTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('flag-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())

    def log(self, days_ago, **fields):
        DailyCheckIn.objects.create(athlete=self.athlete, date=TODAY - timedelta(days=days_ago), **fields)

    def usual(self, **fields):
        for days_ago in range(8, 18, 2):  # five check-ins, all in the baseline window
            self.log(days_ago, **fields)

    def kinds(self):
        return [flag['kind'] for flag in check_in_flags(self.athlete, TODAY)]

    def test_no_check_ins_means_no_flags(self):
        self.assertEqual(self.kinds(), [])

    def test_resting_hr_and_hrv_are_flagged_against_the_riders_usual_level(self):
        self.usual(resting_hr=48, hrv_ms=80)
        for days_ago in (0, 1, 3):
            self.log(days_ago, resting_hr=54, hrv_ms=66)
        flags = check_in_flags(self.athlete, TODAY)
        self.assertEqual([flag['kind'] for flag in flags], ['resting_hr', 'hrv'])
        self.assertEqual(flags[0]['message'], 'Resting heart rate 54, 54, 54 bpm on the last 3 readings, against a usual 48 bpm.')
        self.assertEqual(flags[1]['message'], 'HRV 66, 66, 66 ms on the last 3 readings, against a usual 80 ms.')

    def test_one_normal_reading_or_a_small_change_is_not_sustained(self):
        self.usual(resting_hr=48, hrv_ms=80)
        self.log(0, resting_hr=54, hrv_ms=66)
        self.log(1, resting_hr=49, hrv_ms=79)  # back to usual
        self.log(2, resting_hr=54, hrv_ms=66)
        self.assertEqual(self.kinds(), [])
        DailyCheckIn.objects.filter(date__gte=TODAY - timedelta(days=2)).update(resting_hr=52, hrv_ms=70)  # +4 bpm, -12.5%
        self.assertEqual(self.kinds(), [])

    def test_a_check_in_without_the_reading_is_skipped_for_that_measure(self):
        self.usual(resting_hr=48)
        self.log(0, sleep_hours=7)   # no heart rate today
        for days_ago in (1, 2, 3):
            self.log(days_ago, resting_hr=55)
        flags = check_in_flags(self.athlete, TODAY)
        self.assertEqual(flags[0]['message'], 'Resting heart rate 55, 55, 55 bpm on the last 3 readings, against a usual 48 bpm.')

    def test_without_a_usual_level_heart_rate_is_not_flagged(self):
        for days_ago in (8, 10, 12, 14):  # only four baseline check-ins
            self.log(days_ago, resting_hr=48)
        for days_ago in (0, 1, 2):
            self.log(days_ago, resting_hr=60)
        self.assertEqual(self.kinds(), [])

    def test_old_check_ins_are_not_recent(self):
        self.usual(resting_hr=48)
        for days_ago in (5, 6, 7):  # outside the last five days
            self.log(days_ago, resting_hr=60, sleep_hours=4)
        self.assertEqual(self.kinds(), [])

    def test_short_sleep_and_high_soreness(self):
        for days_ago in (0, 1, 2):
            self.log(days_ago, sleep_hours=5.5, soreness=4)
        self.assertEqual(self.kinds(), ['sleep', 'soreness'])

    def test_a_recent_sick_or_injured_check_in_is_flagged_at_once(self):
        self.log(1, status='injured')
        flags = check_in_flags(self.athlete, TODAY)
        self.assertEqual(flags, [{'kind': 'injured', 'message': f'Marked injured on {(TODAY - timedelta(days=1)).isoformat()}.'}])
        self.log(0, status='well')
        self.assertEqual(self.kinds(), [])  # the latest check-in says they are well again


class RosterCheckInFlagTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        coach_user = users.create_user('flag-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        self.athlete = Athlete.objects.create(user=users.create_user('flag-athlete'), name='Athlete',
                                              health_data_consent_at=timezone.now())
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach_user)

    def flags(self):
        return self.client.get('/api/coach/roster/').json()['athletes'][0]['check_in_flags']

    def test_the_roster_shows_flags_only_with_the_athletes_consent(self):
        DailyCheckIn.objects.create(athlete=self.athlete, date=athlete_today(self.athlete), status='sick')
        self.assertEqual([flag['kind'] for flag in self.flags()], ['sick'])
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.flags(), [])
