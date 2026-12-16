"""Profile, Notifications: one endpoint for every email and browser notification switch, and one switch that
stops every notification email while keeping each email's own setting."""
from datetime import datetime, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from training.models import (Athlete, CoachAthlete, MessagePushDelivery, MessagePushSubscription, WeeklySummary,
                             Workout)
from training.services import coach_email, message_email, message_push, weekly_summary, workout_reminders

URL = '/api/notifications/'
PUSH = dict(MESSAGE_PUSH_PUBLIC_KEY='public', MESSAGE_PUSH_PRIVATE_KEY='private',
            MESSAGE_PUSH_SUBJECT='mailto:push@example.test')
MORNING = datetime(2026, 12, 16, 12, 30, tzinfo=timezone.utc)         # Wednesday, 07:30 in New York
SUNDAY_EVENING = datetime(2026, 12, 21, 1, tzinfo=timezone.utc)       # Sunday 20 Dec, 20:00 in New York
ENDPOINT = 'https://fcm.googleapis.com/fcm/send/rider'


def person(name, role='athlete', **fields):
    user = get_user_model().objects.create_user(name, email=f'{name}@example.test')
    return Athlete.objects.create(user=user, name=name, role=role, timezone='America/New_York',
                                  email_verified_at=MORNING, **fields)


class NotificationSettingsTests(TestCase):
    def client_for(self, athlete):
        client = APIClient()
        client.force_authenticate(athlete.user)
        return client

    def test_one_endpoint_reads_and_changes_every_switch(self):
        rider = person('rider')
        client = self.client_for(rider)
        reply = client.get(URL).json()
        self.assertEqual({key: reply[key] for key in ('workout_morning', 'workout_email', 'summary_email',
                                                      'message_email', 'message_push', 'all_emails_off')},
                         {'workout_morning': False, 'workout_email': True, 'summary_email': False,
                          'message_email': False, 'message_push': True, 'all_emails_off': False})
        self.assertNotIn('coach_email', reply)
        reply = client.patch(URL, {'summary_email': True, 'message_push': False}, format='json').json()
        self.assertEqual((reply['summary_email'], reply['message_push'], reply['workout_email']), (True, False, True))
        for bad in ({}, [], {'summary_email': 'yes'}, {'admin': True}, {'coach_email': False}):
            self.assertEqual(client.patch(URL, bad, format='json').status_code, 400, bad)
        rider.refresh_from_db()
        self.assertTrue(rider.coach_daily_email)

    def test_only_coaches_see_and_change_the_coach_daily_email(self):
        coach = person('coach', role='coach')
        client = self.client_for(coach)
        self.assertTrue(client.get(URL).json()['coach_email'])
        self.assertFalse(client.patch(URL, {'coach_email': False}, format='json').json()['coach_email'])

    def test_the_athlete_profile_refuses_the_moved_coach_email_switch(self):
        coach = person('coach', role='coach')
        client = self.client_for(coach)
        response = client.patch(f'/api/athletes/{coach.pk}/', {'coach_daily_email': False, 'name': 'Renamed'},
                                format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('Profile, Notifications', str(response.json()))
        self.assertEqual(client.patch(f'/api/athletes/{coach.pk}/', {'name': 'Renamed'}, format='json').status_code, 200)
        coach.refresh_from_db()
        self.assertTrue(coach.coach_daily_email)


@override_settings(FRONTEND_URL='https://app.test', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', **PUSH)
class AllEmailsOffTests(TestCase):
    def setUp(self):
        self.coach = person('coach', role='coach')
        self.rider = person('rider', workout_reminder_morning=True, workout_reminder_push=True,
                            weekly_summary_email=True, weekly_summary_today=True, message_daily_email=True,
                            health_data_consent_at=MORNING)
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint=message_push.fingerprint(ENDPOINT),
                                               endpoint=ENDPOINT, p256dh='p', auth='a')
        Workout.objects.create(athlete=self.rider, scheduled_date=MORNING.date(), name='Sweet spot',
                               workout_type='Sweet Spot', duration_minutes=75, target_intensity=.8)

    def all_emails(self, athlete, off):
        reply = APIClient()
        reply.force_authenticate(athlete.user)
        return reply.patch(URL, {'all_emails_off': off}, format='json').json()

    def test_no_notification_email_goes_out_but_browser_alerts_and_today_still_do(self):
        self.all_emails(self.rider, True)
        self.all_emails(self.coach, True)
        self.rider.refresh_from_db()
        self.coach.refresh_from_db()
        self.assertEqual(workout_reminders.send(self.rider, MORNING), 1)
        self.assertEqual(MessagePushDelivery.objects.filter(kind='workout_today').count(), 1)
        self.assertTrue(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertFalse(WeeklySummary.objects.get().emailed)
        self.assertNotIn(self.rider, message_email.recipients())
        self.assertFalse(message_email.send(self.rider, MORNING))
        self.assertNotIn(self.coach, coach_email.coaches())
        with patch('training.services.coach_email.digest', return_value=[('Rider', [('Missed', '/coaching')])]):
            self.assertFalse(coach_email.send(self.coach, MORNING))
        self.assertEqual(mail.outbox, [])

    def test_turning_emails_back_on_restores_each_emails_own_setting(self):
        Athlete.objects.filter(pk=self.rider.pk).update(message_daily_email=False)
        before = self.client_settings()
        self.all_emails(self.rider, True)
        reply = self.all_emails(self.rider, False)
        self.assertEqual({key: reply[key] for key in before}, before)
        self.rider.refresh_from_db()
        self.assertEqual(workout_reminders.send(self.rider, MORNING), 1)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('https://app.test/profile#notifications', mail.outbox[0].body)
        self.assertNotIn(self.rider, message_email.recipients())

    def client_settings(self):
        client = APIClient()
        client.force_authenticate(self.rider.user)
        reply = client.get(URL).json()
        return {key: reply[key] for key in ('workout_morning', 'workout_evening', 'workout_email', 'workout_push',
                                             'summary_today', 'summary_email', 'message_email', 'message_push')}

    def test_the_weekly_summary_email_links_to_the_notifications_section(self):
        self.assertTrue(weekly_summary.send(self.rider, SUNDAY_EVENING))
        self.assertIn('in Profile: https://app.test/profile#notifications', mail.outbox[0].body)
        self.assertIn('https://app.test/weekly-summary/off?token=', mail.outbox[0].body)


@override_settings(**PUSH)
class CoachingAlertSwitchTests(TestCase):
    def setUp(self):
        self.coach = person('coach', role='coach')
        self.rider = person('rider')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        MessagePushSubscription.objects.create(athlete=self.rider, fingerprint=message_push.fingerprint(ENDPOINT),
                                               endpoint=ENDPOINT, p256dh='p', auth='a')

    def test_turning_coaching_alerts_off_queues_none_and_drops_queued_ones(self):
        message_push.queue_push([(self.link.pk, self.rider.pk)])
        queued = MessagePushDelivery.objects.get()
        Athlete.objects.filter(pk=self.rider.pk).update(message_push=False)
        message_push.queue_push([(self.link.pk, self.rider.pk)])
        self.assertEqual(MessagePushDelivery.objects.count(), 1)
        with patch('training.services.message_push.webpush') as webpush:
            self.assertEqual(message_push.deliver(queued.pk, queued.next_attempt_at), 'discarded')
        webpush.assert_not_called()
