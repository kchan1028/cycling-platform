"""An FTP suggestion from the rider's 90-day CP fit, with the rides behind it; the rider accepts it,
or a coached rider sends it to their coach."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.interval_results import save as save_interval_result
from training.services.ftp_suggestion import ftp_suggestion
from training.tests.test_weekly_plan import WEEK

# Efforts on P = 280 + 20 000 / t: a CP of 280 W.
EFFORTS = {180: 391, 300: 347, 600: 313, 1200: 297}


class FtpSuggestionTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('suggest')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=250, performance_data_confirmed=True,
                                              health_data_consent_at=timezone.now())
        now = timezone.now()
        self.indoor = self.ride('Trainer VO2', now - timedelta(days=10), True, (180, 300))
        self.outdoor = self.ride('Hill repeats', now - timedelta(days=5), False, (600, 1200))
        self.client.force_login(self.user)

    def ride(self, name, started, indoor, seconds):
        return Activity.objects.create(
            athlete=self.athlete, name=name, sport_type='Ride', duration_seconds=3600, started_at=started, is_indoor=indoor,
            best_efforts={'power': {str(s): {'value': EFFORTS[s]} for s in seconds}})

    def week(self):
        return self.client.get(f'/api/training-week/?start={WEEK.isoformat()}').json()

    def accept(self, revision=None):
        revision = revision or ftp_suggestion(self.athlete, timezone.now())['revision']
        return self.client.post('/api/training-week/ftp/suggestion/', {'start': WEEK.isoformat(), 'revision': revision},
                                content_type='application/json')

    def test_suggests_the_fitted_cp_with_the_rides_behind_it(self):
        suggestion = self.week()['ftp_suggestion']
        self.assertEqual((suggestion['watts'], suggestion['current_ftp']), (280, 250))
        self.assertEqual([(e['seconds'], e['watts'], e['ride'], e['indoor']) for e in suggestion['efforts']],
                         [(180, 391, 'Trainer VO2', True), (300, 347, 'Trainer VO2', True),
                          (600, 313, 'Hill repeats', False), (1200, 297, 'Hill repeats', False)])

    def test_no_suggestion_for_a_small_change_without_consent_or_without_a_fit(self):
        self.athlete.ftp = 275                         # within 3% of 280
        self.athlete.save(update_fields=['ftp'])
        self.assertIsNone(ftp_suggestion(self.athlete, timezone.now()))
        self.athlete.ftp = 250
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['ftp', 'health_data_consent_at'])
        self.assertIsNone(ftp_suggestion(self.athlete, timezone.now()))
        self.athlete.health_data_consent_at = timezone.now()
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.outdoor.delete()                          # no effort of 10 minutes or more: no fit
        self.assertIsNone(ftp_suggestion(self.athlete, timezone.now()))

    def test_accepting_sets_the_rider_ftp_and_the_suggestion_goes(self):
        week = self.accept().json()
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, week['ftp'], week['ftp_suggestion']), (280, 280, None))

    def test_a_suggestion_that_changed_is_not_accepted_unseen(self):
        shown = ftp_suggestion(self.athlete, timezone.now())['revision']
        self.assertEqual(self.accept('not-it').status_code, 409)
        # A changed ride changes the evidence though the FTP stays 280 W: what the rider saw is refused.
        Activity.objects.filter(pk=self.outdoor.pk).update(name='Hill repeats, renamed')
        self.assertEqual(ftp_suggestion(self.athlete, timezone.now())['watts'], 280)
        self.assertEqual(self.accept(shown).status_code, 409)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)

    def test_a_coached_rider_sends_it_to_the_coach_with_its_rides(self):
        coach_user = get_user_model().objects.create_user('suggest-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        week = self.accept().json()
        self.assertEqual((week['ftp_proposal']['watts'], week['ftp_proposal']['source']), (280, 'suggestion'))
        self.assertIsNone(week['ftp_suggestion'])     # waiting for the coach instead
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
        self.client.force_login(coach_user)
        proposal = self.client.get('/api/coach/roster/').json()['athletes'][0]['ftp_proposal']
        self.assertEqual((proposal['watts'], proposal['current_ftp']), (280, 250))
        self.assertEqual({e['ride'] for e in proposal['efforts']}, {'Trainer VO2', 'Hill repeats'})

    def test_three_measured_holds_are_evidence_without_changing_the_ftp(self):
        now = timezone.now()
        for offset in (10, 9, 8, 7):
            ride = self.ride(f'Threshold day {offset}', now - timedelta(days=offset), None, ())
            workout = Workout.objects.create(
                athlete=self.athlete, name='Threshold', workout_type='Threshold', status='completed',
                scheduled_date=ride.started_at.date(), completed_activity=ride,
                plan={'session_type': 'threshold', 'hard': True},
            )
            intervals = [{'step': {'kind': 'work', 'duration': {'seconds': 900}}, 'target_bands': {'power': {}},
                          'target_time': {'power': {'below_seconds': 120, 'within_seconds': 780, 'above_seconds': 0}}}]
            save_interval_result(workout, ride, intervals, 'strava' if offset == 7 else 'fit',
                                 0, self.athlete.health_data_consent_at, now)
        suggestion = self.week()['ftp_suggestion']
        self.assertEqual(suggestion['watts'], 280)
        self.assertEqual([e['ride'] for e in suggestion['interval_evidence']],
                         ['Threshold day 8', 'Threshold day 9', 'Threshold day 10'])
