from datetime import date, datetime, timedelta, timezone as dt_timezone
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn, Event, RideFeedback, Workout
from training.services import coach_email

TODAY = date(2027, 3, 15)
YESTERDAY = TODAY - timedelta(days=1)
NOW = datetime(2027, 3, 15, 6, 0, tzinfo=dt_timezone.utc)


@override_settings(FRONTEND_URL='https://app.test')
class CoachEmailTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach', email='coach@example.test'),
                                            name='Coach', role='coach', email_verified_at=timezone.now())
        self.rider = Athlete.objects.create(user=User.objects.create_user('rider'), name='Rider',
                                            health_data_consent_at=timezone.now())
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')

    def check_in(self, day, **fields):
        DailyCheckIn.objects.create(athlete=self.rider, date=day, **fields)

    def workout(self, **fields):
        fields = {'name': 'VO2 intervals', 'workout_type': 'Intervals', 'scheduled_date': YESTERDAY, **fields}
        return Workout.objects.create(athlete=self.rider, duration_minutes=75, **fields)

    def lines(self):
        return [line for _, items in coach_email.digest(self.coach, NOW) for line, _ in items]

    def test_nothing_to_act_on_sends_nothing(self):
        self.workout(target_intensity=0.6)  # an easy ride of the rider's own, missed
        self.assertFalse(coach_email.send(self.coach, NOW))
        self.assertEqual(mail.outbox, [])

    def test_missed_key_sessions_hard_or_assigned_by_this_coach(self):
        self.workout(target_intensity=0.95)
        self.workout(target_intensity=0.6, assigned_by=self.coach, name='Endurance')
        self.workout(target_intensity=0.95, is_draft=True, name='Draft')
        self.workout(target_intensity=0.95, status='completed', name='Done')
        self.workout(target_intensity=0.95, workout_type='Strength', name='Gym')
        self.assertEqual(self.lines(), ['Missed VO2 intervals (75 min) on 2027-03-14.',
                                        'Missed Endurance (75 min) on 2027-03-14.'])

    def test_a_pause_starting_and_ending(self):
        self.check_in(YESTERDAY - timedelta(days=1), status='well')
        self.check_in(YESTERDAY, status='sick')
        self.assertEqual(self.lines(), ['Marked sick on 2027-03-14: the plan is paused.'])
        DailyCheckIn.objects.all().delete()
        self.check_in(YESTERDAY - timedelta(days=3), status='sick')
        self.check_in(YESTERDAY - timedelta(days=2), status='sick')
        self.check_in(YESTERDAY, status='well')
        self.assertEqual(self.lines(), ['Back to well on 2027-03-14 after 2 days sick: a graded return starts.'])

    def test_only_flags_new_yesterday(self):
        for day in (YESTERDAY - timedelta(days=2), YESTERDAY - timedelta(days=1)):
            self.check_in(day, sleep_hours=5)
        self.assertEqual(self.lines(), [])
        self.check_in(YESTERDAY, sleep_hours=5)
        self.assertEqual(self.lines(), ["Under 6 hours' sleep on the last 3 readings."])

    def test_check_in_items_need_the_athletes_health_consent(self):
        self.rider.health_data_consent_at = None
        self.rider.save()
        self.check_in(YESTERDAY, status='sick')
        self.assertEqual(self.lines(), [])

    def test_race_results_saved_on_the_checked_days(self):
        race = Event.objects.create(created_by=self.rider, athlete=self.rider, event_type='race', title='Crit',
                                    event_date=YESTERDAY, result_position=3, result_field_size=40,
                                    result_note='Bridged late', result_recorded_at=NOW - timedelta(hours=10))
        self.assertEqual(self.lines(), ['Result for Crit: placed 3 of 40, Bridged late.'])
        race.result_recorded_at = NOW - timedelta(hours=3)  # saved this morning: tomorrow's email has it
        race.save()
        self.assertEqual(self.lines(), [])
        self.assertFalse(coach_email.send(self.coach, NOW))
        self.assertFalse(coach_email.send(self.coach, NOW + timedelta(hours=8)))  # an afternoon rerun: still nothing
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(days=1)))
        self.assertIn('Result for Crit', mail.outbox[0].body)

    def test_only_completed_days_and_replies_addressed_to_the_coach_are_included(self):
        other_coach = Athlete.objects.create(name='Other coach', role='coach')
        CoachAthlete.objects.create(coach=other_coach, athlete=self.rider, status='active')
        ride = Activity.objects.create(athlete=self.rider, name='Long ride', sport_type='Ride',
                                       started_at=NOW - timedelta(days=1), duration_seconds=3600)
        yesterday = NOW - timedelta(hours=10)
        with patch('django.utils.timezone.now', return_value=yesterday):
            RideFeedback.objects.create(activity=ride, coach=self.coach, body='Coach note')
            RideFeedback.objects.create(activity=ride, coach=other_coach, from_rider=True, body='Other coach reply')
            for reply in ('Private reply', 'More detail'):
                RideFeedback.objects.create(activity=ride, coach=self.coach, from_rider=True, body=reply)
        with patch('django.utils.timezone.now', return_value=NOW):
            RideFeedback.objects.create(activity=ride, coach=self.coach, from_rider=True, body='Next day reply')

        self.assertTrue(coach_email.send(self.coach, NOW))
        message = mail.outbox[0].body
        self.assertIn(f'2 new replies on a ride. https://app.test/coaching/{self.rider.id}/rides/{ride.id}', message)
        for text in ('Private reply', 'More detail', 'Other coach reply', 'Coach note', 'Next day reply'):
            self.assertNotIn(text, message)
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(days=1)))
        self.assertIn('New reply on a ride.', mail.outbox[1].body)

    def test_reply_links_to_the_coach_calendar_without_health_data_consent(self):
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        ride = Activity.objects.create(athlete=self.rider, name='Long ride', sport_type='Ride',
                                       started_at=NOW - timedelta(days=1), duration_seconds=3600)
        with patch('django.utils.timezone.now', return_value=NOW - timedelta(hours=10)):
            RideFeedback.objects.create(activity=ride, coach=self.coach, from_rider=True, body='A reply')
        self.assertEqual(coach_email.athlete_items(self.rider, self.coach, NOW),
                         [('New reply on a ride.', f'/coaching/{self.rider.id}')])

    def test_a_send_that_delivers_nothing_is_retried(self):
        self.workout(target_intensity=0.95)
        with patch('training.services.coach_email.send_mail', return_value=0):
            with self.assertRaises(RuntimeError):
                coach_email.send(self.coach, NOW)
        self.coach.refresh_from_db()
        self.assertIsNone(self.coach.coach_email_checked_at)
        self.assertTrue(coach_email.send(self.coach, NOW))

    def test_email_links_each_item_and_says_how_to_turn_it_off(self):
        self.workout(target_intensity=0.95)
        self.assertTrue(coach_email.send(self.coach, NOW))
        message = mail.outbox[0]
        self.assertEqual(message.to, ['coach@example.test'])
        self.assertEqual(message.subject, 'Your daily coaching digest | SurgeIQ Lab')
        self.assertIn(f'Rider\n- Missed VO2 intervals (75 min) on 2027-03-14. https://app.test/coaching/{self.rider.id}',
                      message.body)
        self.assertIn('Turn it off in Profile: https://app.test/profile', message.body)
        html, mime = message.alternatives[0]
        self.assertEqual(mime, 'text/html')
        self.assertIn('1 item to review', html)
        self.assertIn(f'href="https://app.test/coaching/{self.rider.id}"', html)
        self.assertIn('Open athlete calendar', html)
        self.assertIn('href="https://app.test/profile"', html)

    def test_html_escapes_athlete_names_and_alert_text(self):
        html = coach_email.html_body([
            ('Rider <A>', [('Result: <img src=x> & note', '/coaching/42/rides/10')]),
        ])
        self.assertNotIn('<img src=x>', html)
        self.assertIn('Rider &lt;A&gt;', html)
        self.assertIn('Result: &lt;img src=x&gt; &amp; note', html)
        self.assertIn('Open ride conversation', html)

    def test_sends_once_a_day_and_not_when_turned_off(self):
        self.workout(target_intensity=0.95)
        self.assertTrue(coach_email.send(self.coach, NOW))
        self.assertFalse(coach_email.send(self.coach, NOW + timedelta(hours=17)))  # a late retry, same day
        self.assertEqual(len(mail.outbox), 1)
        self.workout(target_intensity=0.95, scheduled_date=TODAY, name='Threshold')
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(hours=23)))  # the next morning
        self.assertEqual(len(mail.outbox), 2)
        mail.outbox.clear()
        Athlete.objects.filter(pk=self.coach.pk).update(coach_daily_email=False, coach_email_checked_at=None)
        self.assertFalse(coach_email.send(self.coach, NOW))
        self.assertEqual(mail.outbox, [])

    def test_a_missed_run_is_caught_up_but_not_further_than_catch_up_days(self):
        Athlete.objects.filter(pk=self.coach.pk).update(coach_email_checked_at=NOW - timedelta(days=2))
        self.coach.refresh_from_db()
        self.workout(target_intensity=0.95, scheduled_date=TODAY - timedelta(days=2), name='Sunday hills')
        self.workout(target_intensity=0.95)
        self.workout(target_intensity=0.95, scheduled_date=TODAY - timedelta(days=3), name='Already checked')
        self.assertEqual(self.lines(), ['Missed Sunday hills (75 min) on 2027-03-13.',
                                        'Missed VO2 intervals (75 min) on 2027-03-14.'])
        Athlete.objects.filter(pk=self.coach.pk).update(coach_email_checked_at=NOW - timedelta(days=30))
        self.coach.refresh_from_db()
        self.assertEqual(len(self.lines()), 3)  # three days back at most

    def test_each_athlete_is_checked_in_their_own_time_zone(self):
        self.rider.timezone = 'America/Los_Angeles'  # 22:00 on the 14th there: the 14th isn't over
        self.rider.save()
        self.workout(target_intensity=0.95)
        self.assertEqual(self.lines(), [])
        self.assertFalse(coach_email.send(self.coach, NOW))
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(hours=3)))  # 01:00 on the 15th there

    def test_only_to_a_verified_address(self):
        Athlete.objects.filter(pk=self.coach.pk).update(email_verified_at=None)
        self.workout(target_intensity=0.95)
        self.assertFalse(coach_email.send(self.coach, NOW))
        self.assertEqual(mail.outbox, [])

    def test_a_failed_first_send_is_caught_up_the_next_day(self):
        self.workout(target_intensity=0.95)
        with patch('training.services.coach_email.send_mail', side_effect=OSError('down')):
            with self.assertRaises(OSError):
                coach_email.send(self.coach, NOW)
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(days=1)))
        self.assertIn('Missed VO2 intervals (75 min) on 2027-03-14.', mail.outbox[0].body)

    def test_one_email_a_day_even_as_athletes_days_end_at_different_times(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('west'), name='West',
                                       timezone='America/Los_Angeles')
        CoachAthlete.objects.create(coach=self.coach, athlete=other, status='active')
        Workout.objects.create(athlete=other, scheduled_date=YESTERDAY, name='Hill repeats', workout_type='Intervals',
                               duration_minutes=60, target_intensity=0.95)
        self.workout(target_intensity=0.95)
        self.assertTrue(coach_email.send(self.coach, NOW))  # 06:00 UTC: only the rider's 14th has ended
        self.assertNotIn('Hill repeats', mail.outbox[0].body)
        self.assertFalse(coach_email.send(self.coach, NOW + timedelta(hours=3)))  # West's 14th ends: waits
        self.assertTrue(coach_email.send(self.coach, NOW + timedelta(days=1)))
        self.assertIn('Missed Hill repeats (60 min) on 2027-03-14.', mail.outbox[1].body)
        self.assertNotIn('VO2 intervals', mail.outbox[1].body)

    def test_pending_links_get_nothing(self):
        CoachAthlete.objects.filter(coach=self.coach).update(status='pending')
        self.workout(target_intensity=0.95)
        self.assertEqual(list(coach_email.coaches()), [])
        self.assertEqual(coach_email.digest(self.coach, NOW), [])

    def test_command_is_a_dry_run_unless_execute(self):
        self.workout(target_intensity=0.95)
        out = StringIO()
        with patch('training.management.commands.send_coach_email.timezone.now', return_value=NOW):
            call_command('send_coach_email', stdout=out)
            self.assertEqual(mail.outbox, [])
            call_command('send_coach_email', '--execute', stdout=out)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('1 of 1 coaches have something to act on (dry run)', out.getvalue())

    def test_one_coachs_mail_failure_does_not_stop_the_rest(self):
        self.workout(target_intensity=0.95)
        other = Athlete.objects.create(user=get_user_model().objects.create_user('coach2', email='c2@example.test'),
                                       name='Coach 2', role='coach', email_verified_at=timezone.now())
        CoachAthlete.objects.create(coach=other, athlete=self.rider, status='active')
        real = coach_email.send_mail
        def flaky(subject, body, sender, to, **kwargs):
            if to == ['coach@example.test']:
                raise OSError('mailbox unavailable')
            return real(subject, body, sender, to, **kwargs)
        out, err = StringIO(), StringIO()
        with patch('training.management.commands.send_coach_email.timezone.now', return_value=NOW), \
                patch('training.services.coach_email.send_mail', flaky):
            with self.assertRaisesMessage(CommandError, '1 coach email(s) failed'):
                call_command('send_coach_email', '--execute', stdout=out, stderr=err)
        self.assertEqual([m.to for m in mail.outbox], [['c2@example.test']])
        self.assertIn('Sent 1 of 2 coaches an email, 1 failed', out.getvalue())
        self.coach.refresh_from_db()
        self.assertIsNone(self.coach.coach_email_checked_at)  # tried again on the next run


class RaceResultTimestampTests(TestCase):
    def test_saving_a_result_records_when(self):
        user = get_user_model().objects.create_user('racer')
        rider = Athlete.objects.create(user=user, name='Racer')
        race = Event.objects.create(created_by=rider, athlete=rider, event_type='race', title='Crit',
                                    event_date=timezone.localdate() - timedelta(days=1))
        self.client.force_login(user)
        response = self.client.put(f'/api/events/{race.id}/result/', {'position': 2, 'field_size': 30, 'note': ''},
                                   content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        race.refresh_from_db()
        first = race.result_recorded_at
        self.assertIsNotNone(first)
        self.client.put(f'/api/events/{race.id}/result/', {'position': 2, 'field_size': 30, 'note': ''},
                        content_type='application/json')
        race.refresh_from_db()
        self.assertEqual(race.result_recorded_at, first)  # a retried save isn't a new result
        self.client.put(f'/api/events/{race.id}/result/', {'position': None, 'field_size': None, 'note': ''},
                        content_type='application/json')
        race.refresh_from_db()
        self.assertIsNone(race.result_recorded_at)


class CoachEmailSettingTests(TestCase):
    def test_a_coach_turns_the_email_off_in_profile(self):
        user = get_user_model().objects.create_user('profile-coach')
        coach = Athlete.objects.create(user=user, name='Coach', role='coach')
        self.client.force_login(user)
        response = self.client.patch(f'/api/athletes/{coach.id}/', {'coach_daily_email': False},
                                     content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(response.json()['coach_daily_email'])
        coach.refresh_from_db()
        self.assertFalse(coach.coach_daily_email)
