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
