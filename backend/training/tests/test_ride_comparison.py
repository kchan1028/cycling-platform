from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete
from training.services.ride_comparison import ride_comparison
from training.tests.test_interval_analysis import START


class RideComparisonTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('compare-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())

    def ride(self, days_ago, effort=None, minutes=60, climbing=None, **fields):
        return Activity.objects.create(athlete=self.athlete, started_at=START - timedelta(days=days_ago),
                                       duration_seconds=minutes * 60, relative_effort=effort, elevation_m=climbing,
                                       **fields)

    def test_ranks_against_the_same_kind_of_ride_in_the_year_before(self):
        for day, effort in enumerate((50, 60, 70, 80, 90, 200), start=1):
            self.ride(day, effort, minutes=60 + day, climbing=100 * day)
        self.ride(400, 10)  # Older than a year.
        self.ride(3, 5, sport_type='VirtualRide')  # Indoor rides are a different kind.
        self.ride(4, 6, is_indoor=True)
        self.ride(-1, 1)  # After the ride.
        self.ride(2, 999, sport_type='Run')
        ride = self.ride(0, 95, minutes=120, climbing=None)

        result = ride_comparison(ride)

        self.assertEqual(result['kind'], 'outdoor')
        by_metric = {item['metric']: item for item in result['metrics']}
        self.assertEqual(set(by_metric), {'effort', 'duration'})  # No climbing recorded on this ride.
        self.assertEqual(by_metric['effort'], {'metric': 'effort', 'value': 95, 'usual': 75.0, 'rides': 6,
                                               'percent_below': 83, 'percent_above': 17})
        self.assertEqual(by_metric['duration']['percent_below'], 100)

    def test_needs_five_earlier_rides_with_the_value(self):
        for day in range(1, 5):
            self.ride(day, 50)
        self.ride(5, None, minutes=0)  # No effort, and no moving time to rank either.
        result = ride_comparison(self.ride(0, 80))
        self.assertIsNone(result)  # 4 rides with an effort and 4 with a moving time.
        self.assertIsNone(ride_comparison(self.ride(-10, 80, sport_type='VirtualRide')))  # No earlier indoor rides.

    def test_indoor_ride_compares_with_indoor_rides_only(self):
        for day in range(1, 6):
            self.ride(day, None, minutes=30, sport_type='VirtualRide')
        self.ride(6, None, minutes=300)
        result = ride_comparison(self.ride(0, None, minutes=45, is_indoor=True))
        self.assertEqual(result['kind'], 'indoor')
        self.assertEqual(result['metrics'], [{'metric': 'duration', 'value': 2700, 'usual': 1800, 'rides': 5,
                                              'percent_below': 100, 'percent_above': 0}])

    def test_rider_and_coach_ride_pages_include_the_comparison(self):
        for day in range(1, 6):
            self.ride(day, 40)
        ride = self.ride(0, 80)
        self.client.force_login(self.user)
        response = self.client.get(f'/api/activities/{ride.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['comparison']['metrics'][0]['percent_below'], 100)

        coach = Athlete.objects.create(user=get_user_model().objects.create_user('compare-coach'), name='Coach',
                                       role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach.user)
        response = self.client.get(f'/api/coach/athletes/{self.athlete.pk}/rides/{ride.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['comparison']['kind'], 'outdoor')
