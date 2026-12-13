"""Rides come in only through Strava, Wahoo or a FIT upload, which check
training data consent. The activities API reads them and runs its named
actions; it has no create, edit or delete of the ride itself."""
from datetime import datetime, timezone

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete


class ActivityApiReadOnlyTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('reader')
        self.client.force_login(user)
        # No training data consent: the API must not become a way to store rides anyway.
        self.athlete = Athlete.objects.create(user=user, name='Rider')
        self.ride = Activity.objects.create(athlete=self.athlete, name='Commute', duration_seconds=1800, avg_hr=140,
                                            started_at=datetime(2026, 12, 1, 8, tzinfo=timezone.utc))
        self.url = f'/api/activities/{self.ride.pk}/'

    def test_a_ride_cannot_be_created_through_the_api(self):
        response = self.client.post('/api/activities/', {'name': 'Made up', 'duration_seconds': 3600, 'avg_hr': 150,
                                                         'started_at': '2026-12-02T08:00:00Z'}, content_type='application/json')
        self.assertEqual(response.status_code, 405)
        self.assertEqual(Activity.objects.count(), 1)

    def test_a_ride_cannot_be_rewritten_or_deleted(self):
        for method in (self.client.patch, self.client.put):
            response = method(self.url, {'avg_hr': 199, 'source': 'strava', 'strava_id': 42}, content_type='application/json')
            self.assertEqual(response.status_code, 405)
        self.assertEqual(self.client.delete(self.url).status_code, 405)
        self.ride.refresh_from_db()
        self.assertEqual((self.ride.avg_hr, self.ride.strava_id), (140, None))

    def test_the_rider_still_reads_their_rides(self):
        self.assertEqual([ride['id'] for ride in self.client.get('/api/activities/').json()], [self.ride.pk])
        self.assertEqual(self.client.get(self.url).json()['name'], 'Commute')
