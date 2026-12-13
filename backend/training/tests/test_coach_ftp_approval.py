"""While an athlete has a coach, an FTP change (from a test or typed in) goes to
the coach, who approves it (the plan uses it) or declines it."""
from django.contrib.auth import get_user_model

from training.models import Athlete, CoachAthlete
from training.tests.test_ftp_from_test import FtpFromTestTests
from training.tests.test_weekly_plan import WEEK


class CoachFtpApprovalTests(FtpFromTestTests):
    def setUp(self):
        super().setUp()
        self.coach_user = get_user_model().objects.create_user('ftp-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.rider_user = self.athlete.user

    def coached(self):
        # Linked per test, so the inherited tests keep checking a rider without a coach.
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.athlete, status='active')

    def propose(self):
        return self.client.post('/api/training-week/ftp/propose/', {'start': WEEK.isoformat()}, content_type='application/json')

    def decide(self, approve, proposal_id):
        return self.client.post(f'/api/coach/athletes/{self.athlete.id}/ftp-proposal/',
                                {'approve': approve, 'proposal_id': proposal_id}, content_type='application/json')

    def roster_proposal(self):
        return self.client.get('/api/coach/roster/').json()['athletes'][0]['ftp_proposal']

    def test_the_coach_approves_the_tests_ftp_and_the_plan_uses_it(self):
        self.coached()
        self.ride_the_test(304)
        week = self.propose().json()
        self.assertTrue(week['has_coach'])
        self.assertEqual(week['ftp_proposal']['watts'], 289)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)       # not used until the coach approves
        self.client.force_login(self.coach_user)
        proposal = self.roster_proposal()
        self.assertEqual((proposal['watts'], proposal['twenty_minute'], proposal['ride']), (289, 304, 'Test ride'))
        self.assertEqual(self.decide(True, proposal['id']).json(), {'approved': True, 'ftp': 289})
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, self.athlete.ftp_proposal), (289, None))
        self.assertIsNone(self.roster_proposal())

    def test_declining_leaves_the_ftp_and_a_stale_answer_is_refused(self):
        self.coached()
        self.ride_the_test(304)
        first = self.propose().json()['ftp_proposal']['id']
        newer = self.propose().json()['ftp_proposal']['id']          # sent again: same watts, new proposal
        self.client.force_login(self.coach_user)
        self.assertEqual(self.decide(True, first).status_code, 409)   # not the proposal waiting now
        self.assertEqual(self.decide(False, newer).json()['approved'], False)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, self.athlete.ftp_proposal), (None, None))
        self.assertEqual(self.decide(True, newer).status_code, 404)   # nothing waiting now
        for body in ({'approve': 'yes', 'proposal_id': newer}, {'approve': True}, {'approve': True, 'proposal_id': 5}):
            self.assertEqual(self.client.post(f'/api/coach/athletes/{self.athlete.id}/ftp-proposal/', body,
                                              content_type='application/json').status_code, 400)

    def test_only_a_coached_athlete_with_a_ridden_test_can_send_and_only_their_coach_can_decide(self):
        self.assertEqual(self.propose().status_code, 400)               # no coach yet
        self.coached()
        self.assertEqual(self.propose().status_code, 400)               # no ridden test yet
        self.ride_the_test(304)
        proposal_id = self.propose().json()['ftp_proposal']['id']
        stranger_user = get_user_model().objects.create_user('other-coach')
        Athlete.objects.create(user=stranger_user, name='Other', role='coach')
        self.client.force_login(stranger_user)
        self.assertIn(self.decide(True, proposal_id).status_code, (403, 404))
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)

    def test_a_typed_ftp_or_a_profile_change_also_waits_for_the_coach(self):
        self.coached()
        week = self.client.post('/api/training-week/ftp/', {'start': WEEK.isoformat(), 'ftp': 275},
                                content_type='application/json').json()
        self.assertEqual((week['ftp'], week['ftp_proposal']['watts'], week['ftp_proposal']['source']), (None, 275, 'entered'))
        self.assertEqual(self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': 300},
                                           content_type='application/json').status_code, 400)
        self.assertEqual(self.client.patch(f'/api/athletes/{self.athlete.id}/', {'ftp': self.athlete.ftp},
                                           content_type='application/json').status_code, 200)   # unchanged is fine

    def test_a_coach_linked_later_or_a_lost_coach_leaves_no_proposal_waiting(self):
        self.coached()
        self.ride_the_test(304)
        self.propose()
        later_user = get_user_model().objects.create_user('later-coach')
        later = Athlete.objects.create(user=later_user, name='Later', role='coach')
        CoachAthlete.objects.create(coach=later, athlete=self.athlete, status='active')
        self.client.force_login(later_user)
        later_row = [a for a in self.client.get('/api/coach/roster/').json()['athletes'] if a['athlete']['id'] == self.athlete.id][0]
        self.assertIsNone(later_row['ftp_proposal'])                    # sent before they coached the athlete
        self.link.delete()
        CoachAthlete.objects.filter(coach=later).delete()
        self.client.force_login(self.rider_user)
        self.assertIsNone(self.week()['ftp_proposal'])                  # no coach left to answer it

    def test_clearing_the_ftp_asks_the_coach_to_go_back_to_the_strava_or_profile_ftp(self):
        self.athlete.plan_ftp = 280
        self.athlete.save()
        self.coached()
        week = self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'ftp': None},
                                content_type='application/json').json()
        self.assertEqual((week['ftp'], week['ftp_proposal']['watts']), (280, None))
        self.client.force_login(self.coach_user)
        self.decide(True, self.roster_proposal()['id'])
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)

    def test_a_coach_removed_and_added_again_does_not_inherit_the_old_proposal(self):
        self.coached()
        self.ride_the_test(304)
        self.propose()
        self.link.delete()
        CoachAthlete.objects.create(coach=self.coach, athlete=self.athlete, status='active')
        self.client.force_login(self.coach_user)
        self.assertIsNone(self.roster_proposal())

