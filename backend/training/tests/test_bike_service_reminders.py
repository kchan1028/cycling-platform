from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete, Bike, BikePart, BikeServiceNotice, MessagePushDelivery, MessagePushSubscription
from training.services import bike_service, message_push
from training.services.challenges import athlete_today


@override_settings(FRONTEND_URL='https://app.test', MESSAGE_PUSH_PUBLIC_KEY='test',
                   MESSAGE_PUSH_PRIVATE_KEY='test', MESSAGE_PUSH_SUBJECT='mailto:alerts@example.test')
class BikeServiceReminderTests(TestCase):
    def setUp(self):
        self.now = timezone.now()
        self.user = get_user_model().objects.create_user('service-rider', email='rider@example.test')
        self.rider = Athlete.objects.create(user=self.user, name='Rider', timezone='UTC')
        self.bike = Bike.objects.create(athlete=self.rider, name='Road bike', is_default=True)
        self.today = athlete_today(self.rider)
        self.part = BikePart.objects.create(bike=self.bike, kind='chain', name='Road chain',
                                            installed_on=self.today - timedelta(days=10), limit_km=100, limit_hours=10)
        self.client.force_login(self.user)

    def ride(self, km, hours, **fields):
        return Activity.objects.create(athlete=self.rider, sport_type='Ride', distance_km=km,
                                       duration_seconds=round(hours * 3600),
                                       started_at=self.now - timedelta(days=2), **fields)

    def reminders(self):
        response = self.client.get('/api/bikes/service-reminders/')
        self.assertEqual(response.status_code, 200)
        return response.json()['reminders']

    def subscribe(self):
        return MessagePushSubscription.objects.create(
            athlete=self.rider, endpoint='https://fcm.googleapis.com/fcm/send/service-token',
            fingerprint='service-test', p256dh='key', auth='auth',
        )

    def test_today_uses_unrounded_wear_and_excludes_inactive_parts_and_other_riders(self):
        self.ride(89.99, 9)
        other = Athlete.objects.create(name='Other')
        other_bike = Bike.objects.create(athlete=other, name='Private bike')
        BikePart.objects.create(bike=other_bike, kind='chain', installed_on=self.part.installed_on, limit_km=10)
        Activity.objects.create(athlete=other, bike=other_bike, sport_type='Ride', distance_km=20, duration_seconds=3600,
                                started_at=self.now - timedelta(days=2))
        reminder, = self.reminders()
        self.assertEqual(reminder['bike'], 'Road bike')
        self.assertEqual(reminder['path'], f'/profile#bike-part-{self.part.id}')
        self.assertEqual(reminder['limits'], [{'metric': 'hours', 'used': 9, 'limit': 10, 'status': 'near'}])
        self.ride(11, 1)
        self.assertEqual([(entry['metric'], entry['status']) for entry in self.reminders()[0]['limits']],
                         [('km', 'over'), ('hours', 'over')])
        response = self.client.post(f'/api/bikes/{self.bike.id}/parts/{self.part.id}/replace/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.reminders(), [])
        self.bike.retired = True
        self.bike.save(update_fields=['retired'])
        self.assertEqual(self.reminders(), [])

    def test_bike_reminders_follow_their_own_switches_and_the_all_emails_switch(self):
        self.ride(96, 3)
        self.rider.email_verified_at = self.now
        self.rider.message_daily_email = True     # the coaching message email no longer brings bike emails
        self.rider.bike_service_push = False
        self.rider.save(update_fields=['email_verified_at', 'message_daily_email', 'bike_service_push'])
        self.subscribe()
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.assertFalse(MessagePushDelivery.objects.exists())
        self.rider.bike_service_email, self.rider.all_emails_off = True, True
        self.rider.save(update_fields=['bike_service_email', 'all_emails_off'])
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.assertEqual(mail.outbox, [])
        self.rider.all_emails_off = False
        self.rider.save(update_fields=['all_emails_off'])
        self.assertEqual(bike_service.send(self.rider, self.now), 1)
        self.assertIn('https://app.test/profile#notifications', mail.outbox[0].body)

    def test_email_and_browser_are_opt_in_and_claimed_once_for_each_configured_limit(self):
        self.ride(96, 3)
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.rider.bike_service_email = True
        self.rider.save(update_fields=['bike_service_email'])
        self.assertEqual(bike_service.send(self.rider, self.now), 0)  # email unverified
        self.rider.email_verified_at = self.now
        self.rider.save(update_fields=['email_verified_at'])
        self.assertEqual(bike_service.send(self.rider, self.now), 1)
        self.assertIn('96 of 100 km', mail.outbox[0].body)
        self.assertIn(f'https://app.test/profile#bike-part-{self.part.pk}', mail.outbox[0].body)
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.subscribe()
        self.assertEqual(bike_service.send(self.rider, self.now), 1)
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(MessagePushDelivery.objects.get().kind, 'bike_service')

        self.part.limit_km = 200
        self.part.save(update_fields=['limit_km'])
        self.assertEqual(self.reminders(), [])
        self.ride(106, 8)
        self.assertEqual(bike_service.send(self.rider, self.now), 2)
        self.assertEqual(bike_service.send(self.rider, self.now), 0)
        self.assertEqual(len(mail.outbox), 2)
        self.assertEqual(MessagePushDelivery.objects.count(), 3)

    @patch('training.services.message_push.webpush')
    def test_push_opens_the_part_and_drops_a_notice_after_a_limit_change(self, webpush):
        self.ride(95, 1)
        self.subscribe()
        call_command('send_bike_service_reminders', stdout=StringIO())
        self.assertFalse(BikeServiceNotice.objects.exists())
        self.assertEqual(bike_service.send(self.rider, self.now), 1)
        row = MessagePushDelivery.objects.get()
        self.assertEqual(message_push.deliver(row.id, self.now), 'sent')
        self.assertIn(f'/profile#bike-part-{self.part.pk}', webpush.call_args.kwargs['data'])

        self.part.limit_km = 102
        self.part.save(update_fields=['limit_km'])
        self.assertEqual(bike_service.send(self.rider, self.now), 1)
        row = MessagePushDelivery.objects.get()
        self.part.limit_km = 140
        self.part.save(update_fields=['limit_km'])
        self.assertEqual(message_push.deliver(row.id, self.now), 'discarded')
        self.assertEqual(webpush.call_count, 1)
