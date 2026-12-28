"""How the power profile, limiter sessions and suggested goals are worked out: each rule's values come from
analysis_rules, the replies carry the rider's numbers and say whether the owner has confirmed the rule."""
import re
from datetime import datetime, timezone as dt_timezone
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Athlete, RuleConfirmation, Workout
from training.serializers import WorkoutSerializer
from training.services import analysis_rules as rules, goal_suggestion, power_profile, weekly_zone_time
from training.services.coaching import planner
from training.services.coaching.persist import adjust, generate
from training.services.goal_suggestion import suggest
# Modules, not their TestCase classes, so the loader doesn't run those classes' tests again here.
from training.tests import test_goal_suggestion as goal_tests, test_limiter_training as limiter_tests
from training.tests.test_goal_suggestion import NOW as GOAL_NOW
from training.tests.test_limiter_training import NEXT_WEEK, NOW, ONE_MINUTE, hard, plan


class OneSourceTests(TestCase):
    def test_every_rule_reads_its_values_from_analysis_rules(self):
        self.assertIs(power_profile.EVEN_SHAPE, rules.PROFILE_REFERENCE_SHAPE)
        self.assertEqual((power_profile.MARGIN_PCT, power_profile.MIN_RIDES, power_profile.MIN_DURATIONS,
                          power_profile.WINDOW_DAYS), (10, 3, 3, 90))
        self.assertEqual(rules.PROFILE_REFERENCE_SHAPE, {5: 3.9, 60: 1.95, 300: 1.12, 1200: 1.0})
        self.assertIs(planner.LIMITER_SESSION, rules.LIMITER_SESSION)
        self.assertIs(planner.LIMITER_OBJECTIVES, rules.LIMITER_OBJECTIVES)
        self.assertEqual((goal_suggestion.MIN_GAIN, goal_suggestion.MAX_GAIN, goal_suggestion.SUGGESTION_WEEKS),
                         (0.03, 0.10, 12))
        self.assertEqual(rules.RIDER_HR_ZONE_STARTS, (81, 90, 100, 106))
        self.assertIs(weekly_zone_time.BANDS['power'], rules.POLARIZATION_POWER_BANDS)
        self.assertIs(weekly_zone_time.BANDS['heart_rate'], rules.POLARIZATION_HEART_RATE_BANDS)
        self.assertEqual((rules.POLARIZED_INDEX, rules.POLARIZATION_MIDDLE_FLOOR, rules.POLARIZATION_MIN_HOURS), (2.0, 0.01, 3))
        self.assertEqual((rules.RETENTION_MONTHS, rules.RETENTION_MIN_RIDES), (12, 2))
        self.assertEqual((rules.FUELING_MIN_RIDES_PER_SIDE, rules.FUELING_FADE_SECONDS), (4, 1200))
        self.assertEqual((rules.ENVIRONMENT_DAYS, rules.ENVIRONMENT_MIN_MINUTES, rules.ENVIRONMENT_MIN_RIDES_PER_SIDE,
                          rules.ENVIRONMENT_MIN_TEMPERATURE_GAP, rules.ENVIRONMENT_MIN_ALTITUDE_GAP,
                          rules.ENVIRONMENT_CHANGE_PCT), (365, 10, 5, 5, 300, 3))
        self.assertEqual((rules.QUADRANT_CADENCE_DAYS, rules.QUADRANT_CADENCE_MIN_RIDES), (90, 5))

    def test_every_value_belongs_to_one_rule_unless_it_is_shared(self):
        own = {name for name, value in vars(rules).items() if name.isupper() and name != 'RULE_VALUES'}
        listed = [name for names in rules.RULE_VALUES.values() for name in names]
        listed.remove('STEADY_INTENSITY_BAND')  # listed twice: once by each rule it is shared by
        self.assertEqual([rule for rule, names in rules.RULE_VALUES.items() if 'STEADY_INTENSITY_BAND' in names],
                         ['aerobic_progress', 'variability'])
        self.assertEqual(len(listed), len(set(listed)))
        self.assertEqual({name for name in listed if '.' not in name}, own)
        self.assertEqual(rules.values('interval_execution')['interval_results.MIN_WORK_COVERAGE'], .75)

    def test_each_rule_has_a_section_in_the_doc_naming_exactly_its_values(self):
        text = (Path(settings.BASE_DIR).parent / 'docs' / 'analysis-rules.md').read_text()
        sections = {}
        for section in re.split(r'^## ', text, flags=re.M)[1:]:
            key = re.match(r'.*\(`(\w+)`\)$', section.splitlines()[0])
            if key:
                sections[key[1]] = set(re.findall(r'^\| `([\w.]+)` \|', section, flags=re.M))
        self.assertEqual(set(sections), set(rules.RULE_VALUES))
        for key, names in rules.RULE_VALUES.items():
            self.assertEqual(sections[key], set(names), key)

    def test_no_rule_is_confirmed_until_the_owner_confirms_it_at_its_current_values(self):
        self.assertTrue(rules.RULE_VALUES)
        self.assertFalse(any(rules.confirmed(rule) for rule in rules.RULE_VALUES))
        RuleConfirmation.objects.create(rule='repeatability', fingerprint=rules.fingerprint('repeatability'),
                                        confirmed_at=timezone.now())
        self.assertIs(rules.confirmed('repeatability'), True)
        self.assertIs(rules.confirmed('fueling_fade'), False)
        with patch.object(rules, 'FADE_EFFORT', 6):
            self.assertIs(rules.confirmed('repeatability'), False)
        before = {rule: rules.fingerprint(rule) for rule in ('aerobic_progress', 'variability')}
        with patch.object(rules, 'STEADY_INTENSITY_BAND', (0.55, 0.75)):
            for rule, fingerprint in before.items():
                self.assertNotEqual(rules.fingerprint(rule), fingerprint, rule)
        with patch('training.services.interval_results.MIN_WORK_SECONDS', 90):
            fingerprint = rules.fingerprint('interval_execution')
        self.assertNotEqual(fingerprint, rules.fingerprint('interval_execution'))

    def test_the_limiter_rule_in_words(self):
        rule = planner.limiter_rule()
        self.assertEqual([(s['duration'], s['session']) for s in rule['sessions']],
                         [('5 s', 'Sprints'), ('1 min', 'Anaerobic'), ('5 min', 'VO2max'), ('20 min', 'Threshold')])
        self.assertEqual(rule['weeks'], ['Threshold development', 'VO2 development', 'Maintain fitness', 'Progressive overload'])
        self.assertIs(rule['confirmed'], False)


class LimiterSessionHowTests(TestCase):
    def test_the_session_says_how_it_was_chosen_with_the_riders_numbers(self):
        session = hard(plan(ONE_MINUTE))[0]
        self.assertIn('your weakest is 1 min at 84', session.limiter_how)
        self.assertIn('A duration at 90 or below is a limiter', session.limiter_how)
        self.assertIn('1 min, Anaerobic', session.limiter_how)
        self.assertIn('This is a Progressive overload week', session.limiter_how)
        self.assertFalse(any(s.limiter_how for s in plan().sessions))

    def test_the_workout_reply_says_whether_the_rule_is_confirmed(self):
        rider = Athlete.objects.create(name='Rider', user=get_user_model().objects.create_user('rider'))
        aimed = Workout.objects.create(athlete=rider, name='Anaerobic', scheduled_date=NEXT_WEEK,
                                       plan={'limiter': 'Aimed at your limiter', 'limiter_how': 'How'})
        usual = Workout.objects.create(athlete=rider, name='Endurance', scheduled_date=NEXT_WEEK, plan={'why': 'Base'})
        self.assertIs(WorkoutSerializer(aimed).data['plan']['limiter_confirmed'], False)
        # A limiter session saved before notes were kept gets the rule alone.
        older = Workout.objects.create(athlete=rider, name='Sprints', scheduled_date=NEXT_WEEK,
                                       plan={'limiter': 'Aimed at your limiter'})
        how = WorkoutSerializer(older).data['plan']['limiter_how']
        self.assertTrue(how.startswith('Your power profile sets each of your bests from the last 90 days'))
        self.assertIn('5 s, Sprints', how)
        self.assertNotIn('weakest', how)
        self.assertNotIn('limiter_confirmed', WorkoutSerializer(usual).data['plan'])


@patch('django.utils.timezone.now', return_value=NOW)
class SavedLimiterSessionTests(TestCase):
    setUp = limiter_tests.LimiterSwitchTests.setUp
    hard_sessions = limiter_tests.LimiterSwitchTests.hard_sessions

    def test_the_how_is_saved_with_the_session_and_kept_by_an_edit(self, _now):
        generate(self.rider, NEXT_WEEK, {})
        session, = self.hard_sessions()
        self.assertIn('your weakest is 1 min', session.plan['limiter_how'])
        session = adjust(session, 'reps', -1, sync=False)
        self.assertIn('your weakest is 1 min', session.plan['limiter_how'])
        session = adjust(session, 'replace', 'tempo', sync=False)
        self.assertNotIn('limiter_how', session.plan)

    def test_the_profile_reply_carries_the_rules(self, _now):
        self.client.force_login(self.rider.user)
        reply = self.client.get('/api/performance/power-profile/').json()
        self.assertEqual((reply['margin_pct'], reply['min_rides'], reply['min_durations']), (10, 3, 3))
        self.assertIs(reply['rule_confirmed'], False)
        self.assertEqual(reply['limiter_rule'], planner.limiter_rule())


class SuggestedGoalHowTests(TestCase):
    setUp = goal_tests.SuggestionTests.setUp
    ride = goal_tests.SuggestionTests.ride
    sprint_limited = goal_tests.SuggestionTests.sprint_limited

    def test_the_how_shows_the_best_the_gain_bounds_and_the_date(self):
        self.sprint_limited()
        suggestion = suggest(self.rider, GOAL_NOW)['suggestion']
        # 900 W over 70 kg: 12.86 W/kg; 3% is 0.39 and 10% is 1.29 W/kg.
        self.assertEqual(suggestion['how'], (
            'The target is the best 5 s in the last 90 days, 12.86 W/kg, plus 3% (0.39 W/kg): there are too few '
            'values for a trend yet, which could raise it to at most 10% (1.29 W/kg). The date is 12 weeks from today.'))
        self.assertIs(suggestion['rule_confirmed'], False)

    def test_with_a_trend_the_how_names_it(self):
        self.ride(datetime(2026, 8, 10, tzinfo=dt_timezone.utc), s5=700)
        self.ride(datetime(2026, 10, 10, tzinfo=dt_timezone.utc), s5=800)
        self.sprint_limited()
        how = suggest(self.rider, GOAL_NOW)['suggestion']['how']
        self.assertIn('the larger of 3% (0.39 W/kg) and the trend in this measure carried on for 12 weeks (+', how)
        self.assertIn('at most 10% (1.29 W/kg)', how)
