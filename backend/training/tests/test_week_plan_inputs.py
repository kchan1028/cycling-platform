"""The rider's inputs for this week: focus, hours available, long-ride day
and target race date shape the generated week, within the safety rules."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.coaching import budget, planner, sessions
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import HR, STALE, WEEK, d, ride, steady
from training.views.training_week import clean_preferences


def plan(acts=None, **prefs):
    return planner.build_plan(build_state(steady() if acts is None else acts, STALE, WEEK, {}), prefs)


def build_short_longest():
    """Plenty of weekly riding (two rides most days), but no ride longer than an hour."""
    return [ride(d(-day), 60, relative_effort=50, avg_hr=135) for day in range(1, 57) if day % 7 not in (0, 3)
            for _ in range(2)]


def spike():
    return steady() + [ride(d(-1 - i), 150, relative_effort=200, avg_hr=170, avg_watts=260) for i in range(5)]


class FocusTests(TestCase):
    def test_build_focus_sets_the_objective_and_says_why(self):
        week = plan(focus='build')
        self.assertEqual(week.objective, 'progressive_overload')
        self.assertIn('You asked for a week that builds fitness.', week.objective_reason)

    def test_easy_focus_always_applies(self):
        self.assertEqual(plan(focus='easy').objective, 'recovery')
        self.assertEqual(plan(spike(), focus='easy').objective, 'recovery')

    def test_spike_comes_before_a_build_week(self):
        week = plan(spike(), focus='build')
        self.assertEqual(week.objective, 'recovery')
        self.assertIn('That comes first', week.objective_reason)

    def test_build_does_not_replace_rebuilding(self):
        from training.tests.test_weekly_plan import rebuilding
        self.assertEqual(plan(rebuilding(), focus='build').objective, 'rebuild_consistency')
        self.assertEqual(plan(rebuilding(), focus='easy').objective, 'recovery')

    def test_no_recent_riding_only_allows_easy(self):
        self.assertEqual(plan([], focus='build').objective, 'aerobic_base')
        self.assertEqual(plan([], focus='easy').objective, 'recovery')

    def test_auto_keeps_the_data_choice(self):
        self.assertEqual(plan(focus='auto').objective, plan().objective)

    def test_focus_replaces_the_season_block(self):
        state = build_state(steady(), STALE, WEEK, {'a_race_date': WEEK + timedelta(days=49)})
        self.assertFalse(planner.build_plan(state, {'focus': 'maintain'}).season_applied)


class HoursAndLongDayTests(TestCase):
    def test_hours_cap_the_week(self):
        capped = plan(hours=2)
        self.assertLess(capped.target_minutes, plan().target_minutes)
        self.assertEqual(capped.target_minutes, 120)

    def test_hours_cap_the_generated_rides(self):
        week = plan(hours=1, ride_days=[1, 2, 3, 4, 5, 6])
        rides = sum(s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest'))
        self.assertLessEqual(rides, 60)

    def test_hours_hold_when_they_match_the_target(self):
        week = plan([], hours=1, ride_days=[1, 3, 5])
        self.assertLessEqual(sum(s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest')), 60)

    def test_own_rides_come_off_the_exact_hours(self):
        state = build_state(steady(), STALE, WEEK, {})
        week = planner.build_plan(state, {'hours': 2.6, 'ride_days': [2, 5]}, fixed={0: 40})
        generated = sum(s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest'))
        self.assertGreaterEqual(generated, 60)            # 156 - 40 = 116 minutes left, not 150 - 40
        self.assertLessEqual(generated, 116)

    def test_no_limit_keeps_every_chosen_day(self):
        for prefs in ({}, {'hours': 30}):
            week = plan([], ride_days=[0, 1, 2, 3, 4, 5, 6], **prefs)
            self.assertEqual(len([s for s in week.sessions if s.session_type not in ('strength', 'rest')]), 7, prefs)

    def test_binding_hours_keep_the_hard_session(self):
        week = plan(focus='build', ride_days=[1, 2, 4, 6], hours=3)
        rides = [s for s in week.sessions if s.session_type not in ('strength', 'rest')]
        self.assertIn('threshold', {s.session_type for s in rides})
        self.assertLessEqual(sum(s.duration_minutes for s in rides), 180)
        hard = max(s.duration_minutes for s in rides if s.session_type == 'threshold')
        longest = max(s.duration_minutes for s in rides if s.session_type != 'threshold')
        self.assertGreaterEqual(longest, hard, rides)    # the long ride is not cut below the session

    def test_a_loose_hours_limit_keeps_the_automatic_split(self):
        split = lambda **kw: [(s.day, s.duration_minutes) for s in plan([], focus='easy', ride_days=[1, 5], **kw).sessions]
        self.assertEqual(split(hours=30), split())

    def test_decimal_hours_keep_every_minute(self):
        self.assertEqual(plan([], hours=2.05).target_minutes, 123)

    def test_hours_shorten_the_long_ride_before_dropping_a_day(self):
        week = plan([], focus='easy', hours=2, ride_days=[1, 3, 5, 6], long_day=5)
        rides = {s.day.weekday(): s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest')}
        self.assertEqual(set(rides), {1, 3, 5, 6}, rides)
        self.assertLessEqual(sum(rides.values()), 120)

    def test_a_small_hours_limit_still_fits_a_ride(self):
        state = build_state(steady(), STALE, WEEK, {})
        week = planner.build_plan(state, {'hours': 1, 'ride_days': [2, 5], 'long_day': 5}, fixed={0: 30})
        rides = [s for s in week.sessions if s.session_type not in ('strength', 'rest')]
        self.assertTrue(rides)
        self.assertLessEqual(sum(s.duration_minutes for s in rides), 30)

    def test_hours_equal_to_the_target_still_fit_a_ride(self):
        state = build_state(steady(), STALE, WEEK, {})
        target = planner.target_minutes(state, planner.choose_objective(state)[0])
        week = planner.build_plan(state, {'hours': target / 60, 'ride_days': [2, 5]}, fixed={0: target - 30})
        self.assertTrue([s for s in week.sessions if s.session_type not in ('strength', 'rest')])

    def test_shortening_is_retried_after_a_drop(self):
        week = plan([], focus='easy', hours=2, ride_days=[0, 1, 2, 5, 6], long_day=5)
        rides = {s.day.weekday(): s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest')}
        self.assertEqual(len(rides), 4, rides)
        self.assertLessEqual(sum(rides.values()), 120)

    def test_hours_never_raise_the_target(self):
        self.assertEqual(plan(hours=30).target_minutes, plan().target_minutes)

    def test_long_day_moves_the_long_ride(self):
        week = plan(long_day=6, ride_days=[1, 3, 5, 6])
        longest = max((s for s in week.sessions if s.session_type != 'strength'), key=lambda s: s.duration_minutes)
        self.assertEqual(longest.day.weekday(), 6)


    def test_any_long_day_keeps_the_weekend_available(self):
        days = {s.day.weekday() for s in plan(long_day=0, rest_days=[1, 2, 3, 4, 5]).sessions
                if s.session_type not in ('strength', 'rest')}
        self.assertEqual(days, {0, 6})


    def test_blocked_days_come_off_standing_riding_days(self):
        week = plan(ride_days=[1, 3, 5], rest_days=[1])
        days = {s.day.weekday() for s in week.sessions if s.session_type not in ('strength', 'rest')}
        self.assertNotIn(1, days)
        self.assertTrue(days <= {3, 5})

    def test_long_day_becomes_a_riding_day(self):
        days = {s.day.weekday() for s in plan(ride_days=[1, 3], long_day=6).sessions
                if s.session_type not in ('strength', 'rest')}
        self.assertIn(6, days)

    def test_standing_riding_days_are_saved_unchanged(self):
        prefs = clean_preferences({'ride_days': [1, 3, 5], 'rest_days': [1]})
        self.assertEqual(prefs['ride_days'], [1, 3, 5])


    def test_chosen_long_day_gets_the_longest_ride(self):
        week = plan(focus='easy', ride_days=[1, 6], long_day=6)
        rides = {s.day.weekday(): s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest')}
        # At least as long as any other ride (it can't pass the longest recent ride).
        self.assertEqual(rides[6], max(rides.values()), rides)

    def test_ride_after_the_long_day_is_not_longer(self):
        week = plan(build_short_longest(), ride_days=[2, 5, 6], long_day=5)
        rides = {s.day.weekday(): s.duration_minutes for s in week.sessions if s.session_type not in ('strength', 'rest')}
        self.assertLessEqual(rides[6], rides[5], rides)

    def test_a_loose_hours_limit_changes_nothing(self):
        state = build_state(steady(), STALE, WEEK, {})
        free = planner.build_plan(state, {}, fixed={0: 60})
        loose = planner.build_plan(build_state(steady(), STALE, WEEK, {}), {'hours': 30}, fixed={0: 60})
        self.assertEqual([(s.day, s.duration_minutes) for s in loose.sessions], [(s.day, s.duration_minutes) for s in free.sessions])

    def test_small_week_trades_the_hard_session_for_the_long_ride(self):
        # 2 hours: the threshold session (61 min) and a long ride at least as long don't both fit.
        week = plan(ride_days=[2, 6], long_day=6, hours=2)
        rides = {s.day.weekday(): (s.session_type, s.duration_minutes) for s in week.sessions
                 if s.session_type not in ('strength', 'rest')}
        self.assertEqual(rides[2][0], 'endurance', rides)
        self.assertGreaterEqual(rides[6][1], rides[2][1], rides)
        # A bigger week keeps its hard session.
        self.assertIn('threshold', {s.session_type for s in plan(ride_days=[2, 6], long_day=6).sessions})
        # Short recent rides cap the long ride, not the week's time: the session stays.
        short = lambda hours: {s.session_type for s in plan(build_short_longest(), focus='build', ride_days=[2, 6],
                                                             long_day=6, hours=hours).sessions}
        self.assertIn('threshold', short(2.5))      # long ride at the 60-minute recent cap
        self.assertNotIn('threshold', short(1.75))  # the budget, not history, made it short

    def test_tired_monday_does_not_take_the_only_open_slot(self):
        acts = [a for a in steady() if a.day != d(-1)] + [ride(d(-1), 180, relative_effort=220, avg_hr=168, avg_watts=250)]
        state = build_state(acts, STALE, WEEK, {})
        # Thursday is the rider's own ride; Monday is farther from it than Saturday.
        week = planner.build_plan(state, {'ride_days': [0, 5], 'long_day': 0, 'hours': 2}, fixed={3: 60})
        rides = {s.day.weekday(): s.session_type for s in week.sessions if s.session_type not in ('strength', 'rest')}
        self.assertIn(5, rides, rides)

    def test_hours_cap_keeps_the_chosen_long_day(self):
        week = plan(focus='easy', hours=1, ride_days=[0, 2, 4], long_day=0)
        self.assertIn(0, {s.day.weekday() for s in week.sessions if s.session_type not in ('strength', 'rest')})

    def test_long_ride_grows_without_losing_week_time(self):
        roles = {1: 'endurance', 3: 'endurance', 6: 'long'}
        alloc = {1: ('endurance', {'duration_min': 75}), 3: ('endurance', {'duration_min': 75}),
                 6: ('endurance', {'duration_min': 60})}
        result = budget._long_stays_longest(alloc, roles, 6, 60, 75)
        got = {d: p['duration_min'] for d, (_, p) in result.items()}
        self.assertEqual(sum(got.values()), 210, got)
        self.assertEqual(got[6], 75)
        self.assertLessEqual(max(got[1], got[3]), 75)
        # A recent longest ride off the 15-minute grid moves only what's needed.
        odd = budget._long_stays_longest({2: ('endurance', {'duration_min': 75}), 6: ('endurance', {'duration_min': 45})},
                                          {2: 'endurance', 6: 'long'}, 6, 45, 61)
        self.assertEqual((odd[6][1]['duration_min'], odd[2][1]['duration_min']), (61, 59))
        # Time the capped long ride can't take goes to shorter easy rides.
        spread = budget._long_stays_longest(
            {1: ('endurance', {'duration_min': 90}), 5: ('endurance', {'duration_min': 60}), 6: ('endurance', {'duration_min': 30})},
            {1: 'endurance', 5: 'long', 6: 'after_long'}, 5, 60, 60)
        self.assertEqual({d: p['duration_min'] for d, (_, p) in spread.items()}, {1: 60, 5: 60, 6: 60})

    def test_small_week_keeps_the_hard_session_when_easy_time_can_move(self):
        # 3 hours over three days: the ride after the long one can give time, so the
        # long ride matches the threshold session and both stay.
        week = plan(ride_days=[2, 5, 6], long_day=5, hours=3)
        rides = {s.day.weekday(): (s.session_type, s.duration_minutes) for s in week.sessions
                 if s.session_type not in ('strength', 'rest')}
        self.assertEqual(rides[2][0], 'threshold', rides)
        self.assertGreaterEqual(rides[5][1], rides[2][1], rides)
        self.assertLessEqual(sum(m for _, m in rides.values()), 180)

    def test_small_week_drops_an_easy_day_before_the_hard_session(self):
        week = plan(ride_days=[2, 5, 6], long_day=5, hours=2.5)
        rides = {s.day.weekday(): (s.session_type, s.duration_minutes) for s in week.sessions
                 if s.session_type not in ('strength', 'rest')}
        self.assertEqual(rides[2][0], 'threshold', rides)
        self.assertGreaterEqual(rides[5][1], rides[2][1], rides)
        self.assertLessEqual(sum(m for _, m in rides.values()), 150)

    def test_a_recovery_spin_goes_before_the_hard_session(self):
        state = build_state(steady(), STALE, WEEK, {})
        ctx = planner.targets_context(state)
        roles = {d: 'rest' for d in range(7)}
        roles.update({2: 'hard_mid', 4: 'recovery', 5: 'long'})
        alloc = budget.allocate(roles, 135, state, 'progressive_overload', ctx)
        new_roles, new_alloc = budget.small_week_keeps_long_ride(roles, alloc, 135, state, 'progressive_overload', ctx)
        self.assertEqual(new_roles[2], 'hard_mid', new_roles)
        self.assertEqual(new_roles[4], 'rest', new_roles)
        self.assertLessEqual(budget.generated_minutes(new_alloc, ctx), 135)

    def test_review_warning_counts_done_rides(self):
        week = plan(hours=3, ride_days=[2, 5])
        week.done_minutes = 60
        day = next(s.day for s in week.sessions if s.session_type not in ('strength', 'rest'))
        reviewed = planner.apply_review(week, {'sessions': {day.isoformat(): {
            'session_type': 'endurance', 'params': {'duration_min': 150}}}})
        self.assertTrue([c for c in reviewed.load_checks if c.label == 'Your hours'])

    def test_no_day_is_dropped_when_the_session_goes_anyway(self):
        state = build_state(steady(), STALE, WEEK, {})
        ctx = planner.targets_context(state)
        roles = {d: 'rest' for d in range(7)}
        roles.update({2: 'hard_mid', 4: 'endurance', 5: 'long'})
        alloc = budget.allocate(roles, 120, state, 'progressive_overload', ctx)
        new_roles, _ = budget.small_week_keeps_long_ride(roles, alloc, 120, state, 'progressive_overload', ctx)
        self.assertEqual({d: r for d, r in new_roles.items() if r != 'rest'}, {2: 'endurance', 4: 'endurance', 5: 'long'})

    def test_monday_long_day_waits_after_a_hard_sunday(self):
        # Sunday's only ride is long and hard.
        acts = [a for a in steady() if a.day != d(-1)] + [ride(d(-1), 180, relative_effort=220, avg_hr=168, avg_watts=250)]
        week = plan(acts, long_day=0, ride_days=[0, 2, 5])
        monday = [s for s in week.sessions if s.day.weekday() == 0 and s.session_type != 'strength']
        self.assertEqual(monday[0].session_type, 'recovery')

    def test_fixed_rides_keep_the_chosen_long_day(self):
        state = build_state(steady(), STALE, WEEK, {})
        target = planner.target_minutes(state, planner.choose_objective(state)[0])
        week = planner.build_plan(state, {'ride_days': [1, 5, 6], 'long_day': 1}, fixed={0: target - 60})
        self.assertIn(1, {s.day.weekday() for s in week.sessions if s.session_type not in ('strength', 'rest')})


class CoachReviewTests(TestCase):
    def test_a_review_past_the_riders_hours_is_flagged(self):
        week = plan(hours=2, ride_days=[2, 5])
        day = next(s.day for s in week.sessions if s.session_type not in ('strength', 'rest'))
        reviewed = planner.apply_review(week, {'sessions': {day.isoformat(): {
            'session_type': 'endurance', 'params': {'duration_min': 180}}}})
        check = [c for c in reviewed.load_checks if c.label == 'Your hours']
        self.assertEqual(len(check), 1)
        self.assertEqual(check[0].status, 'watch')
        self.assertFalse([c for c in planner.apply_review(plan(hours=10), {}).load_checks if c.label == 'Your hours'])
        # Exactly at a decimal limit is not an overrun.
        exact = plan(hours=2.05, ride_days=[5])
        day = next(s.day for s in exact.sessions if s.session_type not in ('strength', 'rest'))
        at_limit = planner.apply_review(exact, {'sessions': {day.isoformat(): {
            'session_type': 'endurance', 'params': {'duration_min': 123}}}})
        self.assertFalse([c for c in at_limit.load_checks if c.label == 'Your hours'])


class CleanPreferencesTests(TestCase):
    def test_defaults(self):
        self.assertEqual(clean_preferences({}), {'rest_days': [], 'ride_days': [], 'strength_per_week': 0,
                                                 'focus': 'auto', 'hours': None, 'long_day': None, 'ftp_test': False})

    def test_rejects_bad_values(self):
        for bad in ({'focus': 'race'}, {'focus': False}, {'focus': 0}, {'focus': []}, {'hours': 0}, {'hours': 31}, {'hours': True}, {'hours': '5'},
                    {'long_day': 7}, {'rest_days': [True]}, {'ride_days': [False]}, {'strength_per_week': True}, {'long_day': 2, 'rest_days': [2]}):
            with self.assertRaises(ValueError, msg=bad):
                clean_preferences(bad)


class SignedInRiderTests(TestCase):
    """A rider with steady recent rides, signed in to the API."""
    def setUp(self):
        user = get_user_model().objects.create_user('kc@example.com', email='kc@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='KC', health_data_consent_at=timezone.now())
        for a in steady():
            Activity.objects.create(athlete=self.athlete, name=a.name, sport_type=a.sport_type,
                                    started_at=timezone.make_aware(a.started_at), duration_seconds=a.moving_seconds,
                                    distance_km=a.distance_m / 1000)
        self.client.force_login(user)


class RaceDateApiTests(SignedInRiderTests):
    def post(self, race_date):
        return self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'race_date': race_date},
                                content_type='application/json')

    def test_race_date_saves_to_the_profile(self):
        race = (WEEK + timedelta(days=49)).isoformat()
        response = self.post(race)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['race_date'], race)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.a_race_date.isoformat(), race)
        self.assertIsNone(self.post('').json()['race_date'])

    def test_bad_race_date_changes_nothing(self):
        race = WEEK + timedelta(days=49)
        self.athlete.a_race_date = race
        self.athlete.save()
        for bad in ('soon', False, 0, [], {}):
            self.assertEqual(self.post(bad).status_code, 400, bad)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.a_race_date, race)

    def test_each_generated_week_shows_its_own_inputs(self):
        for start, focus in ((WEEK, 'build'), (WEEK + timedelta(days=7), 'easy')):
            self.client.post('/api/training-week/generate/', {'start': start.isoformat(), 'preferences': {'focus': focus}},
                             content_type='application/json')
        earlier = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()
        self.assertEqual(earlier['preferences']['focus'], 'build')

    def test_a_new_week_resets_one_week_inputs(self):
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': {
            'focus': 'build', 'hours': 5, 'rest_days': [2], 'strength_per_week': 1}}, content_type='application/json')
        later = self.client.get('/api/training-week/', {'start': (WEEK + timedelta(days=14)).isoformat()}).json()
        self.assertEqual((later['preferences']['focus'], later['preferences']['hours']), ('auto', None))
        self.assertEqual((later['preferences']['rest_days'], later['preferences']['strength_per_week']), ([2], 1))

    def test_generate_without_inputs_uses_the_weeks_defaults(self):
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': {'focus': 'build', 'hours': 5}},
                         content_type='application/json')
        later = (WEEK + timedelta(days=14)).isoformat()
        week = self.client.post('/api/training-week/generate/', {'start': later}, content_type='application/json').json()['week']
        self.assertEqual((week['analysis']['preferences']['focus'], week['analysis']['preferences']['hours']), ('auto', None))

    def test_done_rides_count_toward_the_hours_on_a_rebuild(self):
        body = {'start': WEEK.isoformat(), 'preferences': {'hours': 3, 'ride_days': [1, 3, 5]}}
        self.client.post('/api/training-week/generate/', body, content_type='application/json')
        week = self.athlete.training_weeks.get(week_start=WEEK)
        ride = week.sessions.exclude(workout_type__in=('Rest', 'Strength')).order_by('-duration_minutes').first()
        ride.completed_activity = self.athlete.activities.first()
        ride.save()
        self.client.post('/api/training-week/generate/', body, content_type='application/json')
        rides = week.sessions.exclude(workout_type__in=('Rest', 'Strength'))
        self.assertLessEqual(sum(w.duration_minutes for w in rides), 180)

    def test_latest_generated_week_carries_standing_choices(self):
        later, earlier = (WEEK + timedelta(days=7)).isoformat(), WEEK.isoformat()
        for start, rest in ((later, [2]), (earlier, [4])):
            self.client.post('/api/training-week/generate/', {'start': start, 'preferences': {'rest_days': rest}},
                             content_type='application/json')
        new = self.client.get('/api/training-week/', {'start': (WEEK + timedelta(days=21)).isoformat()}).json()
        self.assertEqual(new['preferences']['rest_days'], [4])
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_preferences['rest_days'], [4])

    def test_an_earlier_week_shows_the_current_standing_choices(self):
        for start, rest, focus in ((WEEK, [4], 'build'), (WEEK + timedelta(days=7), [2], 'easy')):
            self.client.post('/api/training-week/generate/', {'start': start.isoformat(), 'preferences': {
                'rest_days': rest, 'focus': focus}}, content_type='application/json')
        earlier = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['preferences']
        self.assertEqual((earlier['rest_days'], earlier['focus']), ([2], 'build'))

    def test_an_older_week_never_supplies_a_standing_choice(self):
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': {
            'long_day': 6, 'focus': 'build'}}, content_type='application/json')
        # Legacy profile copied from a plan_week week that had no long-ride day.
        Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences={'rest_days': [1]})
        earlier = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['preferences']
        self.assertNotIn('long_day', earlier)
        self.assertEqual((earlier['rest_days'], earlier['focus']), ([1], 'build'))

    def test_partial_inputs_keep_the_other_standing_choices(self):
        from training.services.coaching.persist import generate
        self.athlete.plan_preferences = {'long_day': 2, 'strength_per_week': 2}
        self.athlete.save()
        # The plan_week command sends no long-ride day.
        plan, _ = generate(self.athlete, WEEK, {'rest_days': [0], 'ride_days': [], 'strength_per_week': 1})
        rides = [s for s in plan.sessions if s.session_type not in ('rest', 'strength')]
        self.assertEqual(max(rides, key=lambda s: s.duration_minutes).day.weekday(), 2)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_preferences, {'long_day': 2, 'strength_per_week': 1, 'rest_days': [0], 'ride_days': []})

    def test_partial_inputs_keep_a_choice_changed_while_planning(self):
        from training.services.coaching.persist import generate
        self.athlete.plan_preferences = {'long_day': 4}
        self.athlete.save()
        # The rider picks Sunday after this copy of the profile was read.
        Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences={'long_day': 6})
        plan, _ = generate(self.athlete, WEEK, {'rest_days': [0]})
        rides = [s for s in plan.sessions if s.session_type not in ('rest', 'strength')]
        self.assertEqual(max(rides, key=lambda s: s.duration_minutes).day.weekday(), 6)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_preferences, {'long_day': 6, 'rest_days': [0]})


    def test_direct_generation_resets_one_week_inputs(self):
        from training.services.coaching.persist import generate
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': {'focus': 'build', 'hours': 2}},
                         content_type='application/json')
        _, week = generate(self.athlete, WEEK + timedelta(days=14))
        self.assertEqual((week.analysis['preferences']['focus'], week.analysis['preferences']['hours']), ('auto', None))


class RiderFtpTests(SignedInRiderTests):
    """The FTP the rider enters on This Week (typed or from a 20-minute test)
    is used for planning over Strava's and the profile's, until cleared."""
    def setUp(self):
        super().setUp()
        self.athlete.training_zones = {'source': 'strava', 'ftp': 200, 'ftp_is_estimated': True}
        self.athlete.save()

    def post_ftp(self, ftp):
        return self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'ftp': ftp},
                                content_type='application/json')

    def plan_uses(self):
        from training.services.coaching.persist import zones_for
        self.athlete.refresh_from_db()
        return zones_for(self.athlete).ftp

    def test_the_entered_ftp_beats_strava_and_leaves_the_profile(self):
        body = self.post_ftp(285).json()
        self.assertEqual((body['ftp'], body['strava_ftp']), (285, 200))
        self.assertEqual(self.plan_uses(), 285)
        self.assertEqual((self.athlete.ftp, self.athlete.performance_data_confirmed), (250, False))
        week = self.athlete.training_weeks.get(week_start=WEEK)
        self.assertEqual(week.analysis['ftp_status'], 'current')

    def test_clearing_goes_back_to_strava(self):
        self.post_ftp(285)
        self.assertIsNone(self.post_ftp(None).json()['ftp'])
        self.assertEqual(self.plan_uses(), 200)

    def test_clearing_goes_back_to_a_confirmed_profile_ftp(self):
        self.athlete.training_zones, self.athlete.performance_data_confirmed = None, True
        self.athlete.save()
        self.assertEqual(self.post_ftp(285).json()['profile_ftp'], 250)
        self.assertEqual(self.plan_uses(), 285)
        self.post_ftp(None)
        self.assertEqual(self.plan_uses(), 250)

    def test_heart_rate_only_strava_zones_fall_back_to_the_profile_ftp(self):
        self.athlete.training_zones = {'source': 'strava', 'hr_zones': [[0, 120], [120, 140], [140, 155], [155, 170], [170, None]]}
        self.athlete.performance_data_confirmed = True
        self.athlete.save()
        self.post_ftp(285)
        self.post_ftp(None)
        from training.services.coaching.persist import zones_for
        self.athlete.refresh_from_db()
        zones = zones_for(self.athlete)
        self.assertEqual((zones.ftp, zones.hr_zones), (250, [[0, 120], [120, 140], [140, 155], [155, 170], [170, None]]))

    def test_clearing_with_nothing_else_leaves_no_ftp(self):
        self.athlete.training_zones = None
        self.athlete.save()
        self.post_ftp(285)
        body = self.post_ftp(None).json()
        self.assertEqual((body['ftp'], body['profile_ftp']), (None, None))
        self.assertIsNone(self.plan_uses())

    def test_bad_ftp_changes_nothing(self):
        for bad in (0, 2001, 250.5, '250', True, []):
            self.assertEqual(self.post_ftp(bad).status_code, 400, bad)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
        self.assertFalse(self.athlete.training_weeks.exists())


class FtpChangeRebuildsTargetsTests(SignedInRiderTests):
    """A week planned on heart rate (Strava's FTP was only an estimate) gets power targets for the
    sessions still to ride once the rider sets their own FTP; ridden sessions keep what they had."""
    def setUp(self):
        super().setUp()
        self.athlete.training_zones = {'source': 'strava', 'ftp': 275, 'ftp_is_estimated': True, 'hr_zones': HR}
        self.athlete.save()
        response = self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat()},
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.week = self.athlete.training_weeks.get(week_start=WEEK)
        self.assertEqual(self.week.analysis['targets']['mode'], 'hr')

    def rides(self):
        return [w for w in self.week.sessions.order_by('scheduled_date')
                if (w.plan or {}).get('session_type') not in ('rest', 'strength')]

    def target_types(self, workout):
        def walk(steps):
            for s in steps:
                yield from walk(s['steps']) if s['kind'] == 'repeat' else [s['target']['type']]
        return set(walk(workout.structure['steps']))

    def test_setting_an_ftp_turns_heart_rate_targets_into_power(self):
        ridden, *ahead = self.rides()
        self.assertTrue(ahead)
        ridden.status = 'completed'
        ridden.save(update_fields=['status'])
        ahead[0].name = 'My own title'
        ahead[0].save(update_fields=['name'])
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            response = self.client.post('/api/training-week/ftp/', {'start': WEEK.isoformat(), 'ftp': 240},
                                        content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.week.refresh_from_db()
        self.assertEqual((self.week.analysis['targets']['mode'], self.week.analysis['targets']['ftp']), ('power', 240))
        ridden.refresh_from_db()
        self.assertIn('hr_bpm', self.target_types(ridden))
        for workout in ahead:
            workout.refresh_from_db()
            self.assertNotIn('hr_bpm', self.target_types(workout), workout.name)
            self.assertIn(' W)', workout.plan['guidance']['power'])
        self.assertEqual(ahead[0].name, 'My own title')

    def test_power_stays_secondary_but_in_watts_while_heart_rate_leads(self):
        tempo = sessions.build('tempo', sessions.defaults('tempo'), {'mode': 'hr', 'hr_zones': HR, 'ftp': 225})[0]
        work = next(s for s in tempo['steps'] if s['kind'] == 'repeat')['steps'][0]
        self.assertEqual(work['target']['type'], 'hr_bpm')
        self.assertIn('Power 171–191 W (76–85% FTP)', work['instruction'])
        self.assertEqual(sessions.guidance('tempo', {'mode': 'hr', 'hr_zones': HR, 'ftp': 225})['power'],
                         '76–85% FTP (171–191 W) from your FTP of 225 W')


class ProfileFtpTests(SignedInRiderTests):
    """The plan uses the FTP the rider set last: a Profile change replaces the This Week one,
    a confirmed Profile FTP beats Strava's, and every session says whose FTP its watts come from."""
    def setUp(self):
        super().setUp()
        self.athlete.training_zones = {'source': 'strava', 'ftp': 275, 'hr_zones': HR}
        self.athlete.plan_ftp = 225
        self.athlete.save()
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat()}, content_type='application/json')

    def guidance(self):
        week = self.athlete.training_weeks.get(week_start=WEEK)
        ride = next(w for w in week.sessions.order_by('scheduled_date') if w.plan['session_type'] not in ('rest', 'strength'))
        return week, ride.plan['guidance']['power']

    def test_a_new_profile_ftp_replaces_the_this_week_one_and_rebuilds_the_plan(self):
        week, power = self.guidance()
        self.assertIn('from your This Week FTP of 225 W', power)
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            response = self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': 260, 'performance_data_confirmed': True},
                                         content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
        week, power = self.guidance()
        self.assertEqual(week.analysis['targets']['ftp'], 260)
        self.assertIn('from your Profile FTP of 260 W', power)
        body = self.client.get(f'/api/training-week/?start={WEEK.isoformat()}').json()
        self.assertEqual(body['ftp_in_use'], {'watts': 260, 'source': 'profile'})

    def test_an_unchanged_profile_save_keeps_the_this_week_ftp(self):
        self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': self.athlete.ftp, 'name': 'KC'},
                          content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_ftp, 225)

    def test_a_confirmed_profile_ftp_beats_strava(self):
        from training.services.coaching.persist import zones_for
        self.athlete.plan_ftp, self.athlete.performance_data_confirmed = None, True
        self.athlete.save()
        zones = zones_for(self.athlete)
        self.assertEqual((zones.ftp, zones.ftp_source), (self.athlete.ftp, 'profile'))
        self.athlete.performance_data_confirmed = False
        self.athlete.save()
        zones = zones_for(self.athlete)
        self.assertEqual((zones.ftp, zones.ftp_source), (275, 'strava'))

    def test_an_unconfirmed_profile_ftp_leaves_the_this_week_ftp(self):
        self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': 260}, content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.ftp, self.athlete.plan_ftp), (260, 225))

    def test_confirming_a_saved_profile_ftp_replaces_the_this_week_ftp(self):
        self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': 260}, content_type='application/json')
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            self.client.patch(f'/api/athletes/{self.athlete.id}/', {'performance_data_confirmed': True},
                              content_type='application/json')
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
        self.assertIn('from your Profile FTP of 260 W', self.guidance()[1])

    def test_unconfirming_the_profile_ftp_rebuilds_onto_strava(self):
        self.athlete.plan_ftp, self.athlete.performance_data_confirmed = None, True
        self.athlete.save()
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            self.client.patch(f'/api/athletes/{self.athlete.id}/', {'performance_data_confirmed': True, 'ftp': 240},
                              content_type='application/json')
            self.assertIn('from your Profile FTP of 240 W', self.guidance()[1])
            self.client.patch(f'/api/athletes/{self.athlete.id}/', {'performance_data_confirmed': False},
                              content_type='application/json')
        week, power = self.guidance()
        self.assertEqual(week.analysis['targets']['ftp'], 275)
        self.assertIn('from your Strava FTP of 275 W', power)

    def test_a_week_planned_on_strava_catches_up_with_a_confirmed_profile_ftp_when_opened(self):
        # Planned on Strava's FTP before a confirmed Profile FTP came ahead of it.
        self.athlete.plan_ftp = None
        self.athlete.save()
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat()}, content_type='application/json')
        self.assertIn('from your Strava FTP of 275 W', self.guidance()[1])
        self.athlete.performance_data_confirmed = True
        self.athlete.save(update_fields=['performance_data_confirmed'])   # no profile save, so no rebuild yet
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            body = self.client.get(f'/api/training-week/?start={WEEK.isoformat()}').json()
        week, power = self.guidance()
        self.assertEqual(week.analysis['targets']['ftp'], self.athlete.ftp)
        self.assertIn(f'from your Profile FTP of {self.athlete.ftp} W', power)
        self.assertEqual(body['ftp_in_use'], {'watts': self.athlete.ftp, 'source': 'profile'})

    def test_a_week_with_the_same_watts_from_another_source_catches_up_when_opened(self):
        # Strava and the confirmed Profile FTP agree on watts; only whose FTP it is changes.
        self.athlete.plan_ftp, self.athlete.training_zones = None, {'source': 'strava', 'ftp': self.athlete.ftp, 'hr_zones': HR}
        self.athlete.save()
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat()}, content_type='application/json')
        self.assertIn(f'from your Strava FTP of {self.athlete.ftp} W', self.guidance()[1])
        self.athlete.performance_data_confirmed = True
        self.athlete.save(update_fields=['performance_data_confirmed'])
        with patch('training.services.coaching.persist.athlete_today', return_value=WEEK):
            self.client.get(f'/api/training-week/?start={WEEK.isoformat()}')
        week, power = self.guidance()
        self.assertEqual(week.analysis['targets']['ftp_source'], 'profile')
        self.assertIn(f'from your Profile FTP of {self.athlete.ftp} W', power)
