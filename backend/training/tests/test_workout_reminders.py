import json
from datetime import date, datetime, timezone
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings

from training.models import Athlete, DailyCheckIn, MessagePushDelivery, MessagePushSubscription, Workout
from training.services import message_push, workout_reminders

PUSH = dict(MESSAGE_PUSH_PUBLIC_KEY='public', MESSAGE_PUSH_PRIVATE_KEY='private',
            MESSAGE_PUSH_SUBJECT='mailto:push@example.test')
TODAY = date(2026, 12, 16)      # a Wednesday
TOMORROW = date(2026, 12, 17)
# 07:30 and 20:00 in New York (UTC-5); in UTC the morning one is already 12:30.
MORNING = datetime(2026, 12, 16, 12, 30, tzinfo=timezone.utc)
EVENING = datetime(2026, 12, 17, 1, 0, tzinfo=timezone.utc)


@override_settings(FRONTEND_URL='https://app.test', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class WorkoutReminderTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', email='rider@example.test')
        self.rider = Athlete.objects.create(user=user, name='Rider', timezone='America/New_York', email_verified_at=MORNING,
                                            workout_reminder_morning=True, workout_reminder_evening=True)

    def workout(self, day=TODAY, **fields):
        values = {'name': 'Sweet spot 2x20', 'workout_type': 'Sweet Spot', 'duration_minutes': 75,
                  'target_intensity': .8, **fields}
        return Workout.objects.create(athlete=self.rider, scheduled_date=day, **values)

    def send(self, now):
        return workout_reminders.send(self.rider, now)

    def test_morning_reminder_names_the_session_once_a_day_in_the_riders_time_zone(self):
        workout = self.workout()
        self.assertEqual(self.send(datetime(2026, 12, 16, 9, 30, tzinfo=timezone.utc)), 0)  # 04:30 in New York
        self.assertEqual(self.send(MORNING), 1)
        self.assertEqual(self.send(MORNING), 0)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.subject, 'Today: Sweet spot 2x20 | SurgeIQ Lab')
        self.assertIn('75 min · Sweet Spot', message.body)
        self.assertIn('Carbohydrate:', message.body)
        self.assertIn(f'https://app.test/calendar?date=2026-12-16#calendar-workout-{workout.pk}', message.body)
        self.assertIn('https://app.test/profile#notifications', message.body)
        self.rider.refresh_from_db()
        self.assertEqual(self.rider.workout_reminder_sent_on, TODAY)

    def test_nothing_on_rest_days_done_sessions_drafts_blocked_dates_or_illness(self):
        self.workout(workout_type='Rest', name='Rest day')
        self.workout(status='completed')
        self.workout(is_draft=True)
        self.assertEqual(workout_reminders.due(self.rider, MORNING), [])
        Workout.objects.all().delete()
        self.workout()
        self.rider.plan_preferences = {'date_exceptions': [{'id': 'a', 'start': '2026-12-16', 'end': '2026-12-16',
                                                            'hours': None, 'note': ''}]}
        self.assertEqual(workout_reminders.due(self.rider, MORNING), [])
        self.rider.plan_preferences = {}
        self.assertEqual(len(workout_reminders.due(self.rider, MORNING)), 1)
        DailyCheckIn.objects.create(athlete=self.rider, date=TODAY, status='sick')
        self.assertEqual(workout_reminders.due(self.rider, MORNING), [])

    def test_evening_reminder_only_before_long_or_key_sessions(self):
        easy = self.workout(TOMORROW, name='Endurance', workout_type='Endurance', duration_minutes=60, target_intensity=.6)
        self.assertEqual(workout_reminders.due(self.rider, EVENING), [])
        easy.duration_minutes = 150    # now the longest ride of the week
        easy.save()
        self.workout(date(2026, 12, 19), name='Longer', workout_type='Endurance', duration_minutes=180, target_intensity=.6)
        self.assertEqual(workout_reminders.due(self.rider, EVENING), [])
        self.workout(TOMORROW, name='VO2 intervals', workout_type='VO2max', duration_minutes=60, target_intensity=.95)
        self.assertEqual(self.send(EVENING), 1)
        self.assertEqual(mail.outbox[0].subject, 'Tomorrow: VO2 intervals | SurgeIQ Lab')
        self.assertNotIn('Endurance', mail.outbox[0].body)
        self.assertEqual(self.send(EVENING), 0)
        self.rider.workout_reminder_evening = False
        self.rider.workout_eve_reminder_sent_on = None
        self.rider.save()
        self.assertEqual(workout_reminders.due(self.rider, EVENING), [])

    def browser_only(self):
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint='f', endpoint='https://fcm.googleapis.com/fcm/send/x',
                                               p256dh='p', auth='a')
        self.rider.workout_reminder_email = False
        self.rider.workout_reminder_push = True
        self.rider.save()

    def deliver(self, workout, kind, now):
        """Queues one alert as if at `now` and delivers it then; the outcome and the push call."""
        MessagePushDelivery.objects.all().delete()
        message_push.queue_workout(self.rider, [workout], kind)
        MessagePushDelivery.objects.update(created_at=now, next_attempt_at=now)
        with patch('training.services.message_push.webpush') as push:
            return message_push.deliver(MessagePushDelivery.objects.get().pk, now), push

    @override_settings(**PUSH)
    def test_browser_alert_names_the_workout_and_is_dropped_once_ridden(self):
        workout = self.workout()
        self.browser_only()
        self.assertEqual(self.send(MORNING), 1)
        self.assertEqual(mail.outbox, [])
        row = MessagePushDelivery.objects.get()
        self.assertEqual((row.kind, row.workout_id, row.link_id), ('workout_today', workout.pk, None))
        outcome, push = self.deliver(workout, 'workout_today', MORNING)
        self.assertEqual(outcome, 'sent')
        payload = json.loads(push.call_args.kwargs['data'])
        self.assertEqual(payload['title'], 'Today: Sweet spot 2x20')
        self.assertIn('75 min', payload['body'])
        self.assertIn('Carbohydrate', payload['body'])
        self.assertEqual(payload['url'], f'/calendar?date=2026-12-16#calendar-workout-{workout.pk}')
        workout.status = 'completed'
        workout.save()
        outcome, push = self.deliver(workout, 'workout_today', MORNING)
        self.assertEqual(outcome, 'discarded')
        push.assert_not_called()

    @override_settings(**PUSH)
    def test_queued_alert_is_dropped_after_an_opt_out_or_once_its_day_has_started(self):
        workout = self.workout(TOMORROW, name='VO2 intervals', workout_type='VO2max', duration_minutes=60, target_intensity=.95)
        self.browser_only()
        self.assertEqual(self.deliver(workout, 'workout_tomorrow', EVENING)[0], 'sent')
        # 00:30 in New York: "tomorrow" is now today, so the evening reminder is no longer true.
        self.assertEqual(self.deliver(workout, 'workout_tomorrow', datetime(2026, 12, 17, 5, 30, tzinfo=timezone.utc))[0],
                         'discarded')
        self.rider.workout_reminder_evening = False
        self.rider.save()
        self.assertEqual(self.deliver(workout, 'workout_tomorrow', EVENING)[0], 'discarded')

    @override_settings(**PUSH)
    def test_day_stays_open_until_a_reminder_can_arrive_and_a_failed_email_is_not_retried(self):
        self.workout()
        self.rider.email_verified_at = None
        self.rider.workout_reminder_push = True
        self.rider.save()
        self.assertEqual(self.send(MORNING), 0)    # no verified email, no subscribed browser
        self.rider.refresh_from_db()
        self.assertIsNone(self.rider.workout_reminder_sent_on)
        self.rider.email_verified_at = MORNING
        self.rider.save()
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint='f', endpoint='https://fcm.googleapis.com/fcm/send/x',
                                               p256dh='p', auth='a')
        with patch('training.services.workout_reminders.send_mail', side_effect=OSError('mail down')):
            with self.assertRaises(OSError):
                self.send(MORNING)
        # The day was claimed before the email was tried, so the browser alert still goes and nothing is resent.
        self.rider.refresh_from_db()
        self.assertEqual(self.rider.workout_reminder_sent_on, TODAY)
        self.assertEqual(MessagePushDelivery.objects.count(), 1)
        self.assertEqual(self.send(MORNING), 0)
        self.assertEqual(mail.outbox, [])

    def test_settings_endpoint_and_command(self):
        self.client.force_login(self.rider.user)
        url = '/api/notifications/'
        self.assertEqual(self.client.get(url).json()['workout_morning'], True)
        self.assertEqual(self.client.patch(url, {'workout_morning': 'yes'}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'admin': True}, content_type='application/json').status_code, 400)
        body = self.client.patch(url, {'workout_evening': False, 'workout_push': True},
                                 content_type='application/json').json()
        self.assertEqual((body['workout_morning'], body['workout_evening'], body['workout_email'], body['workout_push'],
                          body['email_verified']), (True, False, True, True, True))
        self.workout()
        out = StringIO()
        with patch('training.management.commands.send_workout_reminders.timezone.now', return_value=MORNING):
            call_command('send_workout_reminders', stdout=out)
            self.assertEqual(mail.outbox, [])
            call_command('send_workout_reminders', '--execute', stdout=out)
            call_command('send_workout_reminders', '--execute', stdout=out)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('1 workout reminders due', out.getvalue())

    def test_browser_subscription_status_is_only_true_for_its_own_account(self):
        endpoint = 'https://fcm.googleapis.com/fcm/send/shared'
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint=message_push.fingerprint(endpoint),
                                               endpoint=endpoint, p256dh='p', auth='a')
        url = '/api/messages/push/status/'
        self.client.force_login(self.rider.user)
        self.assertTrue(self.client.post(url, {'endpoint': endpoint}, content_type='application/json').json()['mine'])
        other = get_user_model().objects.create_user('other', email='other@example.test')
        self.client.force_login(other)
        self.assertFalse(self.client.post(url, {'endpoint': endpoint}, content_type='application/json').json()['mine'])
