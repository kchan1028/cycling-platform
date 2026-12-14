from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from training.models import Athlete, SavedWorkout, Workout


class SavedWorkoutTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.structure = {'version': 1, 'steps': [
            {'kind': 'work', 'label': 'Steady', 'duration': {'type': 'time', 'seconds': 1200},
             'target': {'type': 'power_ftp', 'low': 65, 'high': 75}},
        ]}
        self.draft = {'name': 'Endurance', 'workout_type': 'Endurance', 'structure': self.structure,
                      'notes': 'Ride seated.'}

    def test_builder_save_validates_steps_and_never_schedules_a_workout(self):
        invalid = self.client.post('/api/workout-library/', {
            **self.draft, 'structure': {'version': 1, 'steps': []},
        }, format='json')
        self.assertEqual(invalid.status_code, 400)
        self.assertFalse(SavedWorkout.objects.exists())

        created = self.client.post('/api/workout-library/', self.draft, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['duration_minutes'], 20)
        self.assertEqual(created.data['target_intensity'], .7)
        self.assertFalse(Workout.objects.exists())
        self.assertEqual(self.client.get('/api/workout-library/').data, [created.data])
        self.assertEqual(self.client.get('/api/account/export/').json()['saved_workouts'][0]['name'], 'Endurance')

    def test_calendar_save_converts_legacy_steps_and_survives_edits_and_deletion(self):
        original = Workout.objects.create(
            athlete=self.athlete, name='Hill repeats', workout_type='VO2', scheduled_date='2026-12-14',
            notes='10 min warmup 50-65%\n4x: 5 min 105-110% / 3 min easy 55%\n10 min cooldown <60%',
            status='completed', completion_confirmed=True, garmin_workout_id='device-id',
        )
        created = self.client.post(f'/api/workouts/{original.pk}/save-to-library/')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data['structure']['steps'][1]['count'], 4)
        self.assertEqual(created.data['duration_minutes'], 52)
        self.assertEqual(created.data['notes'], original.notes)
        copy = self.client.post('/api/workouts/', {
            **created.data, 'name': 'Hill repeats next week', 'scheduled_date': '2026-12-21',
        }, format='json')
        self.assertEqual(copy.status_code, 201, copy.data)
        self.assertEqual(copy.data['status'], 'planned')
        self.assertEqual(copy.data['structure'], created.data['structure'])
        self.assertEqual(copy.data['garmin_workout_id'], '')
        original.delete()
        self.client.patch(f"/api/workouts/{copy.data['id']}/", {'notes': 'New notes'}, format='json')
        self.assertEqual(self.client.get('/api/workout-library/').data, [created.data])

    def test_library_and_calendar_sources_are_private(self):
        other_user = get_user_model().objects.create_user('other')
        other_athlete = Athlete.objects.create(user=other_user, name='Other rider')
        other_workout = Workout.objects.create(
            athlete=other_athlete, name='Private workout', workout_type='Tempo', scheduled_date='2026-12-14',
        )
        draft = Workout.objects.create(
            athlete=self.athlete, name='Unpublished workout', workout_type='Tempo',
            scheduled_date='2026-12-14', is_draft=True,
        )
        SavedWorkout.objects.create(athlete=other_athlete, name='Private library entry', workout_type='Tempo')
        self.assertEqual(self.client.get('/api/workout-library/').data, [])
        for workout in (other_workout, draft):
            self.assertEqual(self.client.post(f'/api/workouts/{workout.pk}/save-to-library/').status_code, 404)

        created = self.client.post('/api/workout-library/', {**self.draft, 'athlete': other_athlete.pk}, format='json')
        self.assertEqual(created.status_code, 201)
        self.assertEqual(SavedWorkout.objects.get(pk=created.data['id']).athlete, self.athlete)
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get('/api/workout-library/').status_code, 403)
