from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from training.models import Activity, Athlete, CoachAthlete, Event, TrainingWeek, Workout
from training.services.coaching.block_review import BASELINE, capture_baseline
from training.services.coaching.persist import generate

FIRST = date(2026, 11, 23)
NEXT = FIRST + timedelta(days=7)
NOW = datetime(2026, 12, 9, 18, tzinfo=timezone.utc)
SAVED = datetime(2026, 11, 23, 15, tzinfo=timezone.utc)
PREFERENCES = {'hours': 5, 'starting_point': {'longest_minutes': 60, 'rides_per_week': 3, 'ride_minutes': 45}}


class BlockReviewTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('block-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', timezone='America/Los_Angeles',
                                              health_data_consent_at=SAVED)
        self.client = APIClient()
        self.client.force_authenticate(user)
        self.url = '/api/training-block-review/'
        self.clock = patch('django.utils.timezone.now', return_value=NOW)
        self.clock.start()
        self.addCleanup(self.clock.stop)

    def workout(self, title, day=FIRST, **fields):
        return Workout.objects.create(athlete=self.athlete, name=title, scheduled_date=day,
                                      workout_type='Threshold', **fields)

    def ride(self, hour, seconds, load, **fields):
        return Activity.objects.create(
            athlete=self.athlete, started_at=datetime(2026, 11, 30, hour, tzinfo=timezone.utc),
            duration_seconds=seconds, training_load=load, **fields,
        )

    def review(self, start=FIRST, end=NEXT, url=None):
        return self.client.get(url or self.url, {'start': start.isoformat(), 'end': end.isoformat()})

    def test_frozen_generated_plan_survives_rebuild_and_edits(self):
        manual = self.workout('Originally planned threshold', day=FIRST + timedelta(days=3),
                              duration_minutes=60, target_intensity=.9)
        with patch('django.utils.timezone.now', return_value=SAVED):
            _, week = generate(self.athlete, FIRST, PREFERENCES)
            original = week.analysis[BASELINE]
            self.assertTrue(any(item['id'] == manual.pk for item in original['sessions']))
            old_ids = {item['id'] for item in original['sessions'] if item['id'] != manual.pk}
            _, rebuilt = generate(self.athlete, FIRST, PREFERENCES)
        self.assertTrue(old_ids)
        updated = rebuilt.analysis[BASELINE]
        self.assertEqual(updated['sessions'], original['sessions'])
        self.assertEqual(updated['saved_at'], original['saved_at'])
        self.assertTrue(old_ids <= {int(key) for key in updated['session_links']})
        self.assertTrue(all(Workout.objects.filter(pk=pk).exists() for pk in updated['session_links'].values()))
        manual.duration_minutes = 20
        manual.save(update_fields=['duration_minutes'])
        manual_id = manual.pk
        manual.delete()
        result = self.review()
        self.assertEqual(result.status_code, 200, result.data)
        row = result.data['weeks'][0]
        self.assertEqual(row['planned']['seconds'], sum(item['seconds'] for item in original['sessions']))
        removed = next(item for item in row['sessions'] if item['id'] == manual_id)
        self.assertEqual((removed['status'], removed['seconds']), ('removed', 3600))

    def test_local_week_totals_deduplicate_and_distinguish_moved_missed_and_unplanned(self):
        moved = self.workout('Planned intervals', day=FIRST + timedelta(days=1),
                             duration_minutes=90, target_intensity=.9)
        missed = self.workout('Missed efforts', day=FIRST + timedelta(days=4),
                              duration_minutes=45, target_intensity=1)
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=FIRST, objective='build')
        week.analysis = {BASELINE: capture_baseline(week, [moved, missed])}
        week.save(update_fields=['analysis'])
        # Monday 07:00 UTC still belongs to Sunday of the first week in California.
        ride = self.ride(7, 3600, 45, name='Moved ride')
        self.ride(7, 3500, 60, name='Duplicate with greater load')
        self.ride(8, 1800, 0, name='Unplanned spin')
        self.ride(9, 7200, 200, name='Run', sport_type='Run')
        moved.scheduled_date = FIRST + timedelta(days=6)
        moved.completed_activity = ride
        moved.save(update_fields=['scheduled_date', 'completed_activity'])
        result = self.review()
        self.assertEqual(result.status_code, 200, result.data)
        first, next_week = result.data['weeks']
        self.assertEqual((first['planned']['seconds'], first['planned']['load']), (8100, 196.5))
        self.assertEqual(first['actual'], {'seconds': 3500, 'load': 60, 'rides': 1, 'rides_with_load': 1})
        self.assertEqual(first['extra_rides'], [])
        completed, not_ridden = first['sessions']
        self.assertEqual((completed['status'], completed['moved'], completed['ride']['id']), ('completed', True, ride.pk))
        self.assertTrue(completed['key'])
        self.assertEqual((not_ridden['status'], not_ridden['moved']), ('missed', False))
        self.assertIsNone(next_week['planned'])
        self.assertEqual(next_week['actual'], {'seconds': 1800, 'load': None, 'rides': 1, 'rides_with_load': 0})
        self.assertEqual(next_week['extra_rides'][0]['status'], 'unplanned')

    def test_old_weeks_keep_an_unknown_baseline_even_after_a_retrospective_generation(self):
        old = FIRST - timedelta(weeks=2)
        _, week = generate(self.athlete, old, PREFERENCES)
        self.assertNotIn(BASELINE, week.analysis)
        result = self.review(old, FIRST)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertIsNone(result.data['weeks'][0]['planned'])
        self.assertEqual(result.data['weeks'][0]['actual']['load'], 0)

    def test_a_completed_taper_uses_the_saved_race_end_and_lists_weeks_without_a_baseline(self):
        race = Event.objects.create(athlete=self.athlete, created_by=self.athlete, title='Two-week race', event_type='race', priority='A',
                                    event_date=date(2026, 11, 29), end_date=date(2026, 12, 2))
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=FIRST, objective='race_preparation',
                                           analysis={'season': {'block': 'taper'}, 'facts': {'race_in_days': 6}})
        week.analysis[BASELINE] = capture_baseline(week, [])
        week.save(update_fields=['analysis'])
        race.delete()
        result = self.client.get(self.url)
        self.assertEqual(result.status_code, 200, result.data)
        block = result.data['blocks'][0]
        self.assertEqual(block, {'label': 'Taper', 'goal_date': '2026-11-29', 'start': '2026-11-16', 'end': '2026-11-30'})
        self.assertEqual([row['start'] for row in result.data['weeks']], ['2026-11-16', '2026-11-23', '2026-11-30'])
        self.assertIsNone(result.data['weeks'][0]['planned'])
        self.assertEqual(result.data['weeks'][1]['planned']['seconds'], 0)

    def test_review_is_cycling_only_and_requires_owner_or_active_coach_consent(self):
        coach_user = get_user_model().objects.create_user('block-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        link = CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='pending')
        coach_url = f'/api/coach/athletes/{self.athlete.pk}/training-block-review/'
        self.assertEqual(self.review(url=coach_url).status_code, 403)
        self.client.force_authenticate(coach_user)
        self.assertEqual(self.review(url=coach_url).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.review(url=coach_url).status_code, 200)
        self.assertEqual(self.review(url=coach_url, end=NOW.date()).status_code, 400)
        self.assertEqual(self.client.get(coach_url, {'start': '0001-01-01'}).status_code, 400)
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.review(url=coach_url).status_code, 403)
        self.client.force_authenticate(self.athlete.user)
        self.assertEqual(self.review().status_code, 403)
