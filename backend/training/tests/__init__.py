from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from training.models import Athlete, Workout


@override_settings(STRAVA_CLIENT_ID='test', STRAVA_CLIENT_SECRET='test')
class AccountTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider', password='Ride-Better-482!')
        self.other = get_user_model().objects.create_user('other', password='Ride-Better-482!')
        consented = {'health_data_consent_at': timezone.now(), 'health_data_consent_version': 'test'}
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', **consented)
        self.other_athlete = Athlete.objects.create(user=self.other, name='Other', **consented)
        self.workout = Workout.objects.create(athlete=self.other_athlete, name='Private ride', scheduled_date='2026-09-13', workout_type='Endurance')
        self.client.force_login(self.user)

    def state(self):
        response = self.client.get('/api/strava/connect/')
        self.assertEqual(response.status_code, 200)
        return parse_qs(urlparse(response.json()['auth_url']).query)['state'][0]

    def test_login_register_logout_and_csrf(self):
        client = Client(enforce_csrf_checks=True)
        token = client.get('/api/auth/session/').json()['csrf_token']
        payload = {'action': 'register', 'email': 'newrider@example.com', 'name': 'New Rider', 'password': 'Unique-Ride-734!',
                   'birth_year': 1990, 'health_consent': True}
        self.assertEqual(client.post('/api/auth/session/', payload, content_type='application/json').status_code, 403)
        response = client.post('/api/auth/session/', payload, content_type='application/json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(Athlete.objects.filter(user__email='newrider@example.com').exists())
        token = response.json()['csrf_token']
        response = client.post('/api/auth/session/', {'action': 'logout'}, content_type='application/json', HTTP_X_CSRFTOKEN=token)
        self.assertIsNone(response.json()['user'])
        self.assertEqual(client.get('/api/dashboard/').status_code, 403)
        response = client.post('/api/auth/session/', {**payload, 'action': 'login'}, content_type='application/json', HTTP_X_CSRFTOKEN=response.json()['csrf_token'])
        self.assertEqual(response.json()['user']['email'], 'newrider@example.com')

    def test_data_is_private_and_tokens_are_hidden(self):
        self.assertEqual(self.client.get('/api/workouts/').json(), [])
        self.assertEqual(self.client.get(f'/api/export-workout/{self.workout.pk}/').status_code, 404)
        self.assertEqual(self.client.patch(f'/api/workouts/{self.workout.pk}/', {'name': 'changed'}, content_type='application/json').status_code, 404)
        profile = self.client.get('/api/dashboard/').json()['athlete']
        self.assertEqual(profile['id'], self.athlete.pk)
        self.assertNotIn('strava_access_token', profile)
        response = self.client.post('/api/workouts/', {'athlete': self.other_athlete.pk, 'name': 'Mine', 'scheduled_date': '2026-09-13', 'workout_type': 'Endurance'}, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['athlete'], self.athlete.pk)

    @patch('training.views.sync_athlete_activities', return_value={'status': 'success'})
    @patch('training.views.exchange_code_for_token', return_value={'athlete_id': 123, 'access_token': 'secret', 'refresh_token': 'refresh', 'expires_at': 1900000000})
    def test_callback_binds_to_user_and_rejects_replay(self, exchange, sync):
        state = self.state()
        response = self.client.get('/api/strava/callback/', {'state': state, 'code': 'valid'})
        self.assertEqual(response.status_code, 302)
        self.athlete.refresh_from_db()
        self.other_athlete.refresh_from_db()
        self.assertEqual(self.athlete.strava_athlete_id, 123)
        self.assertIsNone(self.other_athlete.strava_access_token)
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': state, 'code': 'valid'}).status_code, 400)
        exchange.assert_called_once()
        self.client.force_login(self.other)
        state = self.state()
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': state, 'code': 'valid'}).status_code, 409)

    @patch('training.views.exchange_code_for_token')
    def test_invalid_expired_and_other_session_state(self, exchange):
        state = self.state()
        other_client = Client()
        other_client.force_login(self.other)
        self.assertEqual(other_client.get('/api/strava/callback/', {'state': state, 'code': 'x'}).status_code, 400)
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': str(self.other_athlete.pk), 'code': 'x'}).status_code, 400)
        state = self.state()
        session = self.client.session
        session['strava_oauth'] = {**session['strava_oauth'], 'created': 0}
        session.save()
        self.assertEqual(self.client.get('/api/strava/callback/', {'state': state, 'code': 'x'}).status_code, 400)
        exchange.assert_not_called()

    def test_disconnect_only_affects_current_user(self):
        self.other_athlete.strava_access_token = 'other-secret'
        self.other_athlete.save()
        with patch('training.views.deauthorize') as deauthorize:
            self.assertEqual(self.client.post('/api/strava/disconnect/').status_code, 200)
        deauthorize.assert_called_once()
        self.other_athlete.refresh_from_db()
        self.assertEqual(self.other_athlete.strava_access_token, 'other-secret')

    def test_profile_update_validation_and_ownership(self):
        url = f'/api/athletes/{self.athlete.pk}/'
        response = self.client.patch(url, {
            'name': 'Updated Rider', 'ftp': 280, 'weight_kg': 72.5,
            'weekly_hours': 10, 'primary_goal': 'Gran Fondo',
            'a_race_date': '2027-05-15',
            'strava_athlete_id': 999,
        }, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.name, 'Updated Rider')
        self.assertEqual(self.athlete.ftp, 280)
        self.assertIsNone(self.athlete.strava_athlete_id)
        self.assertEqual(self.client.get(url).json()['a_race_date'], '2027-05-15')
        self.assertEqual(self.client.patch(
            f'/api/athletes/{self.other_athlete.pk}/',
            {'name': 'Changed'}, content_type='application/json',
        ).status_code, 404)
        for invalid in [{'ftp': 0}, {'weight_kg': 0}, {'weekly_hours': -1}, {'weekly_hours': 169}]:
            self.assertEqual(self.client.patch(url, invalid, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'a_race_date': None}, content_type='application/json').status_code, 200)

    def test_gender_and_category_estimate(self):
        url = f'/api/athletes/{self.athlete.pk}/'
        self.assertIsNone(self.client.get(url).json()['category_estimate']['category'])
        response = self.client.patch(url, {
            'gender': 'woman', 'ftp': 210, 'weight_kg': 60,
            'performance_data_confirmed': True,
        }, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['category_estimate']['category'], '2')
        self.assertEqual(response.json()['category_estimate']['watts_per_kg'], 3.5)
        response = self.client.patch(url, {'gender': 'man'}, content_type='application/json')
        self.assertEqual(response.json()['category_estimate']['category'], '3')
        response = self.client.patch(url, {'gender': 'nonbinary'}, content_type='application/json')
        self.assertIsNone(response.json()['category_estimate']['category'])
        self.assertEqual(self.client.patch(url, {'gender': 'invalid'}, content_type='application/json').status_code, 400)
        self.other_athlete.refresh_from_db()
        self.assertEqual(self.other_athlete.gender, '')

    def test_category_boundaries_and_unconfirmed_defaults(self):
        from training.services.category import BANDS, estimate_category
        for gender, bands in BANDS.items():
            self.athlete.gender = gender
            self.athlete.weight_kg = 100
            self.athlete.performance_data_confirmed = True
            for index, (label, lower) in enumerate(bands):
                self.athlete.ftp = max(1, lower * 100)
                self.assertEqual(estimate_category(self.athlete)['category'], label)
                if index:
                    self.athlete.ftp = lower * 100 - 1
                    self.assertEqual(estimate_category(self.athlete)['category'], bands[index - 1][0])
        self.athlete.performance_data_confirmed = False
        self.assertIsNone(estimate_category(self.athlete)['category'])

    def test_progression_counts_confirmed_days_and_reverses_rewards(self):
        from datetime import date, timedelta

        from training.services.gamification import TRACKS, training_progress
        today = date.today()
        def create(athlete, kind, day=today, **extra):
            return Workout.objects.create(athlete=athlete, name='Training', scheduled_date=day,
                workout_type=kind, duration_minutes=60, status='completed', **extra)
        for _, _, types, _ in TRACKS:
            create(self.athlete, types[0], completion_confirmed=True)
        sprint = create(self.athlete, 'Sprint', completion_confirmed=True)
        create(self.athlete, 'Sprint')  # sample or legacy completion
        create(self.athlete, 'Sprint', today + timedelta(days=1), completion_confirmed=True)
        create(self.other_athlete, 'Sprint', completion_confirmed=True)
        result = training_progress(self.athlete, today)
        self.assertEqual(result['total_xp'], 175)
        self.assertEqual(result['badges_earned'], 7)
        self.assertTrue(all(t['days'] == 1 for t in result['tracks']))
        # Repeated completion is idempotent.
        url = f'/api/workouts/{sprint.pk}/'
        for _ in range(2):
            self.assertEqual(self.client.patch(url, {'status': 'completed'}, content_type='application/json').status_code, 200)
        self.assertEqual(training_progress(self.athlete, today)['total_xp'], 175)
        self.athlete.workouts.filter(workout_type='Sprint').exclude(pk=sprint.pk).delete()
        self.client.patch(url, {'status': 'planned'}, content_type='application/json')
        self.assertEqual(training_progress(self.athlete, today)['tracks'][0]['days'], 0)

    def test_progression_milestones_and_read_only_confirmation(self):
        from datetime import date, timedelta

        from training.services.gamification import training_progress
        today = date.today()
        for offset in range(3):
            Workout.objects.create(athlete=self.athlete, name='VO2 session',
                workout_type='VO2', scheduled_date=today-timedelta(days=offset),
                duration_minutes=45, status='completed', completion_confirmed=True)
        track = training_progress(self.athlete, today)['tracks'][2]
        self.assertEqual(track['xp'], 75)
        self.assertEqual(track['level'], 2)
        self.assertEqual(track['next_goal'], 7)
        self.assertEqual(track['progress_percent'], 0)
        response = self.client.post('/api/workouts/', {
            'name': 'Uncompleted', 'workout_type': 'Sprint',
            'scheduled_date': str(today), 'status': 'planned', 'completion_confirmed': True,
        }, content_type='application/json')
        self.assertFalse(response.json()['completion_confirmed'])
        self.assertEqual(self.client.get('/api/performance/').json()['progression']['total_xp'], 75)

    def test_challenge_dates_follow_each_riders_stored_time_zone(self):
        from datetime import datetime, timezone as dt_tz
        from unittest.mock import patch
        from training.models import Athlete
        evening_utc = datetime(2026, 12, 12, 1, 0, tzinfo=dt_tz.utc)          # 5pm on 11 Dec in California, 10am on 12 Dec in Tokyo
        set_zone = lambda athlete, zone: Athlete.objects.filter(pk=athlete.pk).update(timezone=zone)
        one_day = {'name': 'Evening', 'track': 'sprint', 'starts_on': '2026-12-11', 'ends_on': '2026-12-11'}
        post = lambda body: self.client.post('/api/challenges/', body, content_type='application/json')
        set_zone(self.athlete, 'America/Los_Angeles')
        with patch('training.services.challenges.timezone.now', return_value=evening_utc):
            created = post(one_day)
            self.assertEqual((created.status_code, created.json()['status']), (201, 'active'))
            listed = {c['id']: c['status'] for c in self.client.get('/api/challenges/').json()}
            self.assertEqual(listed[created.json()['id']], 'active')                 # still the 11th there
            base = f"/api/challenges/{created.json()['id']}/"
            self.assertEqual(self.client.post(base + 'registration/').status_code, 200)
            for rider in [self.athlete, self.other_athlete]:
                Workout.objects.create(athlete=rider, name='Sprint', workout_type='Sprint', scheduled_date='2026-12-11',
                                       duration_minutes=30, status='completed', completion_confirmed=True)
            self.assertEqual(post({**one_day, 'starts_on': '2026-12-10'}).status_code, 400)   # before today in Los Angeles
            la_view = self.client.get(base + 'leaderboard/').json()['entries']
            # A Tokyo rider can't join: the 11th is over for them.
            set_zone(self.other_athlete, 'Asia/Tokyo')
            self.client.force_login(self.other)
            self.assertEqual(self.client.post(base + 'registration/').status_code, 400)
            entries = self.client.get(base + 'leaderboard/').json()['entries']
            self.assertEqual([(e['name'], e['xp']) for e in entries], [('Rider', 25)])
            self.assertEqual([(e['name'], e['xp']) for e in entries], [(e['name'], e['xp']) for e in la_view])   # same for every viewer
            self.assertEqual(post(one_day).status_code, 400)                          # already the 12th in Tokyo
            # The browser can't choose: a ?timezone= where it's still the 11th is ignored.
            self.assertEqual(self.client.post('/api/challenges/?timezone=Pacific/Pago_Pago', one_day,
                                              content_type='application/json').status_code, 400)
            set_zone(self.other_athlete, '')
            self.assertEqual(post(one_day).status_code, 400)                          # unset means UTC: also the 12th

    def test_a_rider_without_a_saved_zone_keeps_points_already_scored(self):
        from datetime import date, datetime, timezone as dt_tz
        from unittest.mock import patch
        from training.models import Challenge, ChallengeRegistration
        event = Challenge.objects.create(creator=self.athlete, name='Week', track='sprint',
                                         starts_on=date(2026, 12, 7), ends_on=date(2026, 12, 13))
        ChallengeRegistration.objects.create(challenge=event, athlete=self.athlete, joined_on=date(2026, 12, 7))
        Workout.objects.create(athlete=self.athlete, name='Sprint', workout_type='Sprint', scheduled_date='2026-12-12',
                               duration_minutes=30, status='completed', completion_confirmed=True)
        with patch('training.services.challenges.timezone.now', return_value=datetime(2026, 12, 11, 16, 0, tzinfo=dt_tz.utc)):
            # Already the 12th in Tokyo, where this (zone-less) rider rode: the ride still scores.
            self.assertEqual(self.client.get(f'/api/challenges/{event.id}/leaderboard/').json()['entries'][0]['xp'], 25)

    def test_a_profile_save_writes_only_the_fields_sent(self):
        from unittest.mock import patch
        from training.models import Athlete
        from training.serializers import AthleteSerializer
        real_save = Athlete.save
        def zone_changes_meanwhile(athlete, *args, **kwargs):
            Athlete.objects.filter(pk=athlete.pk).update(timezone='Asia/Tokyo')    # another tab, mid-request
            return real_save(athlete, *args, **kwargs)
        with patch.object(Athlete, 'save', zone_changes_meanwhile):
            self.client.patch(f'/api/athletes/{self.athlete.id}/', {'home_location': 'Denver'}, content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.home_location, self.athlete.timezone), ('Denver', 'Asia/Tokyo'))

    def test_profile_time_zone_must_be_a_real_zone(self):
        url = f'/api/athletes/{self.athlete.id}/'
        patch_zone = lambda zone: self.client.patch(url, {'timezone': zone}, content_type='application/json')
        self.assertEqual(patch_zone('Europe/Paris').json()['timezone'], 'Europe/Paris')
        for bad in ['Not/AZone', '../../etc/passwd', 'x' * 65]:
            self.assertEqual(patch_zone(bad).status_code, 400)
        self.assertEqual(patch_zone('').json()['timezone'], '')

    def test_browser_zone_fills_only_an_empty_time_zone(self):
        fill = lambda zone: self.client.post('/api/account/timezone/default/', {'timezone': zone}, content_type='application/json')
        from datetime import datetime, timezone as dt_tz
        from unittest.mock import patch
        with patch('training.services.challenges.timezone.now', return_value=datetime(2026, 12, 11, 16, 0, tzinfo=dt_tz.utc)):
            filled = fill('Asia/Tokyo').json()                                     # 1am on 12 Dec in Tokyo
        self.assertEqual(filled, {'timezone': 'Asia/Tokyo', 'today': '2026-12-12'})
        self.assertEqual(fill('America/Denver').json()['timezone'], 'Asia/Tokyo')    # a stored zone is never overwritten
        self.assertEqual(fill('Not/AZone').json()['timezone'], 'Asia/Tokyo')         # not stored; saved zone still returned
        zones = self.client.get('/api/account/timezones/').json()
        self.assertIn('America/Los_Angeles', zones)
        self.assertEqual(zones, sorted(zones))

    def test_challenge_registration_and_leaderboard(self):
        from datetime import timedelta

        from django.utils import timezone

        from training.models import ChallengeRegistration
        today = timezone.now().date()   # the server's date, not the test process's local one
        payload = {'name': 'Sprint week', 'track': 'sprint', 'starts_on': str(today), 'ends_on': str(today + timedelta(days=7))}
        response = self.client.post('/api/challenges/', payload, content_type='application/json')
        self.assertEqual(response.status_code, 201)
        event_id = response.json()['id']
        base = f'/api/challenges/{event_id}/'
        self.assertFalse(response.json()['registered'])
        self.assertEqual(self.client.get(base + 'leaderboard/').json()['entries'], [])
        for _ in range(2):
            self.assertEqual(self.client.post(base + 'registration/').status_code, 200)
        self.assertEqual(ChallengeRegistration.objects.filter(challenge_id=event_id).count(), 1)
        for athlete in [self.athlete, self.athlete, self.other_athlete]:
            Workout.objects.create(athlete=athlete, name='Sprint', workout_type='Sprint',
                scheduled_date=today, duration_minutes=30, status='completed', completion_confirmed=True)
        # Two days on: past the latest date anywhere (UTC+14) at any hour.
        Workout.objects.create(athlete=self.athlete, name='Future', workout_type='Sprint',
            scheduled_date=today+timedelta(days=2), duration_minutes=30, status='completed', completion_confirmed=True)
        entries = self.client.get(base + 'leaderboard/').json()['entries']
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]['xp'], 25)
        self.assertEqual(set(entries[0]), {'registration_id', 'name', 'is_you', 'xp', 'rank'})
        self.client.force_login(self.other)
        self.client.post(base + 'registration/')
        entries = self.client.get(base + 'leaderboard/').json()['entries']
        self.assertEqual([entry['rank'] for entry in entries], [1, 1])
        self.assertEqual(self.client.delete(base + 'registration/').status_code, 200)
        self.assertEqual(len(self.client.get(base + 'leaderboard/').json()['entries']), 1)
        self.client.logout()
        self.assertEqual(self.client.get('/api/challenges/').status_code, 403)

    def test_challenge_date_and_track_validation(self):
        from datetime import date, timedelta

        from training.models import Challenge
        today = date.today()
        payload = {'name': 'Test', 'track': 'all', 'starts_on': str(today), 'ends_on': str(today)}
        for changes in [{'track': 'fake'}, {'ends_on': str(today-timedelta(days=1))}, {'starts_on': str(today-timedelta(days=1))}]:
            self.assertEqual(self.client.post('/api/challenges/', {**payload, **changes}, content_type='application/json').status_code, 400)
        event = Challenge.objects.create(creator=self.athlete, name='Closed', track='all',
            starts_on=today-timedelta(days=4), ends_on=today-timedelta(days=1))
        self.assertEqual(self.client.post(f'/api/challenges/{event.pk}/registration/').status_code, 400)
        self.assertEqual(self.client.get('/api/challenges/999999/leaderboard/').status_code, 404)
