"""The critical power test: scheduled, fitted from the test ride's 3- and 12-minute efforts alone, accepted by the
rider or approved by their coach, and then used for CP and W′ while it's recent."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete
from training.services import cp_test
from training.services.season_analysis import FIT_PERIOD, power_model

# Relative to now, so the tests don't expire with the 90-day window.
NOW = timezone.now().replace(microsecond=0)
TODAY = NOW.date()
RIDDEN = NOW - timedelta(days=1)


def efforts(short, long, short_at=900, long_at=2280):
    return {'power': {'180': {'value': short, 'offset_seconds': short_at}, '720': {'value': long, 'offset_seconds': long_at}}}


class CriticalPowerTestTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('cp-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client.force_login(self.user)
        patcher = patch('training.views.cp_test.athlete_today', return_value=TODAY)
        patcher.start()
        self.addCleanup(patcher.stop)

    def ridden(self, short=400, long=300, seconds=3600, short_at=900, long_at=2280, started=None, **ride):
        workout = cp_test.schedule(self.athlete, TODAY)
        activity = Activity.objects.create(athlete=self.athlete, started_at=started or RIDDEN,
                                           duration_seconds=seconds, best_efforts=efforts(short, long, short_at, long_at),
                                           avg_power_source='measured', **ride)
        workout.completed_activity = activity
        workout.save(update_fields=['completed_activity'])
        return workout

    def test_the_fit_uses_the_two_efforts_alone(self):
        fitted = cp_test.result(self.ridden())
        # work = W′ + CP × t: 400 W for 180 s and 300 W for 720 s give CP 267 W and W′ 24 kJ.
        self.assertEqual((fitted['status'], fitted['cp_watts'], fitted['w_prime_joules']), ('fitted', 267, 24000))
        self.assertEqual((fitted['three_minute_watts'], fitted['twelve_minute_watts']), (400, 300))
        # Dated by the ride, not the schedule.
        late = cp_test.result(self.ridden(started=NOW - timedelta(days=5)))
        self.assertEqual(late['date'], (NOW - timedelta(days=5)).date().isoformat())

    def test_tests_that_cant_be_fitted_say_why(self):
        self.assertEqual(cp_test.result(cp_test.schedule(self.athlete, TODAY))['status'], 'not_ridden')
        self.assertEqual(cp_test.result(self.ridden(short=300, long=310))['status'], 'not_all_out')
        self.assertEqual(cp_test.result(self.ridden(seconds=600))['status'], 'too_short')
        # The best 3 minutes inside the best 12 is one effort, not two; and where they lie must be known.
        self.assertEqual(cp_test.result(self.ridden(short_at=1000, long_at=900))['status'], 'not_separate')
        self.assertEqual(cp_test.result(self.ridden(short_at=None))['status'], 'not_separate')
        estimated = self.ridden()
        Activity.objects.filter(pk=estimated.completed_activity_id).update(avg_power_source='estimated')
        estimated.refresh_from_db()
        self.assertEqual(cp_test.result(estimated)['status'], 'no_power')

    def test_scheduling_and_accepting_without_a_coach(self):
        self.assertEqual(self.client.post('/api/cp-test/', {'date': (TODAY - timedelta(days=3)).isoformat()},
                                          content_type='application/json').status_code, 400)
        for offset in range(5, 11):
            response = self.client.post('/api/cp-test/', {'date': (TODAY + timedelta(days=offset)).isoformat()},
                                        content_type='application/json')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['tests'][0]['status'], 'not_ridden')
        workout = self.ridden()
        fitted = cp_test.result(workout)
        # Six tests still to ride don't hide the ridden one.
        self.assertEqual(self.client.get('/api/cp-test/').json()['tests'][0]['workout_id'], workout.id)
        stale = self.client.post('/api/cp-test/accept/', {'workout_id': workout.id, 'revision': 'old'}, content_type='application/json')
        self.assertEqual(stale.status_code, 409)
        accepted = self.client.post('/api/cp-test/accept/', {'workout_id': workout.id, 'revision': fitted['revision']},
                                    content_type='application/json')
        self.assertEqual(accepted.status_code, 200, accepted.content)
        self.assertEqual(accepted.json()['current']['cp_watts'], 267)
        # The accepted test is the rider's CP and W′ while it's in the window.
        self.athlete.refresh_from_db()
        # Compared as a moment: a ride later that day doesn't use a test ridden that evening, and vice versa.
        before = RIDDEN - timedelta(hours=1)
        self.assertNotEqual(power_model(self.athlete, before - FIT_PERIOD, before)['status'], 'tested')
        end = NOW
        self.assertEqual(power_model(self.athlete, end - FIT_PERIOD, end)['status'], 'tested')
        later = end + timedelta(days=200)
        self.assertNotEqual(power_model(self.athlete, later - FIT_PERIOD, later)['status'], 'tested')
        with patch('training.services.cp_test.FIT_PERIOD', timedelta(0)):   # the test now lies outside the window
            state = self.client.get('/api/cp-test/').json()
            self.assertIsNone(state['current'])                         # expired: not shown as in use
            self.assertEqual(state['tests'][0]['status'], 'expired')    # and can't be accepted again

    def test_a_coached_rider_sends_the_result_for_approval(self):
        coach_user = get_user_model().objects.create_user('cp-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        workout = self.ridden()
        fitted = cp_test.result(workout)
        sent = self.client.post('/api/cp-test/accept/', {'workout_id': workout.id, 'revision': fitted['revision']},
                                content_type='application/json').json()
        self.assertIsNone(sent['current'])
        proposal = sent['proposal']
        self.assertEqual(proposal['cp_watts'], 267)
        self.client.force_login(coach_user)
        url = f'/api/coach/athletes/{self.athlete.id}/cp-proposal/'
        # A ride changed after sending withdraws the result instead of approving it unseen.
        Activity.objects.filter(pk=workout.completed_activity_id).update(best_efforts=efforts(420, 300))
        self.assertEqual(self.client.post(url, {'approve': True, 'proposal_id': proposal['id']},
                                          content_type='application/json').status_code, 409)
        Activity.objects.filter(pk=workout.completed_activity_id).update(best_efforts=efforts(400, 300))
        self.client.force_login(self.user)
        proposal = self.client.post('/api/cp-test/accept/', {'workout_id': workout.id, 'revision': fitted['revision']},
                                    content_type='application/json').json()['proposal']
        self.client.force_login(coach_user)
        self.assertEqual(self.client.post(url, {'approve': True, 'proposal_id': 'other'}, content_type='application/json').status_code, 409)
        approved = self.client.post(url, {'approve': True, 'proposal_id': proposal['id']}, content_type='application/json')
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual((approved.json()['current']['w_prime_joules'], approved.json()['proposal']), (24000, None))
        # The coach can schedule a test for the athlete too.
        scheduled = self.client.post(f'/api/coach/athletes/{self.athlete.id}/cp-test/', {'date': (TODAY + timedelta(days=7)).isoformat()},
                                     content_type='application/json')
        self.assertEqual(scheduled.status_code, 201)
        self.assertEqual(len(scheduled.json()['tests']), 2)
