"""Weekly plans lean the midweek hard session toward the power profile's limiter
(PRODUCT.md: Weekly plans can train the rider's limiter)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.coaching import planner, sessions as lib
from training.services.coaching.persist import adjust, generate
from training.services.coaching.state import build_state
from training.services.coaching.types import Zones
from training.services.workout_structure import validate_structure
from training.tests.test_weekly_plan import HR, WEEK, steady

CURRENT = Zones(ftp=275, ftp_is_estimated=False, ftp_unchanged_since=WEEK - timedelta(days=20), hr_zones=HR)
ONE_MINUTE = {'seconds': 60, 'duration': '1 min', 'tests': 'anaerobic capacity', 'relative': 84}
PATH = '/api/performance/power-profile/'


def plan(limiter=None, race_in_days=None, prefs=None):
    extra = {'a_race_date': WEEK + timedelta(days=race_in_days)} if race_in_days is not None else {}
    state = build_state(steady(), CURRENT, WEEK, extra)
    if limiter:
        state.facts['limiter'] = limiter
    return planner.build_plan(state, prefs or {})


def hard(week):
    return [s for s in week.sessions if s.hard]


class LimiterLeanTests(TestCase):
    def test_each_limiter_picks_its_session_and_says_why(self):
        usual = plan()
        self.assertEqual(usual.objective, 'progressive_overload')
        self.assertEqual([s.session_type for s in hard(usual)], ['threshold'])
        self.assertFalse(any(s.limiter for s in usual.sessions))
        for seconds, kind in ((5, 'sprint'), (60, 'anaerobic'), (300, 'vo2')):
            leaned = plan({**ONE_MINUTE, 'seconds': seconds})
            self.assertEqual([s.session_type for s in hard(leaned)], [kind])
            session = hard(leaned)[0]
            self.assertIn('Aimed at your limiter', session.limiter)
            self.assertIn('instead of threshold', session.limiter)
            # Only the session's type: the same day, the same number of hard sessions and riding days.
            self.assertEqual(session.day, hard(usual)[0].day)
            self.assertEqual(len({s.day for s in leaned.sessions if s.session_type != 'rest'}),
                             len({s.day for s in usual.sessions if s.session_type != 'rest'}))
            self.assertEqual([s for s in leaned.sessions if s.limiter], [session])
            # Every other session is the usual week's, minutes included.
            others = lambda week: [(s.day, s.session_type, s.duration_minutes) for s in week.sessions if s.day != session.day]
            self.assertEqual(others(leaned), others(usual))

    def test_a_limiter_matching_the_usual_session_still_says_why(self):
        session = hard(plan({**ONE_MINUTE, 'seconds': 1200, 'duration': '20 min', 'tests': 'threshold'}))[0]
        self.assertEqual(session.session_type, 'threshold')
        self.assertIn('trains it', session.limiter)

    def test_race_taper_and_base_block_keep_their_own_session(self):
        for days in (5, 12 * 7):   # race week (taper), then the base block
            usual, leaned = plan(race_in_days=days), plan(ONE_MINUTE, race_in_days=days)
            self.assertEqual([s.session_type for s in leaned.sessions], [s.session_type for s in usual.sessions])
            self.assertFalse(any(s.limiter for s in leaned.sessions))

    def test_a_build_block_leans_and_stays_a_build_block(self):
        leaned = plan(ONE_MINUTE, race_in_days=6 * 7)
        self.assertEqual(leaned.objective, 'threshold_development')
        self.assertTrue(leaned.season_applied)
        self.assertEqual([s.session_type for s in hard(leaned)], ['anaerobic'])

    def test_a_leaned_session_that_doesnt_fit_the_day_keeps_the_usual_week(self):
        twenty = {**ONE_MINUTE, 'seconds': 1200, 'duration': '20 min', 'tests': 'threshold'}
        peak = plan(race_in_days=3 * 7)
        session, = hard(peak)
        self.assertEqual((peak.objective, session.session_type), ('vo2_development', 'vo2'))
        # The usual VO2max session (55 min) fits 57 minutes; threshold (61 min) would not.
        hours = [None] * 7
        hours[session.day.weekday()] = 0.95
        prefs = {'day_hours': hours}
        usual = plan(race_in_days=3 * 7, prefs=prefs)
        self.assertEqual([s.session_type for s in hard(usual)], ['vo2'])
        kept = plan(twenty, race_in_days=3 * 7, prefs=prefs)
        self.assertEqual([(s.day, s.session_type) for s in kept.sessions], [(s.day, s.session_type) for s in usual.sessions])
        self.assertFalse(any(s.limiter for s in kept.sessions))
        # With room for it, the same week leans.
        self.assertEqual([s.session_type for s in hard(plan(twenty, race_in_days=3 * 7))], ['threshold'])

    def test_a_longer_limiter_session_never_takes_the_week_past_its_hours(self):
        twenty = {**ONE_MINUTE, 'seconds': 1200, 'duration': '20 min', 'tests': 'threshold'}
        riding = lambda week: sum(s.duration_minutes for s in week.sessions if s.session_type not in ('rest', 'strength'))
        full = riding(plan(race_in_days=3 * 7))
        # Hours that exactly fit the usual week: threshold (61 min) in place of VO2max (55) would not.
        usual = plan(race_in_days=3 * 7, prefs={'hours': full / 60})
        kept = plan(twenty, race_in_days=3 * 7, prefs={'hours': full / 60})
        self.assertLessEqual(riding(kept), full)
        self.assertEqual([(s.day, s.session_type) for s in kept.sessions], [(s.day, s.session_type) for s in usual.sessions])

    def test_an_easy_week_has_no_hard_session_to_lean(self):
        leaned = plan(ONE_MINUTE, prefs={'focus': 'easy'})
        self.assertFalse(hard(leaned))
        self.assertFalse(any(s.limiter for s in leaned.sessions))

    def test_a_coach_review_keeping_the_session_keeps_the_reason(self):
        leaned = plan(ONE_MINUTE)
        day = hard(leaned)[0].day.isoformat()
        kept = planner.apply_review(leaned, {'sessions': {day: {'params': {'reps': 5}}}})
        self.assertTrue(hard(kept)[0].limiter)
        changed = planner.apply_review(plan(ONE_MINUTE), {'sessions': {day: {'session_type': 'tempo'}}})
        self.assertEqual(hard(changed)[0].limiter, '')

    def test_short_interval_sessions_build_valid_structures(self):
        ctx = {'mode': 'power', 'ftp': 275}
        for kind, title in (('sprint', 'Sprints 6 × 15 s'), ('anaerobic', 'Anaerobic 6 × 1 min')):
            structure, name, workout_type, _, _ = lib.build(kind, {}, ctx)
            self.assertEqual(name, title)
            validate_structure(structure)
            self.assertIn(workout_type, ('Sprint', 'Anaerobic'))


NOW = datetime(2026, 12, 16, 18, tzinfo=dt_timezone.utc)
NEXT_WEEK = date(2026, 12, 21)


def efforts(**watts):
    return {'power': {key.lstrip('s'): {'value': value, 'offset_seconds': 0} for key, value in watts.items()}}


@patch('django.utils.timezone.now', return_value=NOW)
class LimiterSwitchTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', health_data_consent_at=NOW, user=get_user_model().objects.create_user('rider'),
            training_zones={'source': 'strava', 'ftp': 275, 'ftp_is_estimated': False, 'hr_zones': HR})
        self.coach = Athlete.objects.create(name='Coach', role='coach', user=get_user_model().objects.create_user('coach'))
        # Four riding days a week for 8 weeks, with an even shape except a weak 1-minute best.
        for week in range(8):
            for day, minutes, heart_rate in ((1, 60, 140), (3, 75, 158), (5, 150, 145), (6, 90, 138)):
                started = datetime.combine(NEXT_WEEK - timedelta(days=7 * (week + 1) - day), datetime.min.time(),
                                           tzinfo=dt_timezone.utc).replace(hour=9)
                hard = heart_rate == 158
                Activity.objects.create(athlete=self.rider, name='Tempo 2x12' if hard else 'Ride', sport_type='Ride',
                                        started_at=started, duration_seconds=minutes * 60,
                                        avg_power=210 if hard else 170, avg_hr=heart_rate,
                                        relative_effort=90 if hard else 50,
                                        best_efforts=efforts(s5=1170, s60=470, s300=336, s1200=300))

    def hard_sessions(self):
        week, = self.rider.training_weeks.all()
        return [w for w in Workout.objects.filter(training_week=week) if (w.plan or {}).get('hard')]

    def test_generation_leans_toward_the_limiter_until_it_is_turned_off(self, _now):
        built, _ = generate(self.rider, NEXT_WEEK, {})
        session, = self.hard_sessions()
        self.assertEqual(built.objective, 'progressive_overload', (built.objective_reason, built.state.facts.get('limiter')))
        self.assertEqual((session.plan['session_type'], session.workout_type), ('anaerobic', 'Anaerobic'))
        self.assertIn('1 min power', session.plan['limiter'])
        # An edit that keeps the session keeps the reason; replacing it drops the reason.
        session = adjust(session, 'reps', -1, sync=False)
        self.assertTrue(session.plan['limiter'])
        session = adjust(session, 'replace', 'tempo', sync=False)
        self.assertNotIn('limiter', session.plan)

        self.client.force_login(self.rider.user)
        self.assertTrue(self.client.get(PATH).json()['train_limiter'])
        response = self.client.patch(PATH, {'train_limiter': False}, content_type='application/json')
        self.assertEqual(response.json(), {'train_limiter': False})
        self.assertFalse(self.client.get(PATH).json()['train_limiter'])
        self.rider.refresh_from_db()
        generate(self.rider, NEXT_WEEK, {})
        session, = self.hard_sessions()
        self.assertNotEqual(session.plan['session_type'], 'anaerobic')
        self.assertNotIn('limiter', session.plan)

    def test_too_little_data_leaves_generation_unchanged(self, _now):
        Activity.objects.filter(athlete=self.rider).update(best_efforts=None)
        generate(self.rider, NEXT_WEEK, {})
        self.assertFalse(any('limiter' in w.plan for w in self.hard_sessions()))

    def test_the_active_coach_can_change_the_switch_and_others_cannot(self, _now):
        path = f'/api/coach/athletes/{self.rider.pk}/power-profile/'
        self.client.force_login(self.coach.user)
        self.assertEqual(self.client.patch(path, {'train_limiter': False}, content_type='application/json').status_code, 404)
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.assertEqual(self.client.patch(path, {'train_limiter': 'no'}, content_type='application/json').status_code, 400)
        response = self.client.patch(path, {'train_limiter': False}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.rider.refresh_from_db()
        self.assertIs(self.rider.plan_preferences['train_limiter'], False)
        self.assertFalse(self.client.get(path).json()['train_limiter'])
