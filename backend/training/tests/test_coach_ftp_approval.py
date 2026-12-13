"""A coached athlete sends the FTP their test points to to their coach, who
approves it (the plan uses it) or declines it."""
from django.contrib.auth import get_user_model

from training.models import Athlete, CoachAthlete
from training.tests.test_ftp_from_test import FtpFromTestTests
from training.tests.test_weekly_plan import WEEK


class CoachFtpApprovalTests(FtpFromTestTests):
    def setUp(self):
        super().setUp()
        self.coach_user = get_user_model().objects.create_user('ftp-coach')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.athlete, status='active')

    def propose(self):
        return self.client.post('/api/training-week/ftp/propose/', {'start': WEEK.isoformat()}, content_type='application/json')

    def decide(self, approve, watts):
        return self.client.post(f'/api/coach/athletes/{self.athlete.id}/ftp-proposal/', {'approve': approve, 'watts': watts},
                                content_type='application/json')

    def roster_proposal(self):
        return self.client.get('/api/coach/roster/').json()['athletes'][0]['ftp_proposal']

    def test_the_coach_approves_the_tests_ftp_and_the_plan_uses_it(self):
        self.ride_the_test(304)
        week = self.propose().json()
        self.assertTrue(week['has_coach'])
        self.assertEqual(week['ftp_proposal']['watts'], 289)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)       # not used until the coach approves
        self.client.force_login(self.coach_user)
        proposal = self.roster_proposal()
        self.assertEqual((proposal['watts'], proposal['twenty_minute'], proposal['ride']), (289, 304, 'Test ride'))
        self.assertEqual(self.decide(True, 289).json(), {'approved': True, 'ftp': 289})
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, self.athlete.ftp_proposal), (289, None))
        self.assertIsNone(self.roster_proposal())

    def test_declining_leaves_the_ftp_and_a_stale_answer_is_refused(self):
        self.ride_the_test(304)
        self.propose()
        self.client.force_login(self.coach_user)
        self.assertEqual(self.decide(True, 300).status_code, 409)     # not the FTP the athlete sent
        self.assertEqual(self.decide(False, 289).json()['approved'], False)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, self.athlete.ftp_proposal), (None, None))
        self.assertEqual(self.decide(True, 289).status_code, 404)     # nothing waiting now
        for body in ({'approve': 'yes', 'watts': 289}, {'approve': True}):
            self.assertEqual(self.client.post(f'/api/coach/athletes/{self.athlete.id}/ftp-proposal/', body,
                                              content_type='application/json').status_code, 400)

    def test_only_a_coached_athlete_with_a_ridden_test_can_send_and_only_their_coach_can_decide(self):
        self.assertEqual(self.propose().status_code, 400)               # no ridden test yet
        self.ride_the_test(304)
        self.link.status = 'pending'
        self.link.save()
        self.assertEqual(self.propose().status_code, 400)               # no active coach
        self.link.status = 'active'
        self.link.save()
        self.propose()
        stranger_user = get_user_model().objects.create_user('other-coach')
        Athlete.objects.create(user=stranger_user, name='Other', role='coach')
        self.client.force_login(stranger_user)
        self.assertIn(self.decide(True, 289).status_code, (403, 404))
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
