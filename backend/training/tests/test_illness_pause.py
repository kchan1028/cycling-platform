"""Sick or injured check-ins pause the plan, then a graded return eases the
rider back in."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Athlete, DailyCheckIn
from training.services.challenges import athlete_today
from training.services.check_in_flags import illness
from training.services.coaching import planner
from training.services.coaching.persist import athlete_state
from training.services.coaching.state import build_state
from training.tests.test_weekly_plan import STALE, WEEK, steady

TODAY = date(2027, 3, 15)


class IllnessSpellTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('spell-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())

    def log(self, days_ago, status):
        DailyCheckIn.objects.create(athlete=self.athlete, date=TODAY - timedelta(days=days_ago), status=status)

    def test_no_spell_without_a_sick_or_injured_check_in(self):
        self.log(0, 'well')
        self.assertIsNone(illness(self.athlete, TODAY))

    def test_a_current_spell_counts_its_days(self):
        for days_ago in (3, 1, 0):
            self.log(days_ago, 'sick')
        self.log(4, 'well')
        self.assertEqual(illness(self.athlete, TODAY), {
            'status': 'sick', 'first': TODAY - timedelta(days=3), 'last': TODAY, 'days': 4, 'current': True})

    def test_a_spell_ends_with_a_well_check_in_or_silence_and_counts_for_two_weeks(self):
        self.log(6, 'injured')
        self.log(5, 'injured')
        self.log(4, 'well')
        self.assertEqual(illness(self.athlete, TODAY)['current'], False)
        self.assertEqual(illness(self.athlete, TODAY)['days'], 2)
        self.assertIsNone(illness(self.athlete, TODAY + timedelta(days=9)))   # 14 days after the last injured day
        DailyCheckIn.objects.filter(status='well').delete()
        self.assertEqual(illness(self.athlete, TODAY)['current'], False)     # no check-in for days: not current


class IllnessPlanTests(TestCase):
    def objective(self, spell, **profile):
        return planner.choose_objective(build_state(steady(), STALE, WEEK, {'illness': spell, **profile}), focus='build')

    def test_a_current_spell_pauses_the_plan_even_in_race_week(self):
        spell = {'status': 'sick', 'first': WEEK, 'last': WEEK, 'days': 1, 'current': True}
        key, reason = self.objective(spell, a_race_date=WEEK + timedelta(days=5))
        self.assertEqual(key, 'recovery')
        self.assertIn(f'You marked yourself sick on {WEEK.isoformat()}, so the plan is paused', reason)

    def test_after_a_spell_the_week_eases_back_in(self):
        spell = {'status': 'injured', 'first': WEEK - timedelta(days=5), 'last': WEEK - timedelta(days=2), 'days': 4,
                 'current': False}
        key, reason = self.objective(spell, a_race_date=WEEK + timedelta(days=49))
        self.assertEqual(key, 'rebuild_consistency')
        self.assertIn('Back after 4 days injured', reason)

    def test_without_a_spell_the_plan_is_unchanged(self):
        self.assertNotEqual(self.objective(None)[0], 'recovery')


class IllnessWeekScopeTests(TestCase):
    def test_a_spell_shapes_only_the_weeks_around_it(self):
        user = get_user_model().objects.create_user('scope-rider')
        athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())
        today = athlete_today(athlete)
        DailyCheckIn.objects.create(athlete=athlete, date=today, status='sick')
        this_week = today - timedelta(days=today.weekday())
        self.assertEqual(athlete_state(athlete, this_week).facts['illness']['status'], 'sick')
        self.assertIsNotNone(athlete_state(athlete, this_week + timedelta(weeks=2)).facts['illness'])   # graded return
        self.assertIsNone(athlete_state(athlete, this_week + timedelta(weeks=4)).facts['illness'])
        self.assertIsNone(athlete_state(athlete, this_week - timedelta(weeks=1)).facts['illness'])

