"""Ranked calendar races shape the weekly plan: the next A race sets the season
blocks (the Profile date is the fallback), a B race tapers its own week, and a
C race changes nothing."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, Event
from training.services.coaching import planner
from training.services.coaching.persist import athlete_state
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import STALE, WEEK, steady


class RaceSeasonPlanTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('season-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', a_race_date=WEEK + timedelta(days=100))
        self.client.force_login(user)

    def race(self, days, priority, title='Race', athlete=None, **fields):
        return Event.objects.create(created_by=self.athlete, athlete=athlete or self.athlete, title=title,
                                    event_type=fields.pop('event_type', 'race'), priority=priority,
                                    event_date=WEEK + timedelta(days=days), **fields)

    def facts(self):
        return athlete_state(self.athlete, WEEK).facts

    def test_profile_date_is_the_goal_without_a_calendar_a_race(self):
        self.race(20, 'B')
        self.race(30, 'C')
        self.race(-7, 'A')  # already raced
        self.assertEqual(self.facts()['race_in_days'], 100)

    def test_the_next_calendar_a_race_replaces_the_profile_date(self):
        self.race(70, 'A', title='Nationals')
        self.race(49, 'A', title='Tour of the Hills', end_date=WEEK + timedelta(days=53))
        self.assertEqual(self.facts()['race_in_days'], 49)
        goal = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['goal_race']
        self.assertEqual(goal, {'title': 'Tour of the Hills', 'date': (WEEK + timedelta(days=49)).isoformat(),
                                'plan_date': (WEEK + timedelta(days=49)).isoformat()})

    def test_only_this_riders_ranked_races_count(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('other-rider'), name='Other')
        self.race(14, 'A', athlete=other)
        self.race(21, 'A', event_type='club')  # a stray rank on a non-race is ignored
        self.assertEqual(self.facts()['race_in_days'], 100)
        self.assertIsNone(self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['goal_race'])

    def test_a_b_race_this_week_is_recorded_and_next_week_is_not(self):
        self.race(9, 'B', title='Next week crit')
        self.assertIsNone(self.facts()['b_race_in_days'])
        self.race(4, 'B', title='Club crit')
        facts = self.facts()
        self.assertEqual((facts['b_race_in_days'], facts['b_race_title']), (4, 'Club crit'))


    def test_a_stage_race_counts_until_its_last_day(self):
        # Started the Saturday before this week, finishes on Tuesday.
        self.race(-2, 'A', title='Tour of the Hills', end_date=WEEK + timedelta(days=1))
        self.race(-1, 'B', title='Club stage race', end_date=WEEK + timedelta(days=2))
        facts = self.facts()
        self.assertEqual(facts['race_in_days'], 0)     # still the goal while it runs
        self.assertEqual((facts['b_race_in_days'], facts['b_race_title']), (0, 'Club stage race'))
        self.assertEqual(facts['race_days'], {-1: 'Tour of the Hills', 0: 'Tour of the Hills', 1: 'Tour of the Hills',
                                              2: 'Club stage race'})
        goal = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['goal_race']
        self.assertEqual((goal['title'], goal['date'], goal['plan_date']),
                         ('Tour of the Hills', (WEEK - timedelta(days=2)).isoformat(), WEEK.isoformat()))

    def test_race_days_cover_a_and_b_races_only(self):
        self.race(2, 'B', title='Club crit')
        self.race(3, 'C', title='Training race')   # trained through: changes nothing
        self.race(4, '', title='Unranked race')
        self.race(5, 'A', title='Club ride', event_type='club')
        self.assertEqual(self.facts()['race_days'], {2: 'Club crit'})


class RaceDayLayoutTests(TestCase):
    def test_no_session_on_a_race_day_and_no_hard_session_beside_it(self):
        race_day = 3   # Thursday
        state = build_state(steady(), STALE, WEEK, {'b_race': (WEEK + timedelta(days=race_day), 'Club crit'),
                                                     'race_days': {race_day: 'Club crit'}})
        plan = planner.build_plan(state, {'strength_per_week': 2, 'ride_days': [0, 1, 2, 3, 4, 5, 6]})
        generated = [s for s in plan.sessions if s.workout_type != 'Rest']
        self.assertNotIn(race_day, [s.day.weekday() for s in generated])   # no ride and no strength
        self.assertFalse([s for s in generated if s.hard and abs(s.day.weekday() - race_day) == 1])

    def test_a_race_just_outside_the_week_keeps_its_edge_day_easy(self):
        hard_days = lambda race_days: {s.day.weekday() for s in planner.build_plan(
            build_state(steady(), STALE, WEEK, {'race_days': race_days}), {'ride_days': [0, 1, 2, 3, 4, 5, 6]}).sessions if s.hard}
        self.assertIn(0, hard_days({}))                       # Monday is hard without the race
        self.assertNotIn(0, hard_days({-1: 'Sunday race'}))   # a race the Sunday before keeps it easy


class RaceInWeekChecksTests(TestCase):
    def test_a_race_counts_as_the_weeks_hard_effort_even_with_the_riders_own_rides_listed(self):
        state = build_state(steady(), STALE, WEEK, {'race_days': {3: 'Club crit'}})
        plan = planner.build_plan(state, own_rides=[{'day': 1, 'minutes': 60, 'hard': False, 'title': 'Spin'}])
        own = {(s.day.weekday(), s.title, s.hard) for s in plan.own_sessions}
        self.assertEqual(own, {(1, 'Spin', False), (3, 'Club crit', True)})

    def test_the_riders_own_workout_on_a_race_day_is_kept_as_it_is(self):
        state = build_state(steady(), STALE, WEEK, {'race_days': {3: 'Club crit'}})
        plan = planner.build_plan(state, fixed={3: 90}, fixed_hard=[], fixed_titles={3: 'Race warm-up and race'},
                                  own_rides=[{'day': 3, 'minutes': 90, 'hard': False, 'title': 'Race warm-up and race'}])
        own = [(s.day.weekday(), s.title, s.duration_minutes) for s in plan.own_sessions]
        self.assertEqual(own, [(3, 'Race warm-up and race', 90)])
        generated = [s for s in plan.sessions if s.workout_type != 'Rest']
        self.assertNotIn(3, [s.day.weekday() for s in generated])
        self.assertFalse([s for s in generated if s.hard and s.day.weekday() in (2, 4)])


class BRaceTaperTests(TestCase):
    def objective(self, **profile):
        return planner.choose_objective(build_state(steady(), STALE, WEEK, profile))

    def test_a_b_race_tapers_its_week_inside_a_build_block(self):
        build = self.objective(a_race_date=WEEK + timedelta(days=49))
        self.assertEqual(build[0], 'threshold_development')
        key, reason = self.objective(a_race_date=WEEK + timedelta(days=49), b_race=(WEEK + timedelta(days=5), 'Club crit'))
        self.assertEqual(key, 'race_preparation')
        self.assertEqual(reason, 'Your B race, Club crit, is in 5 days, so this week is a short taper.')
        self.assertEqual(self.objective(b_race=(WEEK, 'Club crit'))[1],
                         'Your B race, Club crit, is today, so this week is a short taper.')

    def test_a_b_race_tapers_even_without_recent_riding(self):
        key, _ = planner.choose_objective(build_state([], STALE, WEEK, {'b_race': (WEEK + timedelta(days=5), 'Club crit')}))
        self.assertEqual(key, 'race_preparation')

    def test_an_a_race_taper_comes_before_a_b_race(self):
        key, reason = self.objective(a_race_date=WEEK + timedelta(days=10), b_race=(WEEK + timedelta(days=2), 'Club crit'))
        self.assertEqual(key, 'race_preparation')
        self.assertEqual(reason, 'Your target race is in 10 days.')

    def test_a_b_race_taper_cuts_the_weeks_volume(self):
        state = lambda **profile: build_state(steady(), STALE, WEEK, profile)
        normal = planner.target_minutes(state(), self.objective()[0])
        taper = planner.target_minutes(state(), self.objective(b_race=(WEEK + timedelta(days=5), 'Club crit'))[0])
        self.assertLess(taper, normal)
