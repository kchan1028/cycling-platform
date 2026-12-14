"""Email is the login: registration, sign-in, uniqueness, password reset and
the path for accounts created with a username before email sign-in."""
from importlib import import_module

from django.apps import apps
from django.contrib.auth import get_user_model
from django.contrib.auth.forms import PasswordResetForm, SetPasswordForm
from django.contrib.auth.tokens import default_token_generator
from django.db import IntegrityError, transaction
from django.test import Client, RequestFactory, TestCase, modify_settings

from training.models import Athlete, CoachAthlete

PASSWORD = 'Unique-Ride-734!'


class EmailLoginTests(TestCase):
    def post(self, client=None, **payload):
        return (client or self.client).post('/api/auth/session/', payload, content_type='application/json')

    def register(self, email='Rider.One@Example.COM ', name='Rider One', password=PASSWORD, **extra):
        extra = {'birth_year': 1990, 'health_consent': True, **extra}
        return self.post(action='register', email=email, name=name, password=password, **extra)

    def login(self, email, password=PASSWORD):
        return self.post(Client(), action='login', email=email, password=password)

    def test_register_with_email_stores_it_normalized_as_the_login(self):
        response = self.register()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'rider.one@example.com')
        user = get_user_model().objects.get()
        self.assertEqual((user.email, user.username), ('rider.one@example.com', 'rider.one@example.com'))
        self.assertEqual((user.athlete.name, user.athlete.role), ('Rider One', 'athlete'))
        self.assertEqual(self.client.get('/api/dashboard/').status_code, 200)

    def test_register_validation(self):
        self.assertIn('valid email', self.register(email='not-an-email').json()['detail'])
        self.assertEqual(self.register(email='').status_code, 400)
        self.assertIn('name', self.register(name='  ').json()['detail'])
        self.assertEqual(self.register(email='x@example.com', password='short').status_code, 400)
        self.assertEqual(self.register(role='admin').status_code, 400)
        self.assertFalse(get_user_model().objects.exists())

    def test_login_with_email_is_case_insensitive(self):
        self.register()
        for typed in ('rider.one@example.com', 'RIDER.ONE@EXAMPLE.COM', '  Rider.One@example.com '):
            response = self.login(typed)
            self.assertEqual(response.status_code, 200, typed)
            self.assertEqual(response.json()['user']['email'], 'rider.one@example.com')

    def test_wrong_password_and_unknown_email_get_the_same_answer(self):
        self.register()
        wrong = self.login('rider.one@example.com', 'Wrong-Pass-999!')
        unknown = self.login('nobody@example.com')
        self.assertEqual((wrong.status_code, unknown.status_code), (400, 400))
        self.assertEqual(wrong.json(), unknown.json())
        self.assertEqual(wrong.json()['detail'], 'Incorrect email address or password.')

    def test_duplicate_email_is_rejected_in_any_case(self):
        self.register()
        response = self.post(Client(), action='register', email='RIDER.ONE@example.com', name='Copy', password=PASSWORD,
                             birth_year=1990, health_consent=True)
        self.assertEqual(response.status_code, 400)
        self.assertIn('already exists', response.json()['detail'])
        self.assertEqual(get_user_model().objects.count(), 1)

    def test_database_enforces_case_insensitive_unique_email(self):
        User = get_user_model()
        User.objects.create_user('a', email='same@example.com')
        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.create_user('b', email='SAME@example.com')
        # Accounts without an email are unaffected.
        User.objects.create_user('c')
        User.objects.create_user('d')

    def test_password_reset_finds_the_account_by_email(self):
        self.register()
        user = get_user_model().objects.get()
        self.assertEqual(list(PasswordResetForm().get_users('RIDER.ONE@example.com')), [user])
        token = default_token_generator.make_token(user)
        self.assertTrue(default_token_generator.check_token(user, token))
        form = SetPasswordForm(user, {'new_password1': 'Fresh-Climb-551!', 'new_password2': 'Fresh-Climb-551!'})
        self.assertTrue(form.is_valid(), form.errors)
        form.save()
        self.assertFalse(default_token_generator.check_token(user, token))
        self.assertEqual(self.login('Rider.One@example.com', 'Fresh-Climb-551!').status_code, 200)
        self.assertEqual(self.login('rider.one@example.com').status_code, 400)

    def test_page_loaded_before_the_switch_can_still_log_in(self):
        self.register()
        response = self.post(Client(), action='login', username='rider.one@example.com', password=PASSWORD)
        self.assertEqual(response.status_code, 200)

    def test_display_name_never_falls_back_to_the_email(self):
        user = get_user_model().objects.create_user('solo@example.com', email='solo@example.com', password=PASSWORD)
        self.client.force_login(user)
        self.client.get('/api/dashboard/')
        self.assertEqual(Athlete.objects.get(user=user).name, 'Athlete')


class ExistingAccountTests(TestCase):
    """Accounts created with a username keep working and can move to email."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('oldrider', password=PASSWORD)
        self.athlete = Athlete.objects.create(user=self.user, name='Old Rider')

    def post(self, client, **payload):
        return client.post('/api/auth/session/', payload, content_type='application/json')

    def test_username_login_and_existing_sessions_keep_working(self):
        response = self.post(Client(), action='login', email='oldrider', password=PASSWORD)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user'], {'id': self.user.pk, 'email': '', 'username': 'oldrider',
                                                   'email_verified': False, 'health_consent': False, 'coach_route_sharing': False, 'is_minor': False})
        # A session started by the stock backend before this change.
        client = Client()
        client.force_login(self.user, backend='django.contrib.auth.backends.ModelBackend')
        self.assertEqual(client.get('/api/dashboard/').status_code, 200)

    def test_adding_an_email_moves_the_account_to_email_login(self):
        client = Client()
        client.force_login(self.user, backend='django.contrib.auth.backends.ModelBackend')
        get_user_model().objects.create_user('someone', email='taken@example.com')

        self.assertEqual(self.post(client, action='change_email', email='new@example.com', password='nope').status_code, 400)
        taken = self.post(client, action='change_email', email='TAKEN@example.com', password=PASSWORD)
        self.assertEqual(taken.status_code, 400)
        self.assertIn('Another account', taken.json()['detail'])
        self.assertEqual(self.post(client, action='change_email', email='bad', password=PASSWORD).status_code, 400)

        response = self.post(client, action='change_email', email=' Old.Rider@Example.com', password=PASSWORD)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['user']['email'], 'old.rider@example.com')
        self.user.refresh_from_db()
        self.assertEqual((self.user.email, self.user.username), ('old.rider@example.com', 'old.rider@example.com'))
        # Same session, same athlete and data.
        self.assertEqual(client.get('/api/dashboard/').json()['athlete']['id'], self.athlete.pk)
        self.assertEqual(self.post(Client(), action='login', email='OLD.RIDER@example.com', password=PASSWORD).status_code, 200)
        self.assertEqual(self.post(Client(), action='login', email='oldrider', password=PASSWORD).status_code, 400)

    def test_change_email_requires_a_session(self):
        self.assertEqual(self.post(Client(), action='change_email', email='x@example.com', password=PASSWORD).status_code, 403)

    def test_migration_copies_email_usernames_without_creating_duplicates(self):
        User = get_user_model()
        copied = User.objects.create_user('Legacy@Example.com', password=PASSWORD)
        clash = User.objects.create_user('taken@example.com', password=PASSWORD)
        holder = User.objects.create_user('holder', email='taken@example.com', password='Holder-Pass-118!')
        invalid = User.objects.create_user('half@')
        import_module('training.migrations.0021_login_email').normalize_emails(apps, None)
        for user in (copied, clash, invalid, self.user):
            user.refresh_from_db()
        self.assertEqual(copied.email, 'legacy@example.com')
        self.assertEqual(copied.username, 'Legacy@Example.com')
        self.assertEqual((clash.email, invalid.email, self.user.email), ('', '', ''))

        def logs_in_as(typed, password):
            response = self.post(Client(), action='login', email=typed, password=password)
            return response.json()['user']['id'] if response.status_code == 200 else None
        self.assertEqual(logs_in_as('LEGACY@example.com', PASSWORD), copied.pk)
        self.assertEqual(logs_in_as('Legacy@Example.com', PASSWORD), copied.pk)
        # The clashing account keeps its username; the email's owner keeps the email.
        self.assertEqual(logs_in_as('taken@example.com', PASSWORD), clash.pk)
        self.assertEqual(logs_in_as('taken@example.com', 'Holder-Pass-118!'), holder.pk)
        self.assertIsNone(logs_in_as('taken@example.com', 'Wrong-Pass-999!'))


class InvitationAndPrivacyTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach_user = User.objects.create_user('coach@example.com', email='coach@example.com', password=PASSWORD)
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach Kim', role='coach')
        self.athlete_user = User.objects.create_user('ath@example.com', email='ath@example.com', password=PASSWORD)
        self.athlete = Athlete.objects.create(user=self.athlete_user, name='Ath', role='athlete')
        self.coach_client = Client(); self.coach_client.force_login(self.coach_user)
        self.athlete_client = Client(); self.athlete_client.force_login(self.athlete_user)

    def invite(self, **payload):
        return self.coach_client.post('/api/coach/athletes/', payload, content_type='application/json')

    def test_invite_by_email_any_case_and_legacy_username(self):
        self.assertEqual(self.invite(email='nobody@example.com').status_code, 404)
        self.assertEqual(self.invite(email='').status_code, 400)
        response = self.invite(email='ATH@example.com')
        self.assertEqual(response.status_code, 201)
        self.assertNotIn('ath@example.com', response.content.decode())
        legacy = Athlete.objects.create(user=get_user_model().objects.create_user('legacy'), name='Legacy', role='athlete')
        self.assertEqual(self.invite(email='legacy').json()['athlete_id'], legacy.pk)

    def test_emails_are_not_shown_to_coaches_or_athletes(self):
        self.invite(email='ath@example.com')
        mine = self.athlete_client.get('/api/my-coaches/')
        self.assertEqual(mine.json()['invitations'][0]['coach_name'], 'Coach Kim')
        self.assertNotIn('coach@example.com', mine.content.decode())
        CoachAthlete.objects.update(status='active')
        for path in ('/api/coach/athletes/', '/api/coach/invitations/', f'/api/coach/athletes/{self.athlete.pk}/workouts/'):
            self.assertNotIn('ath@example.com', self.coach_client.get(path).content.decode(), path)
        self.assertNotIn('coach@example.com', self.athlete_client.get('/api/my-coaches/').content.decode())

    # django.contrib.admin isn't in INSTALLED_APPS yet; this checks the
    # athlete admin is ready for when it is.
    @modify_settings(INSTALLED_APPS={'append': 'django.contrib.admin'})
    def test_admin_shows_and_searches_the_login_email(self):
        from django.contrib.admin.sites import AdminSite
        from training.admin import AthleteAdmin
        admin = AthleteAdmin(Athlete, AdminSite())
        self.assertEqual(admin.login(self.athlete), 'ath@example.com')
        legacy = Athlete.objects.create(user=get_user_model().objects.create_user('legacy'), name='Legacy')
        self.assertEqual(admin.login(legacy), 'legacy')
        results, _ = admin.get_search_results(RequestFactory().get('/'), Athlete.objects.all(), 'ATH@example')
        self.assertEqual(list(results), [self.athlete])
