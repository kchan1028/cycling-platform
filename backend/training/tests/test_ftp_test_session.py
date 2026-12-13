"""A 20-minute FTP test the plan can schedule: its structure, guidance and the
edits it allows."""
from django.test import TestCase

from training.services.coaching import sessions as lib
from training.services.workout_structure import estimated_seconds


class FtpTestSessionTests(TestCase):
    def test_the_test_is_warm_up_opener_easy_twenty_minutes_and_cool_down(self):
        structure, title, workout_type, summary, _ = lib.build('ftp_test', {}, {'mode': 'power', 'ftp': 250})
        steps = structure['steps']
        self.assertEqual([s['label'] for s in steps], ['Warm-up', 'Opener', 'Easy', '20-minute test', 'Cool-down'])
        self.assertEqual(steps[3]['duration']['seconds'], 20 * 60)
        self.assertEqual(steps[3]['target'], {'type': 'none'})   # ridden at best effort, not to a target
        self.assertEqual(round(estimated_seconds(structure) / 60), 60)
        self.assertEqual((title, workout_type), ('FTP test — 20 minutes', 'Threshold'))
        self.assertIn('RPE 9/10', summary)

    def test_guidance_explains_how_ftp_comes_from_the_test(self):
        guidance = lib.guidance('ftp_test', {'mode': 'power', 'ftp': 250})
        self.assertIn('95%', guidance['power'])
        self.assertEqual(guidance['rpe'], '9/10')

    def test_it_counts_as_a_hard_session(self):
        self.assertIn('ftp_test', lib.HARD_TYPES)


class PlannedFtpTestTests(TestCase):
    def plan(self, **prefs):
        from training.services.coaching import planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, WEEK, steady
        return planner.build_plan(build_state(steady(), STALE, WEEK), prefs)

    def test_the_test_takes_the_weeks_hard_session(self):
        without = [s for s in self.plan().sessions if s.hard]
        tests = [s for s in self.plan(ftp_test=True).sessions if s.session_type == 'ftp_test']
        self.assertEqual(len(tests), 1)
        self.assertIn(tests[0].day, {s.day for s in without})
        self.assertIn('FTP test you asked for', tests[0].why)

    def test_no_test_in_a_recovery_week(self):
        plan = self.plan(ftp_test=True, focus='easy')
        self.assertFalse(any(s.session_type == 'ftp_test' for s in plan.sessions))
        self.assertTrue(any('No FTP test this week' in note for note in plan.coach_notes['watch']))

    def test_no_test_when_own_hard_workouts_fill_the_week(self):
        from training.services.coaching import planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, WEEK, steady
        plan = planner.build_plan(build_state(steady(), STALE, WEEK), {'ftp_test': True},
                                  fixed={1: 60, 3: 60}, fixed_hard=[1, 3])
        self.assertFalse(any(s.session_type == 'ftp_test' for s in plan.sessions))
        self.assertTrue(any('own hard workouts' in note for note in plan.coach_notes['watch']))

    def test_the_notes_say_how_to_use_the_result(self):
        plan = self.plan(ftp_test=True)
        self.assertTrue(any('FTP test. Afterwards' in note for note in plan.coach_notes['watch']))


class RebuildAndReviewTests(TestCase):
    def test_a_coach_review_keeps_the_reason_a_test_was_left_out(self):
        from training.services.coaching import planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, WEEK, steady
        plan = planner.build_plan(build_state(steady(), STALE, WEEK), {'ftp_test': True, 'focus': 'easy'})
        reviewed = planner.apply_review(plan, {'note': ''})
        self.assertTrue(any('No FTP test this week' in note for note in reviewed.coach_notes['watch']))

    def test_a_coach_watch_list_keeps_the_test_lines(self):
        from training.services.coaching import planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, WEEK, steady
        state = build_state(steady(), STALE, WEEK)
        planned = planner.apply_review(planner.build_plan(state, {'ftp_test': True}), {'coach_notes': {'watch': ['Sleep well.']}})
        self.assertEqual(planned.coach_notes['watch'][0], 'Sleep well.')
        self.assertTrue(any('FTP test. Afterwards' in line for line in planned.coach_notes['watch']))
        skipped = planner.apply_review(planner.build_plan(state, {'ftp_test': True, 'focus': 'easy'}),
                                       {'coach_notes': {'watch': ['Sleep well.']}})
        self.assertTrue(any('No FTP test this week' in line for line in skipped.coach_notes['watch']))

    def test_test_notes_follow_the_coachs_changes(self):
        from training.services.coaching import planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, WEEK, steady
        state = build_state(steady(), STALE, WEEK)
        planned = planner.build_plan(state, {'ftp_test': True})
        test_day = next(s.day for s in planned.sessions if s.session_type == 'ftp_test')
        removed = planner.apply_review(planned, {'sessions': {test_day.isoformat(): {'session_type': 'endurance'}}})
        self.assertTrue(any("coach's review took it out" in line for line in removed.coach_notes['watch']))
        skipped = planner.build_plan(state, {'ftp_test': True, 'focus': 'easy'})
        ride_day = next(s.day for s in skipped.sessions if s.session_type not in ('rest', 'strength'))
        added = planner.apply_review(skipped, {'sessions': {ride_day.isoformat(): {'session_type': 'ftp_test'}}})
        self.assertFalse(any('No FTP test this week' in line for line in added.coach_notes['watch']))
        self.assertTrue(any('FTP test. Afterwards' in line for line in added.coach_notes['watch']))

    def test_a_rebuild_after_the_test_is_ridden_adds_no_second_test(self):
        from django.contrib.auth import get_user_model
        from django.utils import timezone

        from training.models import Activity, Athlete
        from training.tests.test_weekly_plan import WEEK, steady
        user = get_user_model().objects.create_user('t@example.com', email='t@example.com', password='x')
        athlete = Athlete.objects.create(user=user, name='T')
        for a in steady():
            Activity.objects.create(athlete=athlete, name=a.name, sport_type=a.sport_type, started_at=timezone.make_aware(a.started_at),
                                    duration_seconds=a.moving_seconds, distance_km=a.distance_m / 1000)
        self.client.force_login(user)
        # With an hours limit, the ridden test's day is taken, so a rebuild looks for another day.
        body = {'start': WEEK.isoformat(), 'preferences': {'ftp_test': True, 'hours': 8}}
        self.client.post('/api/training-week/generate/', body, content_type='application/json')
        week = athlete.training_weeks.get(week_start=WEEK)
        test = week.sessions.get(plan__session_type='ftp_test')
        test.completed_activity = athlete.activities.first()
        test.save()
        self.client.post('/api/training-week/generate/', body, content_type='application/json')
        self.assertEqual(week.sessions.filter(plan__session_type='ftp_test').count(), 1)


class ReplaceTests(TestCase):
    def test_a_replaced_session_gets_its_own_reason(self):
        from training.services.coaching.persist import _why_after
        plan = {'why': 'The FTP test you asked for.'}
        self.assertEqual(_why_after('replace', 'endurance', 'Endurance ride', plan), 'You swapped this day for endurance ride.')
        self.assertIn('best even effort', _why_after('replace', 'ftp_test', 'FTP test — 20 minutes', {'why': 'Endurance.'}))
        self.assertEqual(_why_after('duration', 'endurance', 'Endurance ride', plan), 'The FTP test you asked for.')


class FtpTestInputTests(TestCase):
    def test_only_true_or_false(self):
        from training.views.training_week import clean_preferences
        self.assertTrue(clean_preferences({'ftp_test': True})['ftp_test'])
        self.assertFalse(clean_preferences({})['ftp_test'])
        with self.assertRaises(ValueError):
            clean_preferences({'ftp_test': 'yes'})

    def test_a_new_week_starts_without_a_test(self):
        from training.services.coaching.persist import ONE_WEEK
        self.assertIs(ONE_WEEK['ftp_test'], False)
