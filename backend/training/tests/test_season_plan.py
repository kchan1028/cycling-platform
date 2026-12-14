"""The season as a plan: every week from this one to the goal race, with its
block, target time, planned sessions, races, camps and FTP tests."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Event, TrainingWeek, Workout
from training.services.coaching.persist import week_start_for
from training.services.coaching.season_plan import season_plan
from training.tests.test_weekly_plan import steady

# The views take "today" in the rider's time zone, UTC for these riders (none is set), not the
# server's TIME_ZONE: the two can be in different weeks late on a Sunday in America.
TODAY = week_start_for(timezone.now().date()) + timedelta(days=2)   # a Wednesday this week
FIRST = week_start_for(TODAY)


class RiderWithRidesTests(TestCase):
    """A rider with steady recent rides and helpers to add races and camps."""
    def setUp(self):
        user = get_user_model().objects.create_user('s@example.com', email='s@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='S', health_data_consent_at=timezone.now())
        shift = FIRST - steady()[-1].started_at.date() - timedelta(days=1)
        for a in steady():
            Activity.objects.create(athlete=self.athlete, name=a.name, sport_type=a.sport_type, duration_seconds=a.moving_seconds,
                                    distance_km=a.distance_m / 1000, started_at=timezone.make_aware(a.started_at + shift))

    def event(self, kind, offset_days, **fields):
        day = FIRST + timedelta(days=offset_days)
        return Event.objects.create(created_by=self.athlete, athlete=self.athlete, event_type=kind, title=fields.pop('title', kind),
                                    event_date=day, **fields)


class SeasonPlanTests(RiderWithRidesTests):
    def test_no_goal_race_no_season(self):
        self.assertEqual(season_plan(self.athlete, TODAY), {'race': None, 'weeks': [], 'truncated': False})

    def test_every_week_to_the_race_with_its_block(self):
        self.event('race', 10 * 7 + 5, title='Nationals', priority='A')
        plan = season_plan(self.athlete, TODAY)
        self.assertEqual(plan['race']['title'], 'Nationals')
        weeks = plan['weeks']
        self.assertEqual(len(weeks), 11)
        self.assertEqual((weeks[0]['week_start'], weeks[-1]['week_start']), (FIRST.isoformat(), (FIRST + timedelta(weeks=10)).isoformat()))
        self.assertEqual([weeks[i]['block']['key'] for i in (0, 6, 9, 10)], ['build', 'peak', 'taper', 'taper'])
        self.assertTrue(all(w['target_estimated'] and w['target_minutes'] > 0 for w in weeks))
        self.assertIn('Nationals', [r['title'] for r in weeks[-1]['races']])

    def test_planned_sessions_races_camps_and_tests_land_in_their_week(self):
        self.event('race', 4 * 7, title='Goal', priority='A')
        self.event('race', 7 + 5, title='Club race', priority='C')
        self.event('altitude_camp', 2 * 7, title='Camp', end_date=FIRST + timedelta(days=2 * 7 + 9))
        Workout.objects.create(athlete=self.athlete, scheduled_date=FIRST + timedelta(days=8), name='FTP test', workout_type='Threshold',
                               duration_minutes=60, target_intensity=0.9, plan={'session_type': 'ftp_test'})
        weeks = season_plan(self.athlete, TODAY)['weeks']
        self.assertEqual(weeks[1]['ftp_tests'], 1)
        self.assertEqual(weeks[1]['planned_minutes'], 60)
        self.assertGreater(weeks[1]['planned_load'], 0)
        self.assertEqual([r['title'] for r in weeks[1]['races']], ['Club race'])
        self.assertEqual([c['kind'] for c in weeks[2]['camps']], ['altitude'])
        self.assertEqual([c['kind'] for c in weeks[3]['camps']], ['altitude'])   # a camp across two weeks shows in both

    def test_a_generated_week_shows_its_own_target(self):
        self.event('race', 6 * 7, priority='A')
        TrainingWeek.objects.create(athlete=self.athlete, week_start=FIRST, objective='maintain', analysis={'target_minutes': 345})
        first = season_plan(self.athlete, TODAY)['weeks'][0]
        self.assertEqual((first['target_minutes'], first['target_estimated']), (345, False))

    def test_the_profile_race_date_works_without_a_calendar_race(self):
        self.athlete.a_race_date = FIRST + timedelta(weeks=3)
        self.athlete.save()
        plan = season_plan(self.athlete, TODAY)
        self.assertEqual((plan['race']['title'], len(plan['weeks'])), ('Race date in Profile', 4))

    def test_a_race_earlier_this_week_is_over(self):
        self.event('race', 0, title='Monday race', priority='A')
        self.event('race', 5 * 7, title='Next goal', priority='A')
        self.assertEqual(season_plan(self.athlete, FIRST + timedelta(days=1))['race']['title'], 'Next goal')

    def test_a_race_beyond_a_year_is_marked_truncated(self):
        self.event('race', 60 * 7, priority='A')
        plan = season_plan(self.athlete, TODAY)
        self.assertEqual(len(plan['weeks']), 52)
        self.assertTrue(plan['truncated'])

    def test_a_stage_race_keeps_its_last_week(self):
        self.event('race', 3 * 7 + 6, title='Tour', priority='A', end_date=FIRST + timedelta(days=4 * 7 + 1))
        weeks = season_plan(self.athlete, TODAY)['weeks']
        self.assertEqual(weeks[-1]['week_start'], (FIRST + timedelta(weeks=4)).isoformat())
        self.assertIn('Tour', [r['title'] for r in weeks[-1]['races']])

    def test_the_api_leaves_out_load_without_consent(self):
        self.event('race', 3 * 7, priority='A')
        self.client.force_login(self.athlete.user)
        self.assertIsNotNone(self.client.get('/api/season-plan/').json()['weeks'][0]['planned_load'])
        self.athlete.health_data_consent_at = None
        self.athlete.save()
        week = self.client.get('/api/season-plan/').json()['weeks'][0]
        self.assertEqual((week['planned_load'], week['target_minutes']), (None, None))   # nothing from recorded riding


class CoachWeekTargetTests(RiderWithRidesTests):
    """A coach sets a week's target time in the athlete's season plan, and
    generating that week aims for it."""
    def setUp(self):
        super().setUp()
        from training.models import CoachAthlete
        coach_user = get_user_model().objects.create_user('c@example.com', email='c@example.com', password='x')
        self.coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.athlete, status='active')
        self.event('race', 6 * 7, title='Goal', priority='A')
        self.client.force_login(coach_user)
        self.url = f'/api/coach/athletes/{self.athlete.pk}/season-plan/'

    def patch(self, week_start, hours):
        return self.client.patch(self.url, {'week_start': week_start, 'hours': hours}, content_type='application/json')

    def test_a_coach_target_shows_in_the_season(self):
        week = (FIRST + timedelta(weeks=2)).isoformat()
        weeks = self.patch(week, 7.5).json()['weeks']
        self.assertEqual((weeks[2]['target_minutes'], weeks[2]['coach_target'], weeks[2]['target_estimated']), (450, 450, False))
        self.assertIsNone(self.patch(week, None).json()['weeks'][2]['coach_target'])

    def test_a_generated_week_shows_what_it_was_built_to(self):
        self.patch(FIRST.isoformat(), 10)
        TrainingWeek.objects.create(athlete=self.athlete, week_start=FIRST, objective='maintain', analysis={'target_minutes': 360})
        first = self.client.get(self.url).json()['weeks'][0]
        self.assertEqual((first['target_minutes'], first['coach_target']), (360, 600))

    def test_generating_the_week_aims_for_the_coach_target(self):
        from training.services.coaching.persist import generate
        self.patch(FIRST.isoformat(), 3)
        self.athlete.refresh_from_db()
        plan, _ = generate(self.athlete, FIRST, save=False)
        self.assertEqual(plan.target_minutes, 180)

    def test_bad_requests_change_nothing(self):
        for week, hours in (('soon', 5), (FIRST.isoformat(), 0), (FIRST.isoformat(), 41), (FIRST.isoformat(), '5'),
                            (FIRST.isoformat(), True), ((FIRST - timedelta(weeks=1)).isoformat(), 5)):
            self.assertEqual(self.patch(week, hours).status_code, 400, (week, hours))
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.week_targets, {})

    def test_hours_must_be_sent_and_the_body_must_be_an_object(self):
        self.patch(FIRST.isoformat(), 5)
        self.assertEqual(self.client.patch(self.url, {'week_start': FIRST.isoformat()}, content_type='application/json').status_code, 400)
        for body in ('[]', '"x"', 'null'):
            self.assertEqual(self.client.patch(self.url, body, content_type='application/json').status_code, 400, body)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.week_targets, {FIRST.isoformat(): 300})

    def test_a_recovery_week_keeps_its_own_target(self):
        from training.services.coaching import planner
        from training.services.coaching.persist import athlete_state
        state = athlete_state(self.athlete, FIRST)
        easy = planner.build_plan(state, {'focus': 'easy'}).target_minutes
        self.assertEqual(planner.build_plan(state, {'focus': 'easy', 'coach_target': 40 * 60}).target_minutes, easy)

    def test_only_the_athletes_coach(self):
        other = get_user_model().objects.create_user('o@example.com', email='o@example.com', password='x')
        Athlete.objects.create(user=other, name='Other', role='coach')
        self.client.force_login(other)
        self.assertEqual(self.patch(FIRST.isoformat(), 5).status_code, 404)
        self.client.force_login(self.athlete.user)
        self.assertEqual(self.patch(FIRST.isoformat(), 5).status_code, 403)
