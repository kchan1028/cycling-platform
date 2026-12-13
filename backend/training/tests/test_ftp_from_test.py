"""After a ridden FTP test, This Week offers the FTP it points to (95% of
the test ride's 20-minute power) and can save it as the rider's FTP."""
from datetime import datetime, time, timedelta

from django.utils import timezone

from training.models import Activity
from training.tests.test_week_plan_inputs import SignedInRiderTests
from training.tests.test_weekly_plan import WEEK


class FtpFromTestTests(SignedInRiderTests):
    def setUp(self):
        super().setUp()
        self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': {'ftp_test': True}},
                         content_type='application/json')
        self.test = self.athlete.training_weeks.get(week_start=WEEK).sessions.get(plan__session_type='ftp_test')

    def ride_the_test(self, twenty_minute, days_late=0):
        ridden = timezone.make_aware(datetime.combine(self.test.scheduled_date + timedelta(days=days_late), time(9)))
        ride = Activity.objects.create(athlete=self.athlete, name='Test ride', sport_type='Ride', duration_seconds=3600,
                                       distance_km=30, started_at=ridden, power_bests={'20min': twenty_minute})
        self.test.completed_activity = ride
        self.test.save()

    def week(self):
        return self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()

    def test_nothing_until_the_test_is_ridden(self):
        self.assertIsNone(self.week()['ftp_from_test'])

    def test_a_ridden_test_offers_95_percent_of_its_20_minute_power(self):
        self.ride_the_test(304)
        offer = self.week()['ftp_from_test']
        self.assertEqual((offer['watts'], offer['twenty_minute'], offer['ride']), (289, 304, 'Test ride'))
        self.assertEqual(offer['date'], self.test.scheduled_date.isoformat())

    def test_the_offer_dates_the_ride_not_the_plan(self):
        self.ride_the_test(304, days_late=1)
        self.assertEqual(self.week()['ftp_from_test']['date'], (self.test.scheduled_date + timedelta(days=1)).isoformat())

    def test_saving_it_sets_the_this_week_ftp_and_ends_the_offer(self):
        self.ride_the_test(304)
        sessions_before = self.test.training_week.sessions.count()
        body = self.client.post('/api/training-week/ftp/', {'start': WEEK.isoformat(), 'ftp': 289},
                                content_type='application/json').json()
        self.assertEqual(body['ftp'], 289)
        self.assertIsNone(body['ftp_from_test'])
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.plan_ftp, 289)
        self.assertEqual(self.test.training_week.sessions.count(), sessions_before)   # the week isn't rebuilt

    def test_bad_values_are_refused(self):
        for bad in (None, 0, 2001, '289', True):
            response = self.client.post('/api/training-week/ftp/', {'start': WEEK.isoformat(), 'ftp': bad},
                                        content_type='application/json')
            self.assertEqual(response.status_code, 400, bad)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.plan_ftp)
