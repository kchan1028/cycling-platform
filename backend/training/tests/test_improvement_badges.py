from datetime import datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.gamification import improvement_badges, training_progress
from training.services.training import compute_pmc_for_athlete

NOW = datetime(2027, 6, 1, 12, 0, tzinfo=dt_timezone.utc)
TODAY = NOW.date()


class ImprovementBadgeTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('improver')
        self.athlete = Athlete.objects.create(user=user, name='Improver', health_data_consent_at=timezone.now())

    def ride(self, days_ago, load=0, **watts):
        efforts = {'power': {seconds: {'value': value} for seconds, value in
                             (('300', watts.get('five')), ('1200', watts.get('twenty'))) if value}}
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, sport_type='Ride', best_efforts=efforts,
                                       training_load=load)

    def tracks(self):
        return {track['id']: track for track in improvement_badges(self.athlete, TODAY, NOW)}

    def test_first_efforts_set_a_benchmark_and_later_ones_must_beat_it(self):
        self.ride(300, five=300)
        self.ride(200, five=310)              # all-time best; nothing in the 90 days before it
        self.ride(190, five=305, twenty=250)  # below the 5-min best; a first 20-min effort only sets a benchmark
        self.ride(10, five=290)               # nothing in the 90 days before it
        self.ride(5, five=295)                # beats the 90 days before, not all time
        self.ride(1, five=320, twenty=260)    # beats both, counted once per track
        tracks = self.tracks()
        self.assertEqual(tracks['all_time_bests']['count'], 2)
        self.assertEqual(tracks['recent_bests']['count'], 2)
        self.assertEqual([badge['name'] for badge in tracks['all_time_bests']['badges']], ['First best'])
        self.assertEqual(tracks['all_time_bests']['next_goal'], 3)
        self.assertEqual(tracks['all_time_bests']['progress_percent'], 50)

    def test_one_ride_imported_twice_counts_once(self):
        self.ride(20, five=300)
        self.ride(2, five=310)
        self.ride(2, five=320)   # the same start: the same ride from another source
        self.ride(1, five=315)   # below the duplicate's 320, whichever copy came first
        tracks = self.tracks()
        self.assertEqual(tracks['all_time_bests']['count'], 1)
        self.assertEqual(tracks['recent_bests']['count'], 1)

    def test_legacy_provider_power_bests_count(self):
        self.ride(20, five=300)
        Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=2), duration_seconds=3600,
                                sport_type='Ride', power_bests={'5min': 330})
        self.assertEqual(self.tracks()['all_time_bests']['count'], 1)

    def test_rides_after_now_and_other_sports_dont_count(self):
        self.ride(20, five=300)
        Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=1), duration_seconds=3600,
                                sport_type='Run', best_efforts={'power': {'300': {'value': 400}}})
        Activity.objects.create(athlete=self.athlete, started_at=NOW + timedelta(days=1), duration_seconds=3600,
                                sport_type='Ride', best_efforts={'power': {'300': {'value': 400}}})
        self.assertEqual(self.tracks()['all_time_bests']['count'], 0)

    def test_peak_fitness_is_the_highest_reached_and_never_drops(self):
        for day in range(200, 100, -1):
            self.ride(day, load=100)    # 100 days at 100 TSS, then 100 days off
        peak = self.tracks()['peak_fitness']
        self.assertEqual(peak['count'], 91)   # 100 * (1 - (41/42) ** 100), not today's lower fitness
        self.assertEqual([badge['name'] for badge in peak['badges']], ['Base', 'Fit', 'Strong', 'Racing fit'])
        self.assertEqual(peak['next_goal'], 100)

    def test_today_and_peak_fitness_keep_the_highest_load_for_duplicate_imports(self):
        self.ride(0, load=420)
        self.ride(0, load=840)
        Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(hours=2),
                                duration_seconds=3600, sport_type='Ride', training_load=42)

        pmc = compute_pmc_for_athlete(self.athlete, TODAY)
        self.assertEqual(pmc, {'chronic_load': 21.0, 'acute_load': 126.0, 'form': -105.0, 'readiness': 0, 'has_rides': True})
        self.assertEqual(self.tracks()['peak_fitness']['count'], 21)

    def test_peak_fitness_ignores_rides_after_now(self):
        Activity.objects.create(athlete=self.athlete, started_at=NOW + timedelta(hours=3), duration_seconds=3600,
                                sport_type='Ride', training_load=1000)
        self.assertEqual(self.tracks()['peak_fitness']['count'], 0)

    def test_needs_health_data_consent(self):
        self.athlete.health_data_consent_at = None
        self.ride(5, five=300)
        self.assertIsNone(improvement_badges(self.athlete, TODAY, NOW))
        self.assertIsNone(training_progress(self.athlete, TODAY, NOW)['improvement'])

    def test_badges_earned_includes_improvement(self):
        self.ride(20, five=300)
        self.ride(2, five=320)
        progression = training_progress(self.athlete, TODAY, NOW)
        self.assertEqual(progression['badges_earned'], 2)   # an all-time and a 90-day "First best"

    def test_performance_endpoint_returns_them(self):
        self.ride(20, five=300)
        self.ride(2, five=320)
        self.client.force_login(self.athlete.user)
        response = self.client.get('/api/performance/')
        self.assertEqual(response.status_code, 200, response.content)
        ids = [track['id'] for track in response.json()['progression']['improvement']]
        self.assertEqual(ids, ['all_time_bests', 'recent_bests', 'peak_fitness'])
