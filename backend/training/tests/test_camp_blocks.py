"""Heat and altitude camps on the rider's calendar: the weekly plan keeps the
first camp days easy and guides camp rides by feel."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, Event
from training.services.coaching import planner
from training.services.coaching.persist import athlete_state
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import STALE, WEEK, steady

EVERY_DAY = {'ride_days': [0, 1, 2, 3, 4, 5, 6]}


def _steps(steps):
    for step in steps:
        yield from _steps(step['steps']) if step.get('kind') == 'repeat' else [step]


def plan_with(camp_days):
    return planner.build_plan(build_state(steady(), STALE, WEEK, {'camp_days': camp_days}), EVERY_DAY)


class CampBlockTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('camp-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider')

    def camp(self, start, end=None, kind='altitude_camp', athlete=None):
        return Event.objects.create(created_by=self.athlete, athlete=athlete or self.athlete, title='Camp',
                                    event_type=kind, event_date=WEEK + timedelta(days=start),
                                    end_date=WEEK + timedelta(days=end) if end is not None else None)

    def test_camp_days_count_from_the_camps_first_day(self):
        self.camp(-2, 1)                      # started the Saturday before
        self.camp(5, kind='heat_camp')
        self.camp(3, athlete=Athlete.objects.create(name='Other'))
        Event.objects.create(created_by=self.athlete, athlete=self.athlete, title='Crit', event_type='race',
                             event_date=WEEK + timedelta(days=4))
        self.assertEqual(athlete_state(self.athlete, WEEK).facts['camp_days'], {
            0: {'kind': 'altitude', 'day': 2}, 1: {'kind': 'altitude', 'day': 3}, 5: {'kind': 'heat', 'day': 0}})

    def test_where_camps_overlap_the_newer_camp_counts(self):
        self.camp(-3, 6)
        self.camp(3, 6, kind='heat_camp')
        days = athlete_state(self.athlete, WEEK).facts['camp_days']
        self.assertEqual(days[2], {'kind': 'altitude', 'day': 5})
        self.assertEqual(days[3], {'kind': 'heat', 'day': 0})

    def test_no_hard_session_on_the_first_two_camp_days(self):
        self.assertIn(0, {s.day.weekday() for s in plan_with({}).sessions if s.hard})   # Monday is hard without a camp
        camp = {d: {'kind': 'altitude', 'day': d} for d in range(7)}
        plan = plan_with(camp)
        hard = {s.day.weekday() for s in plan.sessions if s.hard}
        self.assertFalse(hard & {0, 1})
        monday = next(s for s in plan.sessions if s.day.weekday() == 0 and s.session_type != 'strength')
        self.assertIn('Day 1 of your altitude camp: no hard sessions while you adjust.', monday.why)

    def test_camp_rides_are_guided_by_feel_with_a_note(self):
        plan = plan_with({2: {'kind': 'heat', 'day': 4}})
        rides = [s for s in plan.sessions if s.session_type not in ('rest', 'strength')]
        wednesday = [s for s in rides if s.day.weekday() == 2]
        others = [s for s in rides if s.day.weekday() != 2]
        self.assertTrue(wednesday)
        for session in wednesday:
            self.assertEqual(session.guidance['primary'], 'RPE (no device target)')
            self.assertIn('Heat camp', session.guidance['camp'])
            self.assertNotIn('camp: no hard sessions', session.why)   # past the camp's first days
            self.assertNotIn('hr', session.guidance)
            self.assertNotIn('power', session.guidance)
            targets = [step['target'] for step in _steps(session.structure['steps'])]
            self.assertTrue(targets)
            self.assertFalse({target['type'] for target in targets} & {'hr_bpm', 'power_ftp'})   # no device target
        self.assertFalse([s for s in others if 'camp' in s.guidance])
        self.assertTrue(any(line.startswith('Heat camp') for line in plan.coach_notes['watch']))

    def test_moving_a_ride_onto_or_off_a_camp_day_rebuilds_its_targets(self):
        from training.models import TrainingWeek, Workout
        from training.services.coaching import persist
        zones = [[0, 132], [133, 164], [165, 181], [182, 197], [198, None]]
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=WEEK, objective='base', generator_version='test',
                                           analysis={'targets': {'mode': 'hr', 'hr_zones': zones}})
        workout = Workout.objects.create(athlete=self.athlete, training_week=week, scheduled_date=WEEK, name='Long endurance ride',
                                         workout_type='Endurance', duration_minutes=60,
                                         plan={'session_type': 'endurance', 'params': {'duration_min': 60},
                                               'guidance': {'primary': 'Heart rate', 'hr': '133–150 bpm'}})
        self.camp(3, 5, kind='heat_camp')

        moved = persist.adjust(workout, 'move', (WEEK + timedelta(days=3)).isoformat(), sync=False)
        self.assertIn('Heat camp', moved.plan['guidance']['camp'])
        self.assertNotIn('hr', moved.plan['guidance'])
        self.assertFalse({step['target']['type'] for step in _steps(moved.structure['steps'])} & {'hr_bpm', 'power_ftp'})
        self.assertFalse(moved.plan['edited'])
        self.assertEqual(moved.name, 'Long endurance ride')
        self.assertTrue(moved.plan['why'].endswith('Day 1 of your heat camp: no hard sessions while you adjust.'))

        later = persist.adjust(moved, 'move', (WEEK + timedelta(days=4)).isoformat(), sync=False)
        self.assertTrue(later.plan['why'].endswith('Day 2 of your heat camp: no hard sessions while you adjust.'))
        self.assertEqual(later.plan['why'].count('heat camp'), 1)
        moved = later

        back = persist.adjust(moved, 'move', WEEK.isoformat(), sync=False)
        self.assertNotIn('camp', back.plan['guidance'])
        self.assertNotIn('camp:', back.plan['why'])
        self.assertEqual(back.name, 'Long endurance ride')
        self.assertIn('hr_bpm', {step['target']['type'] for step in _steps(back.structure['steps'])})

    def test_heart_rate_notes_speak_only_to_rides_outside_the_camp(self):
        everywhere = plan_with({d: {'kind': 'altitude', 'day': d + 5} for d in range(7)})
        self.assertFalse([line for line in everywhere.coach_notes['watch'] + everywhere.coach_notes['change_triggers']
                          if 'bpm' in line])

    def test_a_hard_session_on_an_early_camp_day_says_so_honestly(self):
        state = build_state(steady(), STALE, WEEK, {'camp_days': {0: {'kind': 'heat', 'day': 0}}})
        session = planner.make_session(WEEK, 'hard_mid', 'threshold', {}, planner.targets_context(state), state, {}, 300)
        self.assertTrue(session.hard)
        self.assertNotIn('no hard sessions', session.why)
        self.assertIn('Day 1 of your heat camp: this hard session comes before you have adjusted', session.why)

    def test_triggers_follow_the_rides_they_describe(self):
        camp_week = plan_with({d: {'kind': 'altitude', 'day': d + 5} for d in range(7)})
        self.assertIn('If every ride goes to plan at the planned effort, next week can add about 10% or one short tempo session.',
                      camp_week.coach_notes['change_triggers'])
        self.assertFalse([t for t in camp_week.coach_notes['change_triggers'] if 'group ride' in t])

    def test_an_all_camp_week_gives_no_heart_rate_advice(self):
        plan = plan_with({d: {'kind': 'heat', 'day': d + 5} for d in range(7)})
        self.assertFalse([line for line in plan.coach_notes['watch'] if 'heart rate and RPE' in line])

    def test_a_mixed_week_scopes_the_heart_rate_trigger_to_rides_outside_the_camp(self):
        plan = plan_with({0: {'kind': 'heat', 'day': 3}})
        triggers = [t for t in plan.coach_notes['change_triggers'] if 'cut the long ride' in t]
        self.assertTrue(triggers)
        self.assertTrue(all('on the endurance rides outside the camp' in t for t in triggers))

    def test_replacing_a_camp_day_session_gives_its_own_reason_and_the_camp_sentence(self):
        from training.models import TrainingWeek, Workout
        from training.services.coaching import persist
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=WEEK, objective='base', generator_version='test',
                                           analysis={'targets': {'mode': 'rpe'}})
        workout = Workout.objects.create(athlete=self.athlete, training_week=week, scheduled_date=WEEK, name='Endurance',
                                         workout_type='Endurance', duration_minutes=60,
                                         plan={'session_type': 'endurance', 'params': {'duration_min': 60}, 'why': 'Old reason.'})
        self.camp(0, 3, kind='heat_camp')
        replaced = persist.adjust(workout, 'replace', 'recovery', sync=False)
        self.assertTrue(replaced.plan['why'].startswith('You swapped this day for'))
        self.assertTrue(replaced.plan['why'].endswith('Day 1 of your heat camp: no hard sessions while you adjust.'))
        self.assertIn('Heat camp', replaced.plan['guidance']['camp'])
