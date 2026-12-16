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
        self.assertIn('https://app.test/profile', message.body)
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

    @override_settings(**PUSH)
    def test_browser_alert_names_the_workout_and_is_dropped_once_ridden(self):
        workout = self.workout()
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint='f', endpoint='https://fcm.googleapis.com/fcm/send/x',
                                               p256dh='p', auth='a')
        self.rider.workout_reminder_email = False
        self.rider.workout_reminder_push = True
        self.rider.save()
        self.assertEqual(self.send(MORNING), 1)
        self.assertEqual(mail.outbox, [])
        row = MessagePushDelivery.objects.get()
        self.assertEqual((row.kind, row.workout_id, row.link_id), ('workout_today', workout.pk, None))
        with patch('training.services.message_push.webpush') as push:
            self.assertEqual(message_push.deliver(row.pk, row.next_attempt_at), 'sent')
        payload = json.loads(push.call_args.kwargs['data'])
        self.assertEqual(payload['title'], 'Today: Sweet spot 2x20')
        self.assertIn('75 min', payload['body'])
        self.assertEqual(payload['url'], f'/calendar?date=2026-12-16#calendar-workout-{workout.pk}')
        message_push.queue_workout(self.rider, [workout], 'workout_today')
        row = MessagePushDelivery.objects.get()
        workout.status = 'completed'
        workout.save()
        with patch('training.services.message_push.webpush') as push:
            self.assertEqual(message_push.deliver(row.pk, row.next_attempt_at), 'discarded')
        push.assert_not_called()

    def test_settings_endpoint_and_command(self):
        self.client.force_login(self.rider.user)
        url = '/api/workout-reminders/'
        self.assertEqual(self.client.get(url).json()['morning'], True)
        self.assertEqual(self.client.patch(url, {'morning': 'yes'}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'admin': True}, content_type='application/json').status_code, 400)
        body = self.client.patch(url, {'evening': False, 'push': True}, content_type='application/json').json()
        self.assertEqual((body['morning'], body['evening'], body['email'], body['push'], body['email_verified']),
                         (True, False, True, True, True))
        self.workout()
        out = StringIO()
        with patch('training.management.commands.send_workout_reminders.timezone.now', return_value=MORNING):
            call_command('send_workout_reminders', stdout=out)
            self.assertEqual(mail.outbox, [])
            call_command('send_workout_reminders', '--execute', stdout=out)
            call_command('send_workout_reminders', '--execute', stdout=out)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('1 workout reminders due', out.getvalue())
