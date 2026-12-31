from datetime import datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, Event
from training.views import ActivityViewSet

STARTED = datetime(2026, 6, 6, 9, tzinfo=dt_timezone.utc)


class RideRaceTypeTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider = Athlete.objects.create(user=users.create_user('race-type-rider'), name='Rider')
        self.other = Athlete.objects.create(user=users.create_user('race-type-other'), name='Other')
        self.client.force_login(self.rider.user)

    def ride(self, athlete=None, sport='Ride', race=True, race_type=''):
        return Activity.objects.create(athlete=athlete or self.rider, name='Race', sport_type=sport, is_race=race,
                                       race_type=race_type, started_at=STARTED, duration_seconds=3600)

    def put(self, ride, body):
        return self.client.put(f'/api/activities/{ride.id}/race-type/', body, content_type='application/json')

    def test_the_rider_sets_and_clears_the_race_type(self):
        ride = self.ride()
        response = self.put(ride, {'race_type': 'criterium'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'race_type': 'criterium', 'race_type_suggestion': None})
        self.assertEqual(self.client.get(f'/api/activities/{ride.id}/').json()['race_type'], 'criterium')
        self.assertEqual(self.put(ride, {'race_type': ''}).json()['race_type'], '')
        ride.refresh_from_db()
        self.assertEqual(ride.race_type, '')

    def test_only_races_of_the_riders_own_take_a_known_type(self):
        self.assertEqual(self.put(self.ride(race=False), {'race_type': 'gravel'}).status_code, 400)
        ride = self.ride()
        self.assertEqual(self.put(ride, {'race_type': 'cyclocross'}).status_code, 400)
        self.assertEqual(self.put(ride, {'race_type': 'gravel', 'extra': 1}).status_code, 400)
        self.assertEqual(self.put(ride, ['gravel']).status_code, 400)
        self.assertEqual(self.put(self.ride(athlete=self.other), {'race_type': 'gravel'}).status_code, 404)
        # Not writable through the ride itself.
        self.assertEqual(self.client.patch(f'/api/activities/{ride.id}/', {'race_type': 'gravel'},
                                           content_type='application/json').status_code, 405)
        ride.refresh_from_db()
        self.assertEqual(ride.race_type, '')

    def test_a_type_is_suggested_from_the_strava_ride_type(self):
        suggestion = lambda ride: self.client.get(f'/api/activities/{ride.id}/').json()['race_type_suggestion']
        self.assertEqual(suggestion(self.ride(sport='GravelRide')),
                         {'race_type': 'gravel', 'source': 'sport_type', 'event': None})
        self.assertEqual(suggestion(self.ride(sport='MountainBikeRide'))['race_type'], 'mountain_bike')
        self.assertIsNone(suggestion(self.ride(sport='Ride')))   # a road ride could be any road race
        self.assertIsNone(suggestion(self.ride(sport='GravelRide', race=False)))
        self.assertIsNone(suggestion(self.ride(sport='GravelRide', race_type='road_race')))   # the rider chose

    def test_the_race_on_the_calendar_that_day_comes_first(self):
        Event.objects.create(created_by=self.rider, athlete=self.rider, event_type='race', title='Stage race',
                             event_date=STARTED.date().replace(day=4), end_date=STARTED.date().replace(day=8),
                             race_type='road_race')
        ride = self.ride(sport='GravelRide')
        self.assertEqual(self.client.get(f'/api/activities/{ride.id}/').json()['race_type_suggestion'],
                         {'race_type': 'road_race', 'source': 'event', 'event': 'Stage race'})
        # Another rider's race that day suggests nothing for this rider's ride.
        Event.objects.all().update(athlete=self.other, created_by=self.other)
        self.assertEqual(self.client.get(f'/api/activities/{ride.id}/').json()['race_type_suggestion']['source'],
                         'sport_type')


class MarkRaceTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider = Athlete.objects.create(user=users.create_user('mark-race-rider'), name='Rider')
        self.other = Athlete.objects.create(user=users.create_user('mark-race-other'), name='Other')
        self.client.force_login(self.rider.user)

    def ride(self, athlete=None, **fields):
        return Activity.objects.create(**{'athlete': athlete or self.rider, 'name': 'Crit', 'sport_type': 'GravelRide',
                                          'source': 'fit', 'started_at': STARTED, 'duration_seconds': 3600, **fields})

    def put(self, ride, body):
        return self.client.put(f'/api/activities/{ride.id}/race/', body, content_type='application/json')

    def test_the_rider_marks_a_ride_as_a_race_and_unmarks_it(self):
        for source in ('fit', 'wahoo'):
            ride = self.ride(source=source)
            response = self.put(ride, {'is_race': True})
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json(), {'is_race': True, 'race_type': '', 'race_type_suggestion': {
                'race_type': 'gravel', 'source': 'sport_type', 'event': None}})
            self.assertEqual(self.client.put(f'/api/activities/{ride.id}/race-type/', {'race_type': 'criterium'},
                                             content_type='application/json').status_code, 200)
            self.assertEqual(self.put(ride, {'is_race': False}).json(),
                             {'is_race': False, 'race_type': '', 'race_type_suggestion': None})
            ride.refresh_from_db()
            self.assertEqual((ride.is_race, ride.race_type), (False, ''))

    def test_a_change_saved_at_the_same_moment_is_kept(self):
        ride = self.ride(is_race=True)
        read = ActivityViewSet.get_object

        def read_then(change):
            # Another request saves its change just after this one read the ride.
            def get_object(view):
                found = read(view)
                Activity.objects.filter(pk=ride.pk).update(**change)
                return found
            return patch.object(ActivityViewSet, 'get_object', get_object)

        with read_then({'race_type': 'criterium'}):
            self.assertEqual(self.put(ride, {'is_race': True}).status_code, 200)
        ride.refresh_from_db()
        self.assertEqual((ride.is_race, ride.race_type), (True, 'criterium'))
        with read_then({'is_race': False, 'race_type': ''}):
            self.assertEqual(self.client.put(f'/api/activities/{ride.id}/race-type/', {'race_type': 'gravel'},
                                             content_type='application/json').status_code, 400)
        ride.refresh_from_db()
        self.assertEqual((ride.is_race, ride.race_type), (False, ''))

    def test_strava_decides_for_its_own_rides_only(self):
        imported = self.ride(source='strava', strava_id=7, is_race=True, race_type='gravel')
        self.assertEqual(self.put(imported, {'is_race': False}).status_code, 400)
        imported.refresh_from_db()
        self.assertEqual((imported.is_race, imported.race_type), (True, 'gravel'))
        # A sync leaves a FIT ride linked to Strava alone, so the rider marks that one.
        self.assertEqual(self.put(self.ride(strava_id=8), {'is_race': True}).status_code, 200)

    def test_only_true_or_false_on_the_riders_own_rides(self):
        ride = self.ride()
        for body in ({'is_race': 'yes'}, {'is_race': 1}, {'is_race': None}, {}, {'is_race': True, 'race_type': 'gravel'}, [True]):
            self.assertEqual(self.put(ride, body).status_code, 400, body)
        self.assertEqual(self.put(self.ride(sport_type='Run'), {'is_race': True}).status_code, 400)
        self.assertEqual(self.put(self.ride(athlete=self.other), {'is_race': True}).status_code, 404)
        self.assertFalse(Activity.objects.filter(is_race=True).exists())


class EventRaceTypeTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.rider = Athlete.objects.create(user=users.create_user('event-type-rider'), name='Rider')
        self.coach = Athlete.objects.create(user=users.create_user('event-type-coach'), name='Coach', role='coach')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.client.force_login(self.rider.user)

    def create(self, **fields):
        return self.client.post('/api/events/', {'title': 'Crit', 'event_type': 'race', 'event_date': '2027-05-01',
                                                 **fields}, content_type='application/json')

    def test_a_race_keeps_its_type_until_it_stops_being_a_race(self):
        response = self.create(race_type='criterium')
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['race_type'], 'criterium')
        url = f"/api/events/{response.json()['id']}/"
        self.assertEqual(self.client.patch(url, {'title': 'Renamed'}, content_type='application/json')
                         .json()['race_type'], 'criterium')
        self.assertEqual(self.client.patch(url, {'race_type': 'time_trial'}, content_type='application/json')
                         .json()['race_type'], 'time_trial')
        self.assertEqual(self.client.patch(url, {'event_type': 'club'}, content_type='application/json')
                         .json()['race_type'], '')
        self.assertEqual(Event.objects.get().race_type, '')

    def test_unknown_types_and_non_races(self):
        self.assertEqual(self.create(race_type='cyclocross').status_code, 400)
        self.assertEqual(self.create(event_type='run', race_type='track').json()['race_type'], '')
        self.assertEqual(self.create().json()['race_type'], '')   # older clients send none

    def test_a_coach_sets_it_on_an_event_they_assigned_but_the_rider_cannot(self):
        self.client.force_login(self.coach.user)
        created = self.client.post(f'/api/coach/athletes/{self.rider.pk}/events/', {
            'title': 'TT', 'event_type': 'race', 'event_date': '2027-05-01', 'race_type': 'time_trial'},
            content_type='application/json')
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()['race_type'], 'time_trial')
        url = f"/api/events/{created.json()['id']}/"
        self.client.force_login(self.rider.user)
        self.assertEqual(self.client.patch(url, {'race_type': 'track'}, content_type='application/json').status_code, 403)
        self.assertEqual(Event.objects.get().race_type, 'time_trial')
