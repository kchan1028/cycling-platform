"""Per-weekday hours and hard, easy or either days: weekly generation keeps to them."""
from django.test import TestCase

from training.tests.test_week_plan_inputs import plan
from training.views.training_week import clean_preferences

HARD = {'threshold', 'vo2', 'sweet_spot', 'tempo', 'long_controlled', 'ftp_test'}
EITHER = ['either'] * 7
NO_LIMIT = [None] * 7


def rides(week):
    return [s for s in week.sessions if s.session_type not in ('strength', 'rest')]


def hard_days(week):
    return {s.day.weekday() for s in rides(week) if s.session_type in HARD}


class DaySettingsTests(TestCase):
    def test_hard_sessions_go_on_the_riders_hard_day(self):
        base = plan(focus='build', ride_days=[1, 3, 5, 6])
        self.assertTrue(hard_days(base))
        for day in (1, 3):
            kinds = EITHER[:day] + ['hard'] + EITHER[day + 1:]
            self.assertIn(day, hard_days(plan(focus='build', ride_days=[1, 3, 5, 6], day_kinds=kinds)))

    def test_an_easy_day_never_gets_a_hard_session(self):
        base = hard_days(plan(focus='build', ride_days=[1, 3, 5, 6]))
        kinds = ['easy' if d in base else 'either' for d in range(7)]
        week = plan(focus='build', ride_days=[1, 3, 5, 6], day_kinds=kinds)
        self.assertFalse(hard_days(week) & base)
        test_week = plan(focus='build', ride_days=[1, 3, 5, 6], day_kinds=['easy'] * 7, ftp_test=True)
        self.assertFalse(hard_days(test_week))
        self.assertTrue(test_week.test_note)          # says why there's no test

    def test_no_session_runs_past_the_days_hours(self):
        limits = [None, 1, None, 0.75, None, None, None]
        week = plan(focus='build', ride_days=[1, 3, 5, 6], day_hours=limits)
        for session in rides(week):
            limit = limits[session.day.weekday()]
            if limit:
                self.assertLessEqual(session.duration_minutes, limit * 60, session)

    def test_the_long_ride_moves_to_the_day_with_the_most_hours(self):
        usual = max(rides(plan(ride_days=[1, 3, 5, 6])), key=lambda s: s.duration_minutes).day.weekday()
        other = 5 if usual == 6 else 6
        limits = [None] * 7
        limits[usual] = 1
        week = plan(ride_days=[1, 3, 5, 6], day_hours=limits)
        self.assertEqual(max(rides(week), key=lambda s: s.duration_minutes).day.weekday(), other)

    def test_settings_are_validated_and_kept_only_when_given(self):
        self.assertNotIn('day_hours', clean_preferences({}))
        prefs = clean_preferences({'day_hours': [1, None, 2.5, None, None, 4, 12], 'day_kinds': ['hard'] + EITHER[1:]})
        self.assertEqual((prefs['day_hours'][2], prefs['day_kinds'][0]), (2.5, 'hard'))
        for bad in ({'day_hours': [1] * 6}, {'day_hours': [0.25] + NO_LIMIT[1:]}, {'day_hours': [True] + NO_LIMIT[1:]},
                    {'day_kinds': ['tough'] + EITHER[1:]}, {'day_kinds': 'hard'}):
            with self.assertRaises(ValueError):
                clean_preferences(bad)

    def test_the_long_ride_stays_on_a_chosen_riding_day(self):
        # Long on Saturday usually; Tuesday, Thursday and Saturday chosen; Wednesday has more hours but isn't one.
        limits = [None, 1, 4, 3, None, 1, None]
        week = plan(ride_days=[1, 3, 5], day_hours=limits)
        self.assertEqual(max(rides(week), key=lambda s: s.duration_minutes).day.weekday(), 3)

    def test_hard_session_skips_a_day_too_short_for_it(self):
        base = hard_days(plan(focus='build', ride_days=[1, 3, 5, 6]))
        limits = [0.5 if d in base else None for d in range(7)]
        week = plan(focus='build', ride_days=[1, 3, 5, 6], day_hours=limits)
        self.assertTrue(hard_days(week))                     # it moved instead of being cut to an easy ride
        self.assertFalse(hard_days(week) & base)

    def test_a_test_too_long_for_the_hard_day_is_not_added_beside_it(self):
        base = hard_days(plan(focus='build', ride_days=[1, 3, 5, 6]))
        hard = plan(focus='build', ride_days=[1, 3, 5, 6])
        minutes = max(s.duration_minutes for s in rides(hard) if s.day.weekday() in base and s.session_type in HARD)
        limits = [minutes / 60 if d in base else None for d in range(7)]   # fits the session, not the longer test
        week = plan(focus='build', ride_days=[1, 3, 5, 6], day_hours=limits, ftp_test=True)
        tests = [s for s in rides(week) if s.session_type == 'ftp_test']
        if not tests:
            self.assertIn('hours', week.test_note)
        self.assertLessEqual(len(hard_days(week) - {s.day.weekday() for s in rides(week) if s.session_type == 'long_controlled'}), 1)

    def test_without_a_usual_long_day_the_most_hours_win(self):
        week = plan([], ride_days=[1, 5], day_hours=[None, 4, None, None, None, 0.5, None])
        self.assertEqual(max(rides(week), key=lambda s: s.duration_minutes).day.weekday(), 1)

    def test_a_usual_long_day_that_isnt_a_riding_day_never_wins(self):
        week = plan(ride_days=[1, 5], day_hours=[None, 4, None, None, None, 1, None])
        self.assertEqual(max(rides(week), key=lambda s: s.duration_minutes).day.weekday(), 1)

    def test_a_capped_ride_does_not_cost_another_ride_its_place(self):
        uncapped = plan(ride_days=[1, 3, 5, 6], hours=5)
        long_day = max(rides(uncapped), key=lambda s: s.duration_minutes).day.weekday()
        limits = [None] * 7
        limits[long_day] = 1
        week = plan(ride_days=[1, 3, 5, 6], hours=5, day_hours=limits, long_day=long_day)
        self.assertEqual({s.day.weekday() for s in rides(week)}, {s.day.weekday() for s in rides(uncapped)})
        self.assertLessEqual(sum(s.duration_minutes for s in rides(week)), 300)
