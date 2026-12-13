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

TODAY = week_start_for(timezone.localdate()) + timedelta(days=2)   # a Wednesday this week
FIRST = week_start_for(TODAY)


class SeasonPlanTests(TestCase):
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
