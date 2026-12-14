"""A planned workout shows the rider's earlier sessions of it: their RPE and their form going in."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout


class SessionHistoryTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('history')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(self.user)
        self.today = date(2026, 12, 14)
        self.planned = self.workout(self.today, 'Over-unders 3x10')

    def workout(self, day, name, workout_type='Threshold', rpe=None, ridden=False, **extra):
        ride = None
        if ridden:
            ride = Activity.objects.create(athlete=self.athlete, name=f'{name} ride', sport_type='Ride', duration_seconds=3600,
                                           started_at=datetime.combine(day, datetime.min.time(), dt_timezone.utc).replace(hour=9),
                                           training_load=90, rpe=rpe)
        return Workout.objects.create(athlete=self.athlete, scheduled_date=day, name=name, workout_type=workout_type,
                                      completed_activity=ride, **extra)

    def history(self, workout=None):
        return self.client.get(f'/api/workouts/{(workout or self.planned).id}/history/')

    def test_lists_earlier_ridden_sessions_of_the_same_workout_with_rpe_and_form(self):
        self.workout(self.today - timedelta(days=21), 'over-unders 3x10', rpe=8, ridden=True)
        self.workout(self.today - timedelta(days=7), 'Over-unders 3x10', rpe=7, ridden=True)
        self.workout(self.today - timedelta(days=6), 'Over-unders 3x10', ridden=True)           # not rated
        self.workout(self.today - timedelta(days=3), 'Over-unders 3x10')                         # not ridden
        self.workout(self.today - timedelta(days=2), 'Over-unders 3x10', 'Sweet Spot', 6, True)  # another type
        self.workout(self.today - timedelta(days=1), 'Over-unders 3x10', rpe=9, ridden=True, is_draft=True)
        self.workout(self.today + timedelta(days=7), 'Over-unders 3x10', rpe=5, ridden=True)     # later
        data = self.history().json()
        self.assertTrue(data['with_form'])
        self.assertEqual([(s['date'], s['rpe']) for s in data['sessions']],
                         [('2026-12-08', None), ('2026-12-07', 7), ('2026-11-23', 8)])
        # Going into Dec 8 the Dec 7 ride's fatigue weighs more than its fitness: form is negative.
        self.assertLess(data['sessions'][0]['form'], 0)
        self.assertEqual(data['sessions'][-1]['form'], 0.0)   # nothing ridden before the first

    def test_no_history_yet_and_no_form_without_consent(self):
        self.assertEqual(self.history().json(), {'with_form': True, 'sessions': []})
        self.workout(self.today - timedelta(days=7), 'Over-unders 3x10', rpe=7, ridden=True)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        data = self.history().json()
        self.assertEqual((data['with_form'], data['sessions'][0]['rpe'], data['sessions'][0]['form']), (False, 7, None))

    def test_only_the_rider_sees_it(self):
        other = get_user_model().objects.create_user('other')
        Athlete.objects.create(user=other, name='Other')
        self.client.force_login(other)
        self.assertEqual(self.history().status_code, 404)

    def test_a_session_ridden_late_uses_the_ride_day(self):
        monday = self.today - timedelta(days=7)
        session = self.workout(monday, 'Over-unders 3x10', rpe=7, ridden=True)
        Activity.objects.filter(pk=session.completed_activity_id).update(
            started_at=datetime(2026, 12, 9, 9, tzinfo=dt_timezone.utc))          # ridden on Wednesday
        self.workout(monday + timedelta(days=1), 'Endurance', 'Endurance', ridden=True)   # Tuesday's ride
        entry = self.history().json()['sessions'][0]
        self.assertEqual(entry['date'], '2026-12-09')
        self.assertLess(entry['form'], 0)     # Tuesday's ride counts in the form going in

    def test_days_are_the_riders_own(self):
        self.athlete.timezone = 'America/Los_Angeles'
        self.athlete.save(update_fields=['timezone'])
        session = self.workout(self.today - timedelta(days=7), 'Over-unders 3x10', rpe=7, ridden=True)
        # Monday 7 Dec at 18:00 in Los Angeles is Tuesday in UTC; a morning ride that Monday came first.
        Activity.objects.filter(pk=session.completed_activity_id).update(started_at=datetime(2026, 12, 8, 2, tzinfo=dt_timezone.utc))
        Activity.objects.create(athlete=self.athlete, name='Morning spin', sport_type='Ride', duration_seconds=3600,
                                started_at=datetime(2026, 12, 7, 16, tzinfo=dt_timezone.utc), training_load=90)
        entry = self.history().json()['sessions'][0]
        self.assertEqual((entry['date'], entry['form']), ('2026-12-07', 0.0))   # the morning ride isn't "before Monday"

    def test_only_sessions_ridden_before_this_workouts_day(self):
        later = self.workout(self.today + timedelta(days=2), 'Over-unders 3x10', rpe=6, ridden=True)
        Activity.objects.filter(pk=later.completed_activity_id).update(   # planned later, ridden early
            started_at=datetime(2026, 12, 10, 9, tzinfo=dt_timezone.utc))
        self.assertEqual([s['date'] for s in self.history().json()['sessions']], ['2026-12-10'])
        planned_late = self.workout(self.today + timedelta(days=1), 'Over-unders 3x10', rpe=6, ridden=True)
        Activity.objects.filter(pk=planned_late.completed_activity_id).update(   # planned earlier, ridden after
            started_at=datetime(2026, 12, 16, 9, tzinfo=dt_timezone.utc))
        self.assertEqual([s['date'] for s in self.history().json()['sessions']], ['2026-12-10'])
        self.assertEqual(self.history(later).json()['sessions'], [])     # never itself, nor later rides
