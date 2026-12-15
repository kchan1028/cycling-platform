"""Bikes and part wear: rides count for the chosen bike, else the bike linked to their Strava gear, else the default
bike; parts count rides from fitting to replacement and warn near their limits; duplicates count once."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, Bike

START = datetime(2026, 11, 1, 9, tzinfo=dt_timezone.utc)
TODAY = date(2026, 12, 15)


class BikeTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('bike-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client.force_login(self.user)
        for target in ('training.views.equipment.athlete_today', 'training.services.equipment.athlete_today'):
            patcher = patch(target, return_value=TODAY)
            patcher.start()
            self.addCleanup(patcher.stop)

    def ride(self, day, km=50, hours=2, gear='', **fields):
        fields.setdefault('sport_type', 'Ride')
        return Activity.objects.create(athlete=self.athlete, started_at=START + timedelta(days=day), distance_km=km,
                                       duration_seconds=hours * 3600, strava_gear_id=gear, **fields)

    def add_bike(self, **data):
        response = self.client.post('/api/bikes/', data, content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        return {bike['name']: bike for bike in response.json()['bikes']}

    def bikes(self):
        return {bike['name']: bike for bike in self.client.get('/api/bikes/').json()['bikes']}

    def test_rides_count_for_the_chosen_bike_then_the_linked_gear_then_the_default(self):
        self.add_bike(name='Road')                              # the first bike is the default
        self.add_bike(name='Gravel', strava_gear_id='b123')
        first = self.ride(0)                                    # no gear: default
        self.ride(1, gear='b123')                               # linked gear: Gravel
        self.ride(2, gear='b999')                               # gear no bike is linked to: default
        chosen = self.ride(3, gear='b123')
        gravel_id = self.bikes()['Gravel']['id']
        road_id = self.bikes()['Road']['id']
        self.assertEqual(self.client.put(f'/api/activities/{chosen.id}/bike/', {'bike': road_id},
                                         content_type='application/json').json(), {'bike': road_id})
        bikes = self.bikes()
        self.assertEqual((bikes['Road']['rides'], bikes['Road']['km'], bikes['Road']['hours']), (3, 150, 6))
        self.assertEqual(bikes['Gravel']['rides'], 1)
        self.assertTrue(bikes['Road']['is_default'])
        # A ride confirmed as a duplicate counts once.
        copy = self.ride(0)
        Activity.objects.filter(pk=copy.pk).update(duplicate_of=first)
        self.assertEqual(self.bikes()['Road']['rides'], 3)
        self.assertEqual(self.client.put(f'/api/activities/{copy.id}/bike/', {'bike': gravel_id},
                                         content_type='application/json').status_code, 400)
        run = self.ride(5, sport_type='Run')
        self.assertEqual(self.client.put(f'/api/activities/{run.id}/bike/', {'bike': road_id},
                                         content_type='application/json').status_code, 400)
        # Retiring the default bike takes the default away; a retired bike can't become the default.
        retired = self.client.patch(f'/api/bikes/{road_id}/', {'retired': True}, content_type='application/json').json()
        self.assertFalse(next(b for b in retired['bikes'] if b['id'] == road_id)['is_default'])
        self.assertEqual(self.client.patch(f'/api/bikes/{road_id}/', {'is_default': True},
                                           content_type='application/json').status_code, 400)
        self.client.patch(f'/api/bikes/{road_id}/', {'retired': False}, content_type='application/json')
        # Making Gravel the default moves the default.
        self.client.patch(f'/api/bikes/{gravel_id}/', {'is_default': True}, content_type='application/json')
        bikes = self.bikes()
        self.assertTrue(bikes['Gravel']['is_default'])
        self.assertFalse(bikes['Road']['is_default'])

    def test_parts_count_from_fitting_warn_near_the_limit_and_restart_on_replacement(self):
        bike = self.add_bike(name='Road')['Road']
        for day in range(10):
            self.ride(day, km=100, hours=3)                     # 1 to 10 November
        url = f"/api/bikes/{bike['id']}/parts/"
        response = self.client.post(url, {'kind': 'chain', 'installed_on': '2026-11-03', 'limit_km': 850},
                                    content_type='application/json')
        [chain] = response.json()['bikes'][0]['parts']
        self.assertEqual((chain['used_km'], chain['used_hours'], chain['status']), (800, 24, 'near'))
        replaced = self.client.post(f"{url}{chain['id']}/replace/", {'on': '2026-11-08'}, content_type='application/json')
        road = replaced.json()['bikes'][0]
        [new] = road['parts']
        [old] = road['replaced']
        # The replacement day's ride counts for the new chain only.
        self.assertEqual((old['used_km'], old['status'], old['removed_on']), (500, 'replaced', '2026-11-08'))
        self.assertEqual((new['used_km'], new['status'], new['limit_km']), (300, 'ok', 850))
        self.assertEqual(self.client.post(f"{url}{old['id']}/replace/", {}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(url, {'kind': 'chain', 'installed_on': '2027-01-01'},
                                          content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(url, {'kind': 'chain', 'installed_on': '2026-11-03', 'limit_km': 'NaN'},
                                          content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(f"{url}{new['id']}/replace/", {'on': False}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.post(f"{url}{new['id']}/replace/", [], content_type='application/json').status_code, 400)
        # An hour's limit isn't reached by 59 minutes, though that rounds to 1.0 hour.
        self.ride(30, km=1, hours=0)
        Activity.objects.filter(started_at=START + timedelta(days=30)).update(duration_seconds=59 * 60)
        hour = self.client.post(url, {'kind': 'other', 'installed_on': '2026-12-01', 'limit_hours': 1},
                                content_type='application/json').json()['bikes'][0]['parts']
        self.assertEqual(next(p for p in hour if p['kind'] == 'other')['status'], 'near')

    def test_input_and_ownership_are_checked(self):
        bike = self.add_bike(name='Road')['Road']
        self.assertEqual(self.client.post('/api/bikes/', {'name': 'x' * 81}, content_type='application/json').status_code, 400)
        self.add_bike(name='Gravel', strava_gear_id='b1')
        self.assertEqual(self.client.post('/api/bikes/', {'name': 'TT', 'strava_gear_id': 'b1'},
                                          content_type='application/json').status_code, 400)
        other = get_user_model().objects.create_user('someone-else')
        theirs = Athlete.objects.create(user=other, name='Other')
        their_bike = Bike.objects.create(athlete=theirs, name='Theirs')
        ride = self.ride(0)
        self.assertEqual(self.client.put(f'/api/activities/{ride.id}/bike/', {}, content_type='application/json').status_code, 400)
        self.assertEqual(self.client.put(f'/api/activities/{ride.id}/bike/', {'bike': their_bike.id},
                                         content_type='application/json').status_code, 404)
        self.assertEqual(self.client.patch(f'/api/bikes/{their_bike.id}/', {'name': 'Mine'},
                                           content_type='application/json').status_code, 404)
        self.client.force_login(other)
        self.assertEqual(self.client.get('/api/bikes/').json()['bikes'][0]['rides'], 0)
        self.assertEqual(self.client.delete(f"/api/bikes/{bike['id']}/").status_code, 404)

    def test_strava_gear_is_listed_for_linking_and_cleared_with_strava(self):
        self.ride(0, gear='b1', strava_id=1, source='strava')
        self.ride(1, gear='b1', strava_id=2, source='strava')
        self.ride(2, gear='b2', source='fit')
        self.add_bike(name='Gravel', strava_gear_id='b1')
        gear = self.client.get('/api/bikes/strava-gear/').json()['gear']
        self.assertEqual([(g['gear_id'], g['rides']) for g in gear], [('b1', 2), ('b2', 1)])
        self.assertIsNotNone(gear[0]['linked_bike'])
        from training.services.strava import purge_strava_data
        purge_strava_data(self.athlete)
        self.assertEqual(Bike.objects.get(name='Gravel').strava_gear_id, '')
        self.assertEqual(Activity.objects.get(source='fit').strava_gear_id, '')
