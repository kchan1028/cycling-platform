"""The opt-in weekly summary: made on Sunday evening in the rider's time zone, at most once a week, shown on Today
and/or emailed with a link that turns the emails off."""
from datetime import date, datetime, timedelta, timezone
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from training.models import Activity, Athlete, DailyCheckIn, PerformanceGoal, WeeklySummary, Workout
from training.services import weekly_summary
from training.services.coaching.persist import week_start_for

WEEK = date(2026, 12, 14)                                       # Monday
SUNDAY_EVENING = datetime(2026, 12, 21, 1, tzinfo=timezone.utc)  # Sunday 20 Dec, 20:00 in New York
SUNDAY_AFTERNOON = datetime(2026, 12, 20, 22, tzinfo=timezone.utc)  # 17:00 in New York
URL = '/api/weekly-summary/'


def efforts(**watts):
    return {'power': {str(seconds): {'value': value, 'offset_seconds': 0} for seconds, value in watts.items()}}


@override_settings(FRONTEND_URL='https://app.test', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class WeeklySummaryTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', email='rider@example.test')
        self.rider = Athlete.objects.create(user=user, name='Rider', ftp=250, timezone='America/New_York',
                                            email_verified_at=SUNDAY_EVENING, health_data_consent_at=SUNDAY_EVENING,
                                            weekly_summary_email=True)

    def workout(self, day, name, minutes=60, intensity=.6, **fields):
        return Workout.objects.create(athlete=self.rider, scheduled_date=day, name=name, workout_type='Endurance',
                                      duration_minutes=minutes, target_intensity=intensity, **fields)

    def ride(self, started, watts, seconds=3600):
        return Activity.objects.create(athlete=self.rider, name='Ride', started_at=started, duration_seconds=seconds,
                                       distance_km=30, avg_power=200, normalized_power=210, training_load=70,
                                       best_efforts=efforts(**{'300': watts}))

    def plan_week(self):
        self.ride(datetime(2026, 12, 1, 16, tzinfo=timezone.utc), 300)
        done = self.ride(datetime(2026, 12, 15, 16, tzinfo=timezone.utc), 320)
        self.workout(date(2026, 12, 15), 'VO2 5x4', intensity=.95, completed_activity=done)
        self.workout(date(2026, 12, 16), 'Easy spin')
        self.workout(date(2026, 12, 19), 'Long endurance', minutes=180)
        self.workout(date(2026, 12, 22), 'Threshold 3x12', minutes=75, intensity=.92)
        self.workout(date(2026, 12, 23), 'Next week draft', intensity=.95, is_draft=True)
        return done

    def test_made_once_on_sunday_evening_and_emailed_answer_first(self):
        done = self.plan_week()
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_AFTERNOON))
        self.assertTrue(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertEqual(len(mail.outbox), 1)
        body = mail.outbox[0].body
        self.assertEqual(mail.outbox[0].subject, 'Your week: 1h 00m ridden | SurgeIQ Lab')
        self.assertTrue(body.startswith('Your week, Mon 14 Dec to Sun 20 Dec\n\nYou rode 1h 00m of 5h 00m planned'))
        self.assertIn(f'- Done: VO2 5x4 (Tue 15 Dec) https://app.test/activities/{done.pk}', body)
        self.assertIn('- Missed: Long endurance (Sat 19 Dec)', body)
        self.assertNotIn('Easy spin', body)
        self.assertIn('- 5 min: 320 W (was 300 W)', body)
        self.assertIn('- Tue 22 Dec: Threshold 3x12 (1h 15m)', body)
        self.assertNotIn('Next week draft', body)
        self.assertIn('for a training load of 70 of 234.\nFitness went from', body)
        self.assertIn('https://app.test/weekly-summary/off?token=', body)
        summary = WeeklySummary.objects.get()
        self.assertEqual((summary.week_start, summary.emailed), (WEEK, True))
        self.assertEqual(summary.content['planned_minutes'], 300)

    def test_no_best_is_claimed_while_an_earlier_strava_ride_is_unanalysed(self):
        self.plan_week()
        Activity.objects.create(athlete=self.rider, name='Old', started_at=datetime(2026, 11, 1, 16, tzinfo=timezone.utc),
                                duration_seconds=3600, source='strava', strava_id=99)
        weekly_summary.send(self.rider, SUNDAY_EVENING)
        self.assertEqual(WeeklySummary.objects.get().content['new_bests'], [])
        self.assertNotIn('New bests\n', mail.outbox[0].body)
        self.assertIn("analysed for power (1 to go)", mail.outbox[0].body)

    def test_goal_progress_is_included(self):
        PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=280, target_date=date(2027, 6, 1))
        weekly_summary.send(self.rider, SUNDAY_EVENING)
        goal = WeeklySummary.objects.get().content['goal']
        self.assertEqual((goal['metric'], goal['target'], goal['target_date']), ('ftp', 280, '2027-06-01'))
        self.assertIn('Goal: FTP 280 W by Tue 1 Jun', mail.outbox[0].body)

    def test_best_power_goal_is_named_with_its_duration_and_unit(self):
        PerformanceGoal.objects.create(athlete=self.rider, metric='w300', target=5.2, target_date=date(2027, 6, 1))
        weekly_summary.send(self.rider, SUNDAY_EVENING)
        self.assertIn('Goal: Best 5 min W/kg 5.2 W/kg by Tue 1 Jun', mail.outbox[0].body)

    def test_nothing_during_an_illness_pause_or_without_consent_or_a_way_to_get_it(self):
        DailyCheckIn.objects.create(athlete=self.rider, date=date(2026, 12, 18), status='injured')
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_EVENING))
        DailyCheckIn.objects.all().delete()
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_EVENING))
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=SUNDAY_EVENING, email_verified_at=None)
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertFalse(WeeklySummary.objects.exists())
        self.assertEqual(mail.outbox, [])

    def test_today_only_makes_the_summary_without_an_email_and_shows_it(self):
        Athlete.objects.filter(pk=self.rider.pk).update(weekly_summary_email=False, weekly_summary_today=True)
        self.assertTrue(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertEqual(mail.outbox, [])
        self.assertFalse(WeeklySummary.objects.get().emailed)
        self.assertEqual(weekly_summary.latest(self.rider, date(2026, 12, 27)).week_start, WEEK)
        self.assertIsNone(weekly_summary.latest(self.rider, date(2026, 12, 28)))

    def test_email_link_turns_the_email_off_signed_out(self):
        client = APIClient(enforce_csrf_checks=False)
        self.assertEqual(client.post(URL + 'off/', {'token': 'forged'}, format='json').status_code, 400)
        self.assertEqual(client.post(URL + 'off/', [], format='json').status_code, 400)
        token = weekly_summary.turn_off_token(self.rider)
        self.assertEqual(client.post(URL + 'off/', {'token': token}, format='json').status_code, 200)
        self.rider.refresh_from_db()
        self.assertFalse(self.rider.weekly_summary_email)

    def test_settings_and_latest_for_today(self):
        client = APIClient()
        client.force_authenticate(self.rider.user)
        self.assertEqual(client.patch('/api/notifications/', {'summary_today': 'yes'}, format='json').status_code, 400)
        reply = client.patch('/api/notifications/', {'summary_today': True}, format='json').json()
        self.assertEqual((reply['summary_today'], reply['summary_email']), (True, True))
        self.assertIsNone(client.get(URL).json()['latest'])
        WeeklySummary.objects.create(athlete=self.rider, week_start=WEEK - timedelta(days=7), content={'old': True})
        WeeklySummary.objects.create(athlete=self.rider, week_start=WEEK, content={'last': True})
        # Monday 21 Dec, 03:00 in New York: the week of the 14th is last week's.
        clock = patch('training.views.weekly_summary.timezone')
        clock.start().now.return_value = datetime(2026, 12, 21, 8, tzinfo=timezone.utc)
        self.addCleanup(clock.stop)
        self.assertEqual(client.get(URL).json()['latest'], {'last': True})
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.assertIsNone(client.get(URL).json()['latest'])
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=SUNDAY_EVENING)
        client.patch('/api/notifications/', {'summary_today': False}, format='json')
        self.assertIsNone(client.get(URL).json()['latest'])

    def test_a_failed_email_is_not_retried_or_recorded_as_sent(self):
        with patch('training.services.weekly_summary.send_mail', return_value=0):
            with self.assertRaises(RuntimeError):
                weekly_summary.send(self.rider, SUNDAY_EVENING)
        self.assertFalse(WeeklySummary.objects.get().emailed)
        self.assertFalse(weekly_summary.send(self.rider, SUNDAY_EVENING))

    def test_command_dry_run_then_execute(self):
        out = StringIO()
        call_command('send_weekly_summaries', stdout=out)
        self.assertIn('opted-in riders (dry run)', out.getvalue())
        Athlete.objects.filter(pk=self.rider.pk).update(email_verified_at=None)
        self.rider.refresh_from_db()
        self.assertIsNone(weekly_summary.due(self.rider, SUNDAY_EVENING))
        self.assertFalse(WeeklySummary.objects.exists())
