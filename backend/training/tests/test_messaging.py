from base64 import urlsafe_b64encode
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from pywebpush import WebPushException
from requests import Response

from training.models import Athlete, CoachAthlete, CoachNote, MessagePushDelivery, MessagePushSubscription, MessageRead
from training.services import coach_email, message_email, message_push

ROOT = '/api/messages/'
NOW = datetime(2026, 12, 14, 14, tzinfo=timezone.utc)
ENDPOINT = 'https://fcm.googleapis.com/fcm/send/browser-token'
PUSH = dict(MESSAGE_PUSH_PUBLIC_KEY='public', MESSAGE_PUSH_PRIVATE_KEY='private',
            MESSAGE_PUSH_SUBJECT='mailto:push@example.test')


def subscription(endpoint=ENDPOINT):
    public = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return {'endpoint': endpoint, 'keys': {'p256dh': urlsafe_b64encode(public).decode().rstrip('='),
                                          'auth': 'AAAAAAAAAAAAAAAAAAAAAA'}}


@override_settings(FRONTEND_URL='https://app.test', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class CoachingMessagesTests(TestCase):
    def person(self, name, role='athlete'):
        user = get_user_model().objects.create_user(name, email=f'{name}@example.test')
        return Athlete.objects.create(user=user, name=name, role=role, email_verified_at=NOW)

    def setUp(self):
        self.coach = self.person('Coach', 'coach')
        self.other = self.person('Other', 'coach')
        self.rider = self.person('Rider')
        self.teammate = self.person('Teammate')
        self.invited = self.person('Invited')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.team_link = CoachAthlete.objects.create(coach=self.coach, athlete=self.teammate, status='active')
        self.pending = CoachAthlete.objects.create(coach=self.coach, athlete=self.invited, status='pending')
        self.other_link = CoachAthlete.objects.create(coach=self.other, athlete=self.rider, status='active')
        self.thread = f'{ROOT}threads/{self.link.pk}/'
        self.client.force_login(self.coach.user)

    def post(self, path, body='Easy ride tomorrow', client_id=None):
        return self.client.post(path, {'body': body, 'client_id': str(client_id or uuid4())}, content_type='application/json')

    def test_privacy_reply_and_retry(self):
        inbox = self.client.get(ROOT).json()
        self.assertEqual({row['id'] for row in inbox['threads']}, {self.link.pk, self.team_link.pk})
        self.assertTrue(inbox['can_announce'])
        self.assertEqual(self.post(f'{ROOT}threads/{self.pending.pk}/').status_code, 404)
        token = uuid4()
        post = self.post(self.thread, client_id=token)
        self.assertEqual(post.status_code, 201, post.content)
        self.assertEqual(self.post(self.thread, client_id=token).json()['id'], post.json()['id'])
        self.client.force_login(self.rider.user)
        self.assertFalse(self.client.get(self.thread).json()['items'][0]['mine'])
        self.assertEqual(self.post(self.thread, 'Sounds good').status_code, 201)
        self.assertContains(self.client.get('/api/account/export/'), 'Sounds good')
        self.client.force_login(self.other.user)
        self.assertEqual(self.client.get(self.thread).status_code, 404)
        self.assertEqual(self.post(self.thread, 'Should never appear').status_code, 404)
        self.client.force_login(self.coach.user)
        self.assertFalse(self.client.get(self.thread).json()['items'][0]['mine'])
        self.link.delete()
        self.assertEqual(self.client.get(self.thread).status_code, 404)
        self.assertFalse(CoachNote.objects.exists())

    def test_announcements_go_only_to_active_roster_at_send_time(self):
        url = ROOT + 'announcements/'
        token = uuid4()
        post = self.post(url, 'Saturday ride', token)
        self.assertEqual(post.status_code, 201, post.content)
        CoachAthlete.objects.filter(pk=self.pending.pk).update(status='active')
        self.assertEqual(self.post(url, 'Saturday ride', token).status_code, 200)
        self.client.force_login(self.invited.user)
        self.assertEqual(self.client.get(url).json()['items'], [])
        self.assertEqual(self.post(url).status_code, 403)
        self.client.force_login(self.teammate.user)
        self.assertEqual(self.client.get(url).json()['items'][0]['body'], 'Saturday ride')
        self.team_link.delete()
        self.assertEqual(self.client.get(url).json()['items'], [])
        self.client.force_login(self.other.user)
        self.assertEqual(self.client.get(url).json()['items'], [])

    def test_messages_paginate_and_validate(self):
        CoachNote.objects.bulk_create([CoachNote(link=self.link, from_coach=True, body=str(n), client_id=uuid4())
                                       for n in range(45)])
        page = self.client.get(self.thread).json()
        self.assertEqual(len(page['items']), 40)
        older = self.client.get(self.thread, {'before': page['before']}).json()
        self.assertEqual([message['body'] for message in older['items']], ['4', '3', '2', '1', '0'])
        self.assertIsNone(older['before'])
        self.assertEqual(self.post(self.thread, '  ').status_code, 400)

    def test_daily_emails_include_updates_without_message_text(self):
        with patch('django.utils.timezone.now', return_value=NOW - timedelta(days=1)):
            self.post(self.thread, 'Private coach note')
            self.post(ROOT + 'announcements/', 'Private team note')
            self.client.force_login(self.rider.user)
            self.post(self.thread, 'Private athlete reply')
            response = self.client.patch('/api/notifications/', {'message_email': True}, content_type='application/json')
            self.assertTrue(response.json()['message_email'])
        self.assertTrue(coach_email.send(self.coach, NOW))
        self.assertTrue(message_email.send(self.rider, NOW))
        self.assertFalse(message_email.send(self.rider, NOW + timedelta(hours=2)))
        self.assertFalse(message_email.send(self.teammate, NOW))
        self.assertIn(f'/messages?thread={self.link.pk}', mail.outbox[0].body)
        self.assertIn('2 coaching updates', mail.outbox[1].body)
        self.assertIn('Turn off daily message emails in Profile: https://app.test/profile#notifications',
                      mail.outbox[1].body)
        self.assertIn(f'/messages?thread={self.link.pk}', mail.outbox[1].body)
        self.assertIn('/messages?view=announcements', mail.outbox[1].body)
        self.assertNotIn('Private', ''.join(message.body for message in mail.outbox))

    def _unread(self, link_id):
        inbox = self.client.get(ROOT).json()
        return next(row['unread'] for row in inbox['threads'] if row['id'] == link_id), inbox['announcements_unread']

    def test_unread_counts_follow_the_reader_until_they_open_it(self):
        note = self.post(self.thread, 'See you at the start')
        announcement = self.post(ROOT + 'announcements/', 'Saturday ride')
        self.assertEqual(self._unread(self.link.pk), (0, 0))
        self.client.force_login(self.rider.user)
        inbox = self.client.get(ROOT).json()
        self.assertEqual(inbox['threads'][0]['id'], self.link.pk)
        self.assertEqual(inbox['threads'][0]['unread'], 1)
        self.assertEqual(inbox['announcements_unread'], 1)
        self.assertEqual(self.client.get(self.thread, {'before': note.json()['id']}).status_code, 200)
        self.assertEqual(self.client.get(self.thread).status_code, 200)
        self.assertEqual(self._unread(self.link.pk), (1, 1))
        shown = note.json()['id']
        self.assertEqual(self.client.post(self.thread + 'read/', {}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(self.thread + 'read/', {'last_read_id': shown + 1}, content_type='application/json').status_code, 400)
        self.assertEqual(self._unread(self.link.pk), (1, 1))
        self.assertEqual(self.client.post(self.thread + 'read/', {'last_read_id': shown}, content_type='application/json').status_code, 204)
        self.assertEqual(self._unread(self.link.pk), (0, 1))
        self.client.force_login(self.coach.user)
        later = self.post(self.thread, 'Bring lights')
        self.client.force_login(self.rider.user)
        self.assertEqual(self._unread(self.link.pk)[0], 1)
        self.assertEqual(self.client.post(self.thread + 'read/', {'last_read_id': shown}, content_type='application/json').status_code, 204)
        self.assertEqual(self._unread(self.link.pk)[0], 1)
        self.assertEqual(self.client.post(self.thread + 'read/', {'last_read_id': later.json()['id']}, content_type='application/json').status_code, 204)
        self.assertEqual(self._unread(self.link.pk)[0], 0)
        self.assertEqual(self.client.get(ROOT + 'announcements/').status_code, 200)
        self.assertEqual(self._unread(self.link.pk)[1], 1)
        self.assertEqual(self.client.post(ROOT + 'announcements/read/', {'last_read_id': later.json()['id']}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(ROOT + 'announcements/read/', {'last_read_id': announcement.json()['id']}, content_type='application/json').status_code, 204)
        self.client.force_login(self.rider.user)
        self.assertEqual(self._unread(self.link.pk)[1], 0)
        self.client.force_login(self.teammate.user)
        self.assertEqual(self._unread(self.team_link.pk), (0, 1))
        self.client.force_login(self.invited.user)
        self.assertEqual(self.client.get(ROOT).json()['announcements_unread'], 0)
        self.assertEqual(self.client.get(ROOT + 'announcements/').json()['items'], [])
        self.client.force_login(self.rider.user)
        self.post(self.thread, 'I will be there')
        self.assertEqual(self._unread(self.link.pk)[0], 0)
        self.client.force_login(self.coach.user)
        self.assertEqual(self.client.get(ROOT).json()['threads'][0]['id'], self.link.pk)
        self.assertEqual(self._unread(self.link.pk)[0], 1)
        self.client.force_login(self.other.user)
        self.assertEqual(self.client.get(self.thread).status_code, 404)
        self.assertEqual(self.client.post(self.thread + 'read/').status_code, 404)
        self.assertNotIn(self.link.pk, {row['id'] for row in self.client.get(ROOT).json()['threads']})
        self.client.force_login(self.rider.user)
        self.link.delete()
        self.assertFalse(MessageRead.objects.filter(viewer=self.rider, link__isnull=False).exists())

    @override_settings(**PUSH)
    def test_browser_subscription_queue_and_provider_retry(self):
        self.client.force_login(self.rider.user)
        for endpoint in ('http://fcm.googleapis.com/fcm/send/token', 'https://fcm.googleapis.com.evil.test/token',
                         'https://fcm.googleapis.com@localhost/token', 'https://fcm.googleapis.com:444/token'):
            self.assertEqual(self.client.post(ROOT + 'push/', subscription(endpoint), content_type='application/json').status_code, 400)
        sub = subscription()
        self.assertEqual(self.client.post(ROOT + 'push/', sub, content_type='application/json').status_code, 204)
        self.client.force_login(self.teammate.user)
        self.assertEqual(self.client.post(ROOT + 'push/', sub, content_type='application/json').status_code, 400)
        self.client.force_login(self.coach.user)
        token = uuid4()
        self.post(self.thread, 'Private message', token)
        self.post(self.thread, 'Private message', token)
        delivery = MessagePushDelivery.objects.get()
        error = Response()
        error.status_code = 503
        with patch('training.services.message_push.webpush', side_effect=WebPushException('failure', response=error)):
            self.assertEqual(message_push.deliver(delivery.pk, delivery.next_attempt_at), 'retry')
        delivery.refresh_from_db()
        with patch('training.services.message_push.webpush') as send:
            self.assertEqual(message_push.deliver(delivery.pk, delivery.next_attempt_at), 'sent')
        self.assertNotIn('Private message', send.call_args.kwargs['data'])
        self.assertFalse(MessagePushDelivery.objects.exists())
        self.client.force_login(self.rider.user)
        self.assertEqual(self.client.delete(ROOT + 'push/', {'endpoint': ENDPOINT}, content_type='application/json').status_code, 204)
        self.assertFalse(MessagePushSubscription.objects.exists())

    @override_settings(**PUSH)
    def test_announcements_queue_only_the_accepted_roster_and_stop_on_revocation(self):
        for rider in (self.rider, self.invited):
            self.client.force_login(rider.user)
            self.client.post(ROOT + 'push/', subscription(ENDPOINT + str(rider.pk)), content_type='application/json')
        self.client.force_login(self.coach.user)
        self.post(ROOT + 'announcements/')
        queued = MessagePushDelivery.objects.get()
        self.assertEqual(queued.link_id, self.link.pk)
        self.link.delete()
        self.assertFalse(MessagePushDelivery.objects.exists())
