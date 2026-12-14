"""Earlier Strava rides offered for laying their timeline over a ride's."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete

NOW = timezone.now()


class PastRidesTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('past-rides')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider')
        self.ride = self.activity(0, 'Today', strava_id=100)

    def activity(self, days_ago, name, **fields):
        fields.setdefault('sport_type', 'Ride')
        return Activity.objects.create(athlete=self.athlete, name=name, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, **fields)

    def past(self, ride=None):
        return self.client.get(f'/api/activities/{(ride or self.ride).pk}/past-rides/')

    def test_lists_earlier_strava_rides_from_the_last_90_days_newest_first(self):
        week = self.activity(7, 'Last week', strava_id=101, is_indoor=True)
        self.activity(2, 'Yesterday-ish', strava_id=102)
        self.activity(3, 'FIT only')                          # no Strava timeline to load
        self.activity(4, 'Run', strava_id=103, sport_type='Run')
        self.activity(120, 'Last season', strava_id=104)
        self.activity(-1, 'Tomorrow', strava_id=105)
        Activity.objects.create(athlete=Athlete.objects.create(name='Other'), name='Other', strava_id=106,
                                sport_type='Ride', started_at=NOW - timedelta(days=1), duration_seconds=60)
        rides = self.past().json()
        self.assertEqual([ride['name'] for ride in rides], ['Yesterday-ish', 'Last week'])
        self.assertEqual(rides[1], {'id': week.id, 'name': 'Last week', 'date': rides[1]['date'],
                                    'duration_seconds': 3600, 'is_indoor': True})

    def test_at_most_30_rides(self):
        for day in range(1, 40):
            self.activity(day, f'Ride {day}', strava_id=200 + day)
        self.assertEqual(len(self.past().json()), 30)

    def test_another_riders_ride_is_not_found(self):
        other = get_user_model().objects.create_user('other')
        self.client.force_login(other)
        Athlete.objects.create(user=other, name='Other')
        self.assertEqual(self.past().status_code, 404)

    def test_route_repeats_include_older_and_unlinked_fit_rides_with_the_same_name(self):
        self.athlete.health_data_consent_at = NOW
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.ride.route_label = 'River Loop'
        self.ride.save(update_fields=['route_label'])
        old = self.activity(130, 'Last season', route_label='river loop', strava_id=102)
        fit = self.activity(7, 'FIT only', route_label='RIVER LOOP')
        self.activity(2, 'Another route', route_label='Hill', strava_id=104)
        self.activity(4, 'Run', route_label='River Loop', sport_type='Run', strava_id=105)
        Activity.objects.create(athlete=Athlete.objects.create(name='Other'), name='Other',
                                route_label='River Loop', started_at=NOW - timedelta(days=1), duration_seconds=60)
        url = f'/api/activities/{self.ride.pk}/past-rides/'
        result = self.client.get(url, {'same_route': '1'})
        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual([(row['id'], row['has_strava']) for row in result.json()], [(fit.pk, False), (old.pk, True)])
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(url, {'same_route': '1'}).status_code, 403)
