import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Workout


class RepeatSessionTests(TestCase):
    def setUp(self):
        self.now = timezone.now()
        self.rider = self.athlete('repeat-rider')
        self.client.force_login(self.rider.user)

    def athlete(self, username, **fields):
        user = get_user_model().objects.create_user(username)
        return Athlete.objects.create(user=user, name=username, health_data_consent_at=self.now, **fields)

    def ride(self, days_ago=0, **fields):
        return Activity.objects.create(
            athlete=fields.pop('athlete', self.rider),
            started_at=self.now - timedelta(days=days_ago),
            duration_seconds=3600,
            **fields,
        )

    def link(self, ride, *, name='Tempo intervals', watts=None, **fields):
        structure = None if watts is None else {
            'version': 1, 'steps': [{'kind': 'repeat', 'count': 2, 'steps': [{
                'kind': 'work', 'label': name, 'instruction': name,
                'duration': {'type': 'time', 'seconds': 1200},
                'target': {'type': 'power_watts', 'low': watts, 'high': watts},
            }]}],
        }
        return Workout.objects.create(
            athlete=fields.pop('athlete', self.rider),
            completed_activity=ride, scheduled_date=ride.started_at.date(), name=name,
            workout_type='Tempo', structure=structure, **fields,
        )

    def details(self, ride):
        response = self.client.get(f'/api/activities/{ride.pk}/')
        self.assertEqual(response.status_code, 200)
        return response.json()

    def save_route(self, ride, label):
        return self.client.put(f'/api/activities/{ride.pk}/comparison-route/',
                               json.dumps({'route_label': label}), content_type='application/json')

    def test_workout_repeats_require_the_same_prescription_and_use_the_first_published_match(self):
        current = self.ride()
        earlier = self.ride(3, avg_power=181, avg_power_source='estimated', avg_hr=137, rpe=6)
        self.link(current, watts=200)
        self.link(earlier, name='Renamed step', watts=200)
        self.link(earlier, watts=200)
        self.link(self.ride(1), watts=190)
        self.link(self.ride(2), watts=200, is_draft=True)
        self.link(self.ride(-1), watts=200)
        self.link(self.ride(5, sport_type='Run'), watts=200)
        self.link(self.ride(5, athlete=self.athlete('other-rider')), watts=200)
        ambiguous = self.ride(4)
        self.link(ambiguous, watts=180)
        self.link(ambiguous, watts=200)
        result = self.details(current)['repeat_sessions']['workout']
        self.assertEqual(result['name'], 'Tempo intervals')
        self.assertEqual(result['count'], 2)
        self.assertEqual([row['id'] for row in result['recent']], [earlier.pk])
        row = result['recent'][0]
        self.assertEqual((row['avg_power'], row['avg_power_source'], row['avg_hr'], row['rpe']),
                         (181, 'estimated', 137, 6))

    def test_unstructured_workout_requires_name_type_duration_and_intensity(self):
        current = self.ride()
        earlier = self.ride(1)
        self.link(current)
        self.link(earlier, name='  tempo  intervals ')
        self.link(self.ride(2), duration_minutes=45)
        self.link(self.ride(3), target_intensity=.8)
        self.link(self.ride(4), name='Tempo')
        result = self.details(current)['repeat_sessions']['workout']
        self.assertEqual(result['count'], 2)
        self.assertEqual([row['id'] for row in result['recent']], [earlier.pk])

    def test_route_assignment_filters_and_counts_earlier_rides(self):
        current = self.ride()
        earlier = [self.ride(day, route_label='Écho Loop') for day in range(1, 8)]
        self.ride(-1, route_label='Écho Loop')
        self.ride(1, sport_type='Run', route_label='Écho Loop')
        self.ride(1, athlete=self.athlete('private-rider'), route_label='Private Route')
        self.ride(1, route_label='Other Loop')

        response = self.save_route(current, '  écho   loop  ')
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result['route']['name'], 'écho loop')
        self.assertEqual(result['route']['count'], 8)
        self.assertEqual([row['id'] for row in result['route']['recent']], [ride.pk for ride in earlier[:5]])
        self.assertIsNone(result['route']['recent'][0]['avg_power'])
        self.assertIsNone(result['route']['recent'][0]['avg_hr'])
        self.assertIsNone(result['route']['recent'][0]['rpe'])
        self.assertCountEqual([label.casefold() for label in result['route_options']],
                              ['other loop', 'écho loop'])
        self.assertEqual(self.details(current)['repeat_sessions'], result)
        self.assertIsNone(self.save_route(current, '').json()['route'])
        self.assertEqual(self.details(earlier[0])['repeat_sessions']['route']['count'], 7)

    def test_route_is_private_and_requires_consent_and_cycling(self):
        ride = self.ride(route_label='Écho Loop')
        runner = self.ride(sport_type='Run')
        self.assertEqual(self.save_route(runner, 'Running Route').status_code, 400)
        self.assertNotIn('repeat_sessions', self.details(runner))
        self.assertEqual(self.save_route(ride, 'x' * 81).status_code, 400)

        coach = self.athlete('repeat-coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach.user)
        self.assertEqual(self.save_route(ride, 'Another Route').status_code, 404)
        response = self.client.get(f'/api/coach/athletes/{self.rider.pk}/rides/{ride.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('route_label', response.json())
        self.assertNotIn('repeat_sessions', response.json())

        self.client.force_login(self.rider.user)
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.assertEqual(self.save_route(ride, '').status_code, 403)
        self.assertNotIn('repeat_sessions', self.details(ride))
