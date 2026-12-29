"""Shared links: a ride or monthly recap anyone with the link can read, from FIT and Wahoo data only (never Strava),
without route unless asked, revocable, and gone when training data consent is withdrawn."""
from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, ShareLink
from training.tests.consent import withdrawal

URL = '/api/shares/'
EFFORTS = {'power': {'60': {'value': 410, 'offset_seconds': 100}, '300': {'value': 330, 'offset_seconds': 600}}}


class ShareLinkTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('share-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(self.user)
        self.fit = self.ride('fit', 'Hill repeats', best_efforts=EFFORTS, avg_power=210, avg_power_source='measured')
        self.strava = self.ride('strava', 'Morning Ride', strava_id=5)
        self.ride('wahoo', 'Trainer', day=3)

    def ride(self, source, name, day=1, **fields):
        return Activity.objects.create(athlete=self.athlete, source=source, name=name, sport_type='Ride',
                                       started_at=datetime(2026, 11, day, 9, tzinfo=dt_timezone.utc), duration_seconds=3600,
                                       distance_km=30, elevation_m=400, **fields)

    def share(self, **data):
        return self.client.post(URL, data, content_type='application/json')

    def read(self, slug):
        self.client.logout()
        response = self.client.get(f'/api/shared/{slug}/')
        self.client.force_login(self.user)
        return response

    def test_a_fit_ride_is_shared_without_its_route_or_anything_private(self):
        response = self.share(kind='ride', activity_id=self.fit.id)
        self.assertEqual(response.status_code, 201, response.content)
        shared = self.read(response.json()['created']).json()
        self.assertEqual((shared['name'], shared['avg_power'], shared['route']), ('Hill repeats', 210, None))
        self.assertEqual(shared['best_efforts'], [{'seconds': 60, 'watts': 410, 'new_best': True},
                                                  {'seconds': 300, 'watts': 330, 'new_best': True}])
        # A later FIT ride with a lower 1-minute power isn't a new best; a Strava ride never counts in the comparison.
        later = self.ride('fit', 'Easy', day=5, best_efforts={'power': {'60': {'value': 380, 'offset_seconds': 5}}})
        self.ride('strava', 'Faster on Strava', day=4, strava_id=9, best_efforts={'power': {'60': {'value': 900, 'offset_seconds': 5}}})
        efforts = self.read(self.share(kind='ride', activity_id=later.id).json()['created']).json()['best_efforts']
        self.assertEqual(efforts, [{'seconds': 60, 'watts': 380, 'new_best': False}])
        self.assertEqual(self.share(kind='recap', month='0000-01').status_code, 400)
        self.assertEqual(set(shared), {'kind', 'rider', 'name', 'date', 'duration_seconds', 'distance_km', 'elevation_m',
                                       'avg_power', 'best_efforts', 'route'})
        # The route needs the ride's kept FIT file.
        self.assertEqual(self.share(kind='ride', activity_id=self.fit.id, include_route=True).status_code, 400)

    def test_strava_rides_cant_be_shared_and_recaps_leave_them_out(self):
        refused = self.share(kind='ride', activity_id=self.strava.id)
        self.assertEqual(refused.status_code, 400)
        self.assertIn('Strava', refused.json()['detail'])
        self.assertFalse(self.client.get(f'/api/activities/{self.strava.id}/').json()['share']['can_share'])
        recap = self.read(self.share(kind='recap', month='2026-11').json()['created']).json()
        self.assertEqual((recap['rides'], recap['hours'], recap['distance_km']), (2, 2.0, 60.0))   # the FIT and Wahoo rides
        self.assertEqual(recap['best_efforts'][0], {'seconds': 60, 'watts': 410})
        with patch('training.services.share_links.athlete_today', return_value=datetime(2026, 12, 15).date()):
            self.assertEqual(self.share(kind='recap', month='2027-02').status_code, 400)

    def test_revoking_withdrawing_consent_or_another_rider(self):
        slug = self.share(kind='ride', activity_id=self.fit.id).json()['created']
        link = ShareLink.objects.get(slug=slug)
        other = get_user_model().objects.create_user('someone-else')
        Athlete.objects.create(user=other, name='Other')
        self.client.force_login(other)
        self.assertEqual(self.client.delete(f'{URL}{link.id}/').status_code, 404)
        self.assertEqual(self.client.get(URL).json(), {'links': []})
        self.client.force_login(self.user)
        self.assertEqual([l['slug'] for l in self.client.get(URL).json()['links']], [slug])
        self.client.delete(f'{URL}{link.id}/')
        self.assertEqual(self.read(slug).status_code, 404)
        second = self.share(kind='recap', month='2026-11').json()['created']
        with patch('training.views.account.deauthorize'):
            self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.assertEqual(self.read(second).status_code, 404)
        self.assertFalse(ShareLink.objects.exists())
