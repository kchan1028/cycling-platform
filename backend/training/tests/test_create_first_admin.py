"""create_first_admin: makes the one account a new database can't get through invite-only sign-up."""
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import Client, TestCase, override_settings

from training.models import Athlete

PASSWORD = 'Unique-Ride-734!'


@override_settings(ACCOUNTS_INVITE_ONLY=True)
class CreateFirstAdminTests(TestCase):
    def setUp(self):
        cache.clear()

    def create(self, email='Owner@Example.com', name='Owner', typed=(PASSWORD, PASSWORD)):
        out = StringIO()
        with patch('training.management.commands.create_first_admin.getpass', side_effect=typed):
            call_command('create_first_admin', email=email, name=name, stdout=out)
        return out.getvalue()

    def refused(self, reason, **options):
        with self.assertRaisesMessage(CommandError, reason):
            self.create(**options)

    def test_the_admin_can_sign_in_and_invite_and_the_password_is_not_printed(self):
        self.assertNotIn(PASSWORD, self.create())
        client = Client()
        login = client.post('/api/auth/session/', {'action': 'login', 'email': 'owner@example.com', 'password': PASSWORD},
                            content_type='application/json')
        self.assertEqual(login.status_code, 200)
        invite = client.post('/api/admin/invites/', {'email': 'friend@example.com'}, content_type='application/json')
        self.assertEqual(invite.status_code, 201)
        # Consent and a confirmed address are the person's own to give, not the command's.
        admin = Athlete.objects.get()
        self.assertFalse(admin.has_health_consent)
        self.assertIsNone(admin.email_verified_at)

    def test_only_the_first_admin(self):
        self.create()
        self.refused('already exists', email='second@example.com')
        self.assertEqual(get_user_model().objects.count(), 1)

    def test_an_admin_made_while_the_password_was_typed_wins(self):
        def typed(prompt):
            if 'again' in prompt:
                other = get_user_model().objects.create_user('other', email='other@example.com')
                Athlete.objects.create(user=other, name='Other', role='admin')
            return PASSWORD
        self.refused('already exists', typed=typed)
        self.assertEqual(Athlete.objects.get(role='admin').name, 'Other')
        self.assertFalse(get_user_model().objects.filter(email='owner@example.com').exists())

    def test_an_account_made_with_the_address_while_the_password_was_typed_is_left_alone(self):
        def typed(prompt):
            if 'again' in prompt:
                rider = get_user_model().objects.create_user('rider', email='owner@example.com')
                Athlete.objects.create(user=rider, name='Rider')
            return PASSWORD
        self.refused('An account with this email address already exists', typed=typed)
        self.assertEqual(get_user_model().objects.get().username, 'rider')
        self.assertEqual(Athlete.objects.get().role, 'athlete')

    def test_an_existing_account_is_left_alone(self):
        user = get_user_model().objects.create_user('rider', email='owner@example.com', password='Another-Pass-91!')
        rider = Athlete.objects.create(user=user, name='Rider')
        self.refused('already exists')
        rider.refresh_from_db(); user.refresh_from_db()
        self.assertEqual(rider.role, 'athlete')
        self.assertTrue(user.check_password('Another-Pass-91!'))

    def test_bad_input_creates_nothing(self):
        self.refused('valid email', email='not-an-email')
        self.refused('1 to 120', name='  ')
        self.refused('too short', typed=('short', 'short'))
        self.refused('don\'t match', typed=(PASSWORD, PASSWORD + 'x'))
        self.assertFalse(get_user_model().objects.exists())
