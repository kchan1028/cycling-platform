"""A rider with no rides in the last 8 weeks says where they're starting from
(longest recent ride, rides per week, usual ride length) and the week is
planned from that instead of a fixed default."""
from datetime import datetime, time, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.coaching import planner
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import STALE, WEEK, steady

START = {'longest_minutes': 75, 'rides_per_week': 2, 'ride_minutes': 50}


def rides(plan):
    return [s for s in plan.sessions if s.session_type not in ('rest', 'strength')]


class PlannerTests(TestCase):
    def test_the_week_follows_the_riders_answers(self):
        plan = planner.build_plan(build_state([], STALE, WEEK), {'starting_point': START})
        self.assertEqual(plan.target_minutes, 90)   # 2 rides x 50 min, in 15-minute steps
        self.assertEqual(len(rides(plan)), 2)
        self.assertLessEqual(max(s.duration_minutes for s in rides(plan)), 75)
        long_check = next(c for c in plan.load_checks if c.label == 'Long ride')
        self.assertIn('you said you could do now', long_check.recent)

    def test_an_hours_limit_still_caps_the_riding_days(self):
        start = {'longest_minutes': 90, 'rides_per_week': 7, 'ride_minutes': 60}
        plan = planner.build_plan(build_state([], STALE, WEEK), {'starting_point': start, 'hours': 1})
        self.assertLessEqual(len(rides(plan)), 2)
        self.assertLessEqual(sum(s.duration_minutes for s in rides(plan)), 60)
        # The layout itself plans no more days than the time fills (30 min each).
        roles = planner.layout(build_state([], STALE, WEEK), 'rebuild_consistency', {'starting_point': start}, 60)
        self.assertEqual(sum(role != 'rest' for role in roles.values()), 2)

    def test_short_rides_keep_the_volume_and_days_asked_for(self):
        one = planner.build_plan(build_state([], STALE, WEEK), {'starting_point': {
            'longest_minutes': 30, 'rides_per_week': 1, 'ride_minutes': 30}})
        self.assertEqual(one.target_minutes, 30)
        four = {'longest_minutes': 45, 'rides_per_week': 4, 'ride_minutes': 30}
        roles = planner.layout(build_state([], STALE, WEEK), 'rebuild_consistency', {'starting_point': four}, 120)
        self.assertEqual(sum(role != 'rest' for role in roles.values()), 4)

    def test_the_long_ride_is_the_longest_ride_of_the_week(self):
        # Two 60-minute rides a week: the long ride used to come out at 45 min
        # next to a 75-minute midweek ride while still called the longest.
        start = {'longest_minutes': 75, 'rides_per_week': 2, 'ride_minutes': 60}
        plan = planner.build_plan(build_state([], STALE, WEEK), {'starting_point': start})
        long = next(s for s in rides(plan) if s.why.startswith('Longest ride of the week'))
        self.assertEqual(long.duration_minutes, max(s.duration_minutes for s in rides(plan)))
        self.assertEqual(sum(s.duration_minutes for s in rides(plan)), 120)   # the week's time is kept

    def test_recent_riding_wins_over_the_answers(self):
        state = build_state(steady(), STALE, WEEK)
        self.assertEqual(planner.build_plan(state, {'starting_point': START}).target_minutes,
                         planner.build_plan(state, {}).target_minutes)

    def test_no_answers_keeps_the_default_week(self):
        self.assertEqual(planner.build_plan(build_state([], STALE, WEEK), {}).target_minutes, planner.NO_DATA_MINUTES)


class ApiTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('new@example.com', email='new@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='New')
        self.client.force_login(user)

    def generate(self, prefs):
        return self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': prefs},
                                content_type='application/json')

    def test_a_rider_with_no_rides_can_plan_from_their_answers(self):
        self.assertTrue(self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['needs_starting_point'])
        self.assertEqual(self.generate({}).status_code, 400)
        response = self.generate({'starting_point': START})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['preferences']['starting_point'], START)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_preferences['starting_point'], START)
        # Later weeks reuse the saved answers.
        later = self.client.post('/api/training-week/generate/', {'start': (WEEK + timedelta(days=7)).isoformat()},
                                 content_type='application/json')
        self.assertEqual(later.status_code, 200, later.content)

    def test_recent_rides_need_no_answers(self):
        for a in steady():
            Activity.objects.create(athlete=self.athlete, name=a.name, sport_type=a.sport_type,
                                    started_at=timezone.make_aware(a.started_at), duration_seconds=a.moving_seconds,
                                    distance_km=a.distance_m / 1000)
        self.assertFalse(self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['needs_starting_point'])

    def test_only_an_old_ride_also_needs_answers(self):
        Activity.objects.create(athlete=self.athlete, name='Spring ride', sport_type='Ride', duration_seconds=3600,
                                distance_km=30, started_at=timezone.make_aware(datetime.combine(WEEK - timedelta(weeks=12), time(9))))
        self.assertTrue(self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['needs_starting_point'])
        self.assertEqual(self.generate({}).status_code, 400)
        self.assertEqual(self.generate({'starting_point': START}).status_code, 200)

    def test_bad_answers_are_refused(self):
        for bad in ([], {'longest_minutes': 75}, {**START, 'rides_per_week': 0}, {**START, 'ride_minutes': 301}, {**START, 'ride_minutes': 20},
                    {**START, 'longest_minutes': True}, {**START, 'rides_per_week': 2.5}):
            self.assertEqual(self.generate({'starting_point': bad}).status_code, 400, bad)
        self.assertFalse(self.athlete.training_weeks.exists())
