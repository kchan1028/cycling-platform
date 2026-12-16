"""A coach compares the whole team: compliance and goal races for everyone,
training numbers only for athletes who gave health-data consent."""
from datetime import datetime, time, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Event, PerformanceGoal, Workout
from training.services import coach_email
from training.services.challenges import athlete_today, athlete_zone
from training.services.interval_results import save as save_interval_result


class TeamReportTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.coach_user = users.create_user('team-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.ada = Athlete.objects.create(user=users.create_user('ada'), name='Ada', weight_kg=60,
                                          health_data_consent_at=timezone.now())
        self.bea = Athlete.objects.create(user=users.create_user('bea'), name='Bea')
        for athlete in (self.ada, self.bea):
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        self.client.force_login(self.coach_user)

    def report(self, **params):
        return self.client.get('/api/coach/team/', params)

    def test_each_athlete_has_compliance_and_a_goal_race_and_numbers_only_with_consent(self):
        today = athlete_today(self.ada)
        session = {'athlete': self.ada, 'workout_type': 'Endurance', 'duration_minutes': 60}
        Workout.objects.create(name='Done', scheduled_date=today - timedelta(days=3), status='completed', **session)
        Workout.objects.create(name='Missed', scheduled_date=today - timedelta(days=2), **session)
        Workout.objects.create(name='Too old', scheduled_date=today - timedelta(weeks=4), **session)   # 29 days ago
        Workout.objects.create(name='Draft', scheduled_date=today - timedelta(days=1), is_draft=True, **session)
        Workout.objects.create(name='Rest', scheduled_date=today - timedelta(days=1), athlete=self.ada, workout_type='Rest')
        Workout.objects.create(name='Later', scheduled_date=today + timedelta(days=1), **session)
        Workout.objects.create(name='Done today', scheduled_date=today, status='completed', **session)
        Workout.objects.create(name='Still to ride today', scheduled_date=today, **session)
        Event.objects.create(created_by=self.ada, athlete=self.ada, title='Nationals', event_type='race', priority='A',
                             event_date=today + timedelta(days=40))
        Activity.objects.create(athlete=self.ada, name='Ride', sport_type='Ride', duration_seconds=5400,
                                started_at=timezone.now() - timedelta(days=2), training_load=80,
                                best_efforts={'power': {'1200': {'value': 270}}})
        Activity.objects.create(athlete=self.ada, name='Old', sport_type='Ride', duration_seconds=3600,
                                started_at=timezone.now() - timedelta(days=120), best_efforts={'power': {'1200': {'value': 330}}})
        Activity.objects.create(athlete=self.bea, name='Ride', sport_type='Ride', duration_seconds=3600,
                                started_at=timezone.now() - timedelta(days=1), training_load=60)

        data = self.report().json()
        self.assertEqual(data['weeks'], 4)
        ada, bea = data['athletes']
        self.assertEqual(ada['athlete']['name'], 'Ada')
        self.assertEqual(ada['compliance'], {'completed': 2, 'planned': 3})
        self.assertEqual(ada['next_a_race'], {'title': 'Nationals', 'date': (today + timedelta(days=40)).isoformat()})
        performance = ada['performance']
        self.assertEqual((performance['hours'], performance['best_20min_watts'], performance['best_20min_wkg']), (1.5, 270, 4.5))
        self.assertGreater(performance['fitness'], 0)
        self.assertEqual((bea['consent'], bea['performance'], bea['next_a_race']), (False, None, None))

    def test_workout_quality_matches_the_calendar_and_digest_and_obeys_consent(self):
        today = athlete_today(self.ada)
        zone = athlete_zone(self.ada)
        now = datetime.combine(today, time(12), tzinfo=zone)

        def recorded_session(name, days_ago, seconds, below=None, **fields):
            day = today - timedelta(days=days_ago)
            ride = Activity.objects.create(
                athlete=self.ada, name=f'{name} ride', sport_type='Ride', duration_seconds=seconds,
                started_at=datetime.combine(day, time(9), tzinfo=zone),
            )
            workout = Workout.objects.create(
                athlete=self.ada, name=name, workout_type='Threshold', scheduled_date=day,
                duration_minutes=60, target_intensity=.95, completed_activity=ride, **fields,
            )
            if below is not None:
                save_interval_result(workout, ride, [{
                    'step': {'kind': 'work', 'duration': {'seconds': 600}}, 'target_bands': {'power': {}},
                    'target_time': {'power': {'below_seconds': below, 'within_seconds': 0,
                                              'above_seconds': 600 - below}},
                }], 'fit', 0, self.ada.health_data_consent_at, now - timedelta(days=1))
            return ride

        ride = recorded_session('Threshold', 1, 3600, below=480)
        recorded_session('Above target', 2, 3600, below=0)
        recorded_session('Shortened', 3, 2400)
        recorded_session('As planned', 7, 3600)
        recorded_session('Today', 0, 3600, below=600)
        recorded_session('Old', 8, 3600, below=600)
        recorded_session('Draft', 1, 3600, below=600, is_draft=True)
        Workout.objects.create(athlete=self.ada, name='Unrecorded', workout_type='Endurance',
                               scheduled_date=today - timedelta(days=1), status='completed')

        ada, bea = self.report(weeks=1).json()['athletes']
        quality = ada['workout_quality']
        self.assertEqual(quality['counts'], {'on_plan': 1, 'partly': 1, 'off_plan': 2})
        self.assertEqual([(row['ride_id'], row['below_percent']) for row in quality['under_target']], [(ride.id, 80)])
        self.assertIsNone(bea['workout_quality'])
        self.assertEqual(self.report(weeks=12).json()['athletes'][0]['workout_quality'], quality)

        digest = coach_email.digest(self.coach, now)
        self.assertEqual(len(digest), 1)
        _, items = digest[0]
        path = f'/coaching/{self.ada.id}/rides/{ride.id}'
        self.assertIn(('Workout quality over the previous 7 days. 1 on plan, 1 partly on plan, 2 off plan.',
                       f'/coaching/{self.ada.id}'), items)
        self.assertEqual([href for _, href in items if '/rides/' in href], [path])
        self.assertIn(f'href="{settings.FRONTEND_URL.rstrip("/")}{path}"', coach_email.html_body(digest))

        self.coach.coach_email_checked_at = now
        self.assertEqual(coach_email.digest(self.coach, now), [])
        Athlete.objects.filter(pk=self.ada.pk).update(health_data_consent_at=None)
        self.assertIsNone(self.report().json()['athletes'][0]['workout_quality'])
        self.coach.coach_email_checked_at = None
        self.assertEqual(coach_email.digest(self.coach, now), [])

    def test_goal_and_power_profile_match_the_athlete_pages_and_obey_consent(self):
        def ride(athlete, days_ago, **watts):
            Activity.objects.create(athlete=athlete, name='Ride', sport_type='Ride', duration_seconds=3600,
                                    started_at=timezone.now() - timedelta(days=days_ago),
                                    best_efforts={'power': {str(s): {'value': w} for s, w in watts.items()}})

        # A time trial shape with 5 s as the limiter (as in the power profile tests); an older block is not read.
        ride(self.ada, 3, **{'5': 900, '60': 480})
        ride(self.ada, 5, **{'300': 340, '1200': 300})
        ride(self.ada, 8, **{'1200': 250})
        ride(self.ada, 120, **{'5': 2000})
        target_date = athlete_today(self.ada) + timedelta(days=90)
        for athlete in (self.ada, self.bea):
            PerformanceGoal.objects.create(athlete=athlete, metric='p1200', target=320, target_date=target_date, set_by=athlete)
        cid = Athlete.objects.create(user=get_user_model().objects.create_user('cid'), name='Cid',
                                     health_data_consent_at=timezone.now())
        CoachAthlete.objects.create(coach=self.coach, athlete=cid, status='active')

        ada, bea, cid_row = self.report().json()['athletes']
        page = self.client.get(f'/api/coach/athletes/{self.ada.id}/goal/').json()
        self.assertEqual(ada['goal'], {'metric': 'p1200', 'target': 320, 'target_date': target_date.isoformat(),
                                       'status': page['status']})
        self.assertEqual(ada['power_profile'], {'judged': True, 'type': 'time_trial', 'type_label': 'Time trial or climbing',
                                                'limiters': [{'seconds': 5, 'duration': '5 s'}]})
        latest = self.client.get(f'/api/coach/athletes/{self.ada.id}/power-profile/').json()['periods'][0]
        self.assertEqual((latest['type'], latest['limiters']), ('time_trial', [5]))
        # Without consent nothing is shared, goal or profile; with it, no goal and too few rides say so.
        self.assertEqual((bea['goal'], bea['power_profile']), (None, None))
        self.assertEqual((cid_row['goal'], cid_row['power_profile']), (None, {'judged': False, 'reason': 'few_rides'}))

    def test_more_rides_add_no_queries_to_the_team_report(self):
        def ride(days_ago):
            Activity.objects.create(athlete=self.ada, name='Ride', sport_type='Ride', duration_seconds=3600,
                                    started_at=timezone.now() - timedelta(days=days_ago),
                                    best_efforts={'power': {'5': {'value': 900}, '1200': {'value': 300}}})

        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        PerformanceGoal.objects.create(athlete=self.ada, metric='p1200', target=320,
                                       target_date=athlete_today(self.ada) + timedelta(days=90), set_by=self.ada)
        ride(2)
        with CaptureQueriesContext(connection) as few:
            self.report()
        for days in (3, 4, 5, 6, 40, 80, 150):
            ride(days)
        with CaptureQueriesContext(connection) as many:
            self.report()
        self.assertEqual(len(many), len(few))

    def test_only_coaches_and_sensible_windows(self):
        self.assertEqual(self.report(weeks=0).status_code, 400)
        self.assertEqual(self.report(weeks=13).status_code, 400)
        self.assertEqual(self.report(weeks='month').status_code, 400)
        self.assertEqual(self.report(weeks=12).status_code, 200)
        CoachAthlete.objects.filter(athlete=self.bea).update(status='pending')
        self.assertEqual([row['athlete']['name'] for row in self.report().json()['athletes']], ['Ada'])
        self.client.force_login(self.ada.user)
        self.assertEqual(self.report().status_code, 403)
