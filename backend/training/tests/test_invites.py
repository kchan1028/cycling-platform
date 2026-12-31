"""Invite-only accounts: the sign-up gate, the public request form and the owner's invite list."""
from datetime import timedelta
from io import StringIO

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import AccountInvite, Athlete, InviteRequest
from training.services.invites import invite_token

PASSWORD = 'Unique-Ride-734!'


@override_settings(ACCOUNTS_INVITE_ONLY=True)
class InviteOnlySignUpTests(TestCase):
    def setUp(self):
        cache.clear()

    def register(self, email='Rider.One@Example.COM ', client=None, token=''):
        return (client or self.client).post('/api/auth/session/', {
            'action': 'register', 'email': email, 'name': 'Rider One', 'password': PASSWORD,
            'birth_year': 1990, 'health_consent': True, 'invite_token': token,
        }, content_type='application/json')

    def invited(self, email='rider.one@example.com'):
        return invite_token(AccountInvite.objects.create(email=email))

    def test_sign_up_without_an_invite_is_refused_with_the_request_form_code(self):
        response = self.register()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['code'], 'invite_required')
        self.assertFalse(get_user_model().objects.exists())

    def test_knowing_an_invited_address_is_not_enough(self):
        token = self.invited()
        other = invite_token(AccountInvite.objects.create(email='other@example.com'))
        for attempt in ('', 'forged', other):
            response = self.register(client=Client(), token=attempt)
            self.assertEqual(response.json().get('code'), 'invite_required', attempt)
        self.assertFalse(get_user_model().objects.exists())
        self.assertEqual(self.register(token=token).status_code, 200)

    def test_a_link_for_a_removed_invite_does_not_use_a_newer_one(self):
        old = self.invited()
        AccountInvite.objects.all().delete()
        self.invited()
        self.assertEqual(self.register(token=old).json().get('code'), 'invite_required')
        self.assertIsNone(AccountInvite.objects.get().used_at)

    def test_an_invite_matches_case_insensitively_and_is_used_once(self):
        response = self.register(token=self.invited())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'rider.one@example.com')
        user = get_user_model().objects.get()
        invite = AccountInvite.objects.get()
        self.assertEqual(invite.user, user)
        self.assertIsNotNone(invite.used_at)
        # Sign-up still sends the verification email.
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn('/verify-email?token=', mail.outbox[0].body)
        self.assertIsNone(user.athlete.email_verified_at)

    def test_a_used_invite_does_not_let_another_account_sign_up(self):
        token = self.invited()
        self.assertEqual(self.register(token=token).status_code, 200)
        user = get_user_model().objects.get()
        user.email = user.username = 'moved@example.com'
        user.save()
        response = self.register(client=Client(), token=token)
        self.assertEqual(response.json().get('code'), 'invite_required')
        self.assertEqual(get_user_model().objects.count(), 1)

    def test_existing_accounts_sign_in_as_before(self):
        user = get_user_model().objects.create_user(username='old@example.com', email='old@example.com', password=PASSWORD)
        Athlete.objects.create(user=user, name='Old')
        response = self.client.post('/api/auth/session/', {'action': 'login', 'email': 'old@example.com', 'password': PASSWORD},
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'old@example.com')
        self.assertTrue(response.json()['invite_only'])

    def test_deleting_the_account_deletes_its_invite(self):
        self.register(token=self.invited())
        get_user_model().objects.get().delete()
        self.assertFalse(AccountInvite.objects.exists())

    @override_settings(ACCOUNTS_INVITE_ONLY=False)
    def test_with_the_gate_off_anyone_signs_up_and_an_invite_is_still_marked_used(self):
        self.assertEqual(self.register(email='open@example.com').status_code, 200)
        AccountInvite.objects.create(email='rider.one@example.com')
        self.assertEqual(self.register(client=Client()).status_code, 200)
        self.assertIsNotNone(AccountInvite.objects.get().used_at)

    @override_settings(ACCOUNTS_INVITE_ONLY=False)
    def test_signing_up_deletes_the_emails_waiting_request(self):
        InviteRequest.objects.create(email='rider.one@example.com', note='Hi')
        self.assertEqual(self.register().status_code, 200)
        self.assertFalse(InviteRequest.objects.exists())


class InviteRequestTests(TestCase):
    def setUp(self):
        cache.clear()

    def ask(self, **payload):
        return Client().post('/api/public/invite-request/', payload, content_type='application/json')

    def test_a_request_is_kept_without_creating_an_account(self):
        response = self.ask(email=' New.Rider@Example.com', note='  Racing crits this summer. ')
        self.assertEqual(response.status_code, 200)
        request = InviteRequest.objects.get()
        self.assertEqual((request.email, request.note), ('new.rider@example.com', 'Racing crits this summer.'))
        self.assertFalse(get_user_model().objects.exists())

    def test_the_answer_never_reveals_whether_the_email_is_listed(self):
        first = self.ask(email='new@example.com')
        again = self.ask(email='NEW@example.com')
        AccountInvite.objects.create(email='invited@example.com')
        invited = self.ask(email='invited@example.com')
        get_user_model().objects.create_user(username='member@example.com', email='member@example.com', password=PASSWORD)
        member = self.ask(email='member@example.com')
        self.assertEqual({r.status_code for r in (first, again, invited, member)}, {200})
        self.assertEqual(len({str(r.json()) for r in (first, again, invited, member)}), 1)
        self.assertEqual(list(InviteRequest.objects.values_list('email', flat=True)), ['new@example.com'])

    def test_the_hidden_field_and_bad_input(self):
        self.assertEqual(self.ask(email='bot@example.com', website='http://spam.example').status_code, 200)
        self.assertFalse(InviteRequest.objects.exists())
        self.assertEqual(self.ask(email='not-an-email').status_code, 400)
        self.assertEqual(self.ask(email='long@example.com', note='x' * 501).status_code, 400)
        # Refused before any lookup, so the answer can't depend on whether the email is listed.
        AccountInvite.objects.create(email='invited@example.com')
        for email in ('fresh@example.com', 'invited@example.com'):
            self.assertEqual(self.ask(email=email, note='a\x00b').status_code, 400, email)
        cache.clear()   # past the hourly limit otherwise
        self.assertEqual(Client().post('/api/public/invite-request/', '{"email": "x@example.com", "note": "\\ud800"}',
                                       content_type='application/json').status_code, 400)
        self.assertFalse(InviteRequest.objects.exists())

    def test_an_invited_rider_asking_again_flags_the_invite_for_a_fresh_link(self):
        invite = AccountInvite.objects.create(email='invited@example.com', emailed_at='2026-11-01T00:00Z')
        self.assertEqual(self.ask(email='Invited@example.com').json(), self.ask(email='new@example.com').json())
        invite.refresh_from_db()
        self.assertIsNotNone(invite.asked_again_at)
        self.assertFalse(InviteRequest.objects.filter(email='invited@example.com').exists())

    def test_requests_are_throttled_per_client(self):
        statuses = [self.ask(email=f'rider{i}@example.com').status_code for i in range(6)]
        self.assertEqual(statuses, [200] * 5 + [429])
        self.assertEqual(InviteRequest.objects.count(), 5)


class OldInviteRequestTests(TestCase):
    def setUp(self):
        now = timezone.now()
        for email, days in (('old@example.com', 91), ('waiting@example.com', 89)):
            InviteRequest.objects.create(email=email)
            InviteRequest.objects.filter(email=email).update(created_at=now - timedelta(days=days))
        # An invite isn't a request: it stays until the owner removes it.
        AccountInvite.objects.create(email='invited@example.com')
        AccountInvite.objects.update(created_at=now - timedelta(days=200))

    def purge(self, *args):
        out = StringIO()
        call_command('purge_inactive_accounts', *args, stdout=out)
        return out.getvalue()

    def test_a_dry_run_counts_them_and_deletes_nothing(self):
        self.assertIn('1 old invite requests to delete (dry run)', self.purge())
        self.assertEqual(InviteRequest.objects.count(), 2)

    def test_requests_unanswered_for_90_days_are_deleted(self):
        self.purge('--execute')
        self.assertEqual(list(InviteRequest.objects.values_list('email', flat=True)), ['waiting@example.com'])
        self.assertTrue(AccountInvite.objects.filter(email='invited@example.com').exists())


class OwnerInviteListTests(TestCase):
    def setUp(self):
        cache.clear()
        self.owner = get_user_model().objects.create_user(username='owner@example.com', email='owner@example.com', password=PASSWORD)
        Athlete.objects.create(user=self.owner, name='Owner', role='admin')
        self.client.force_login(self.owner)

    def test_only_admins_reach_the_list(self):
        rider = get_user_model().objects.create_user(username='r@example.com', email='r@example.com', password=PASSWORD)
        Athlete.objects.create(user=rider, name='Rider')
        client = Client()
        client.force_login(rider)
        self.assertEqual(client.get('/api/admin/invites/').status_code, 403)
        self.assertEqual(client.post('/api/admin/invites/', {'email': 'x@example.com'}, content_type='application/json').status_code, 403)

    def test_add_an_invite_by_email_and_remove_it_while_unused(self):
        response = self.client.post('/api/admin/invites/', {'email': ' Friend@Example.com'}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual((response.json()['email'], response.json()['status']), ('friend@example.com', 'unused'))
        again = self.client.post('/api/admin/invites/', {'email': 'friend@example.com'}, content_type='application/json')
        self.assertEqual(again.json()['detail'], 'That email is already invited.')
        taken = self.client.post('/api/admin/invites/', {'email': 'owner@example.com'}, content_type='application/json')
        self.assertEqual(taken.json()['detail'], 'That email already has an account.')
        self.assertEqual(self.client.delete(f"/api/admin/invites/{response.json()['id']}/").status_code, 204)
        self.assertFalse(AccountInvite.objects.exists())

    def test_a_used_invite_cannot_be_removed(self):
        invite = AccountInvite.objects.create(email='owner@example.com', user=self.owner, used_at='2026-12-01T00:00Z')
        self.assertEqual(self.client.delete(f'/api/admin/invites/{invite.id}/').status_code, 400)
        self.assertTrue(AccountInvite.objects.exists())

    def test_invite_from_the_request_list_in_one_action(self):
        waiting = InviteRequest.objects.create(email='asker@example.com', note='Hi')
        InviteRequest.objects.create(email='other@example.com')
        listing = self.client.get('/api/admin/invites/').json()
        self.assertEqual([r['email'] for r in listing['requests']], ['asker@example.com', 'other@example.com'])
        response = self.client.post('/api/admin/invites/', {'request_id': waiting.id}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['email'], 'asker@example.com')
        listing = self.client.get('/api/admin/invites/').json()
        self.assertEqual([r['email'] for r in listing['requests']], ['other@example.com'])
        self.assertEqual([(i['email'], i['status']) for i in listing['invites']], [('asker@example.com', 'unused')])
        gone = self.client.post('/api/admin/invites/', {'request_id': waiting.id}, content_type='application/json')
        self.assertEqual(gone.status_code, 404)

    def test_dismiss_a_request(self):
        waiting = InviteRequest.objects.create(email='asker@example.com')
        self.assertEqual(self.client.delete(f'/api/admin/invite-requests/{waiting.id}/').status_code, 204)
        self.assertFalse(InviteRequest.objects.exists())
        self.assertEqual(self.client.delete(f'/api/admin/invite-requests/{waiting.id}/').status_code, 404)

    def test_the_sign_up_link_is_emailed_only_when_the_owner_asks(self):
        created = self.client.post('/api/admin/invites/', {'email': 'friend@example.com'}, content_type='application/json').json()
        self.assertEqual(len(mail.outbox), 0)
        response = self.client.post(f"/api/admin/invites/{created['id']}/email/")
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(response.json()['emailed_at'])
        self.assertIsNone(response.json()['asked_again_at'])
        self.assertEqual(mail.outbox[0].to, ['friend@example.com'])
        link = next(line for line in mail.outbox[0].body.splitlines() if '/signup?invite=' in line)
        # The link's token is what lets the invited rider sign up with the gate on.
        with self.settings(ACCOUNTS_INVITE_ONLY=True):
            response = Client().post('/api/auth/session/', {
                'action': 'register', 'email': 'friend@example.com', 'name': 'Friend', 'password': PASSWORD,
                'birth_year': 1990, 'health_consent': True, 'invite_token': link.split('invite=')[1]},
                content_type='application/json')
        self.assertEqual(response.status_code, 200)
