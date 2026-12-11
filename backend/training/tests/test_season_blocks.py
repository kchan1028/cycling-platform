"""Season blocks: the A-race date places each week in base, build, peak or
taper, and the block sets the week's objective (volume and hard sessions),
unless the rider needs recovery or rebuilding first."""
from datetime import timedelta

from django.test import TestCase

from training.services.coaching import planner, season
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import STALE, WEEK, rebuilding, steady


def objective(acts, race_in_days):
    profile = {'a_race_date': WEEK + timedelta(days=race_in_days)} if race_in_days is not None else {}
    return planner.choose_objective(build_state(acts, STALE, WEEK, profile))


class SeasonBlockTests(TestCase):
    def test_blocks_count_back_from_the_race(self):
        cases = {120: 'base', 77: 'base', 70: 'build', 35: 'build', 28: 'peak', 14: 'peak', 13: 'taper', 0: 'taper'}
        for days, block in cases.items():
            self.assertEqual(season.block_for(days).key, block, days)
        self.assertIsNone(season.block_for(None))
        self.assertIsNone(season.block_for(-1))   # race already happened

    def test_block_sets_the_weeks_objective_and_says_why(self):
        for days, expected in ((100, 'aerobic_base'), (49, 'threshold_development'), (21, 'vo2_development')):
            key, reason = objective(steady(), days)
            self.assertEqual(key, expected, days)
            self.assertIn('to your A race', reason)

    def test_no_race_keeps_the_existing_choice(self):
        self.assertEqual(objective(steady(), None)[0], objective(steady(), -30)[0])

    def test_rebuilding_comes_before_the_block(self):
        self.assertEqual(objective(rebuilding(), 49)[0], 'rebuild_consistency')

    def test_taper_is_race_preparation(self):
        self.assertEqual(objective(steady(), 6)[0], 'race_preparation')

    def test_block_carries_into_the_generated_week(self):
        plan = lambda days: planner.build_plan(build_state(steady(), STALE, WEEK, {'a_race_date': WEEK + timedelta(days=days)}))
        base, build = plan(100), plan(49)
        self.assertEqual((base.objective, build.objective), ('aerobic_base', 'threshold_development'))
        # Base adds more volume than build (planner.OBJECTIVES factors 1.10 vs 1.05).
        self.assertGreaterEqual(base.target_minutes, build.target_minutes)
        self.assertLessEqual(sum(s.hard for s in base.sessions), planner.OBJECTIVES['aerobic_base'][1])

    def test_recovery_comes_before_race_week(self):
        from training.tests.test_weekly_plan import ride, d
        spike = steady() + [ride(d(-1 - i), 150, relative_effort=200, avg_hr=170, avg_watts=260) for i in range(5)]
        self.assertEqual(objective(spike, 6)[0], 'recovery')

    def test_week_records_whether_the_block_chose_it(self):
        plan = lambda acts, days: planner.build_plan(build_state(acts, STALE, WEEK, {'a_race_date': WEEK + timedelta(days=days)}))
        self.assertTrue(plan(steady(), 49).season_applied)
        self.assertFalse(plan(rebuilding(), 49).season_applied)          # rebuilding chose it
        self.assertFalse(plan([], 100).season_applied)                    # no rides: aerobic base, but not from the block
