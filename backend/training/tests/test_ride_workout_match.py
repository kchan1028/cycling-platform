from datetime import date, datetime, timezone

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, TrainingWeek, Workout
from training.services.coaching.persist import match_completed


class RideWorkoutMatchTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider')
        self.day = date(2026, 12, 9)
        self.week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 12, 7))
        self.ride = Activity.objects.create(
            athlete=self.athlete, started_at=datetime(2026, 12, 9, 18, tzinfo=timezone.utc),
            duration_seconds=3300,
        )
        self.first = self.workout()
        self.second = self.workout(training_week=None)

    def workout(self, **kwargs):
        fields = dict(athlete=self.athlete, scheduled_date=self.day, name='Endurance',
                      workout_type='Endurance', training_week=self.week)
        return Workout.objects.create(**(fields | kwargs))

    def match(self, workout_id, ride=None):
        return self.client.put(f'/api/activities/{(ride or self.ride).pk}/workout-match/',
                               {'workout_id': workout_id}, content_type='application/json')

    def test_corrects_auto_match_and_keeps_deliberate_unlink(self):
        match_completed(self.week)
        self.first.refresh_from_db()
        self.assertEqual(self.first.completed_activity_id, self.ride.pk)

        response = self.match(self.second.pk)
        self.assertEqual(response.status_code, 200)
        self.assertEqual({row['id']: row['completed_activity'] for row in response.json()},
                         {self.first.pk: None, self.second.pk: self.ride.pk})
        self.first.refresh_from_db()
        self.assertEqual(self.first.status, 'planned')

        self.assertEqual(self.match(None).status_code, 200)
        match_completed(self.week)
        self.first.refresh_from_db()
        self.second.refresh_from_db()
        self.assertIsNone(self.first.completed_activity_id)
        self.assertIsNone(self.second.completed_activity_id)
        self.assertEqual(self.second.status, 'planned')

        self.assertEqual(self.match(self.first.pk).status_code, 200)
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        self.first.refresh_from_db()
        self.assertEqual(self.first.completed_activity_id, self.ride.pk)
        self.assertEqual(self.first.status, 'completed')

    def test_invalid_workouts_leave_existing_match_in_place(self):
        self.assertEqual(self.match(self.first.pk).status_code, 200)
        other_user = get_user_model().objects.create_user('other')
        other = Athlete.objects.create(user=other_user, name='Other')
        other_ride = Activity.objects.create(
            athlete=other, started_at=self.ride.started_at, duration_seconds=3600,
        )
        private = self.workout(athlete=other, training_week=None)
        draft = self.workout(is_draft=True)
        rest = self.workout(workout_type='Rest')
        self.assertEqual(self.match(self.first.pk, other_ride).status_code, 404)
        for workout in (private, draft, rest):
            with self.subTest(workout=workout.pk):
                self.assertEqual(self.match(workout.pk).status_code, 404)

        another_ride = Activity.objects.create(
            athlete=self.athlete, started_at=self.ride.started_at, duration_seconds=3600,
        )
        self.assertEqual(self.match(self.first.pk, another_ride).status_code, 400)
        self.first.refresh_from_db()
        self.assertEqual(self.first.completed_activity_id, self.ride.pk)

    def test_removing_match_preserves_independent_completion(self):
        self.second.status = 'completed'
        self.second.completion_confirmed = True
        self.second.save(update_fields=['status', 'completion_confirmed'])
        self.assertEqual(self.match(self.second.pk).status_code, 200)
        self.assertEqual(self.match(None).status_code, 200)
        self.second.refresh_from_db()
        self.assertIsNone(self.second.completed_activity_id)
        self.assertEqual(self.second.status, 'completed')
        self.assertTrue(self.second.completion_confirmed)
