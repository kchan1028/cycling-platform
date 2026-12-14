from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.aerobic_decoupling import aerobic_decoupling
from training.services.monthly_recap import _fitness as monthly_fitness
from training.services.season_analysis import FIT_DURATIONS, fit_power_model, modeled_balance, rider_zone, season_load

NOW = datetime(2026, 5, 3, 19, tzinfo=timezone.utc)


def saved_efforts(cp, w_prime):
    return {'power': {str(t): {'value': cp + w_prime / t} for t in FIT_DURATIONS}}


class TrainingAnalysisTests(TestCase):
    def setUp(self):
        self.rider = Athlete.objects.create(
            name='Rider', timezone='America/Los_Angeles', health_data_consent_at=NOW,
            user=get_user_model().objects.create_user('rider'),
        )
        self.coach = Athlete.objects.create(
            name='Coach', role='coach', user=get_user_model().objects.create_user('coach'),
        )

    def ride(self, when, **fields):
        return Activity.objects.create(athlete=self.rider, started_at=when, duration_seconds=3600, **fields)

    def test_power_fit_uses_the_measured_efforts_and_refuses_unusable_data(self):
        correct = (1, NOW - timedelta(days=10), saved_efforts(240, 18000))
        future = (2, NOW + timedelta(days=1), saved_efforts(330, 33000))
        malformed = (3, NOW - timedelta(days=3), {'power': {'600': {'value': True}, '180': 700}})
        result = fit_power_model([correct, future, malformed], NOW - timedelta(days=90), NOW)
        self.assertEqual((result['cp_watts'], result['w_prime_joules']), (240, 18000))
        self.assertEqual({effort['ride_id'] for effort in result['efforts']}, {1})

        sparse = (4, NOW - timedelta(days=1), {'power': {'180': {'value': 300}}})
        self.assertEqual(fit_power_model([sparse], NOW - timedelta(days=90), NOW)['status'], 'insufficient_efforts')
        flat = (5, NOW - timedelta(days=1), saved_efforts(250, 0))
        self.assertEqual(fit_power_model([flat], NOW - timedelta(days=90), NOW)['status'], 'poor_fit')

    def test_load_uses_rider_days_and_race_morning_excludes_race_and_drafts(self):
        self.rider.a_race_date = date(2026, 5, 6)
        self.rider.training_zones = {'hr_zones': [[0, 109], [110, 129], [130, 149], [150, 169], [170, None]]}
        self.ride(NOW - timedelta(hours=15), avg_power=200, training_load=84, source='strava')  # May 2 local.
        self.ride(NOW - timedelta(hours=1), avg_hr=170, training_load=50)
        self.ride(NOW - timedelta(minutes=30), sport_type='Run', training_load=1000)
        fields = {'athlete': self.rider, 'name': 'Threshold', 'workout_type': 'Threshold',
                  'duration_minutes': 60, 'target_intensity': 1}
        Workout.objects.create(scheduled_date=date(2026, 5, 4), **fields)
        Workout.objects.create(scheduled_date=date(2026, 5, 5), is_draft=True, **fields)
        Workout.objects.create(scheduled_date=self.rider.a_race_date, **fields)
        result = season_load(self.rider, NOW.date(), NOW, rider_zone(self.rider))
        self.assertEqual((result['power_rides'], result['estimated_rides']), (1, 1))
        self.assertEqual([waypoint['date'] for waypoint in result['days']], ['2026-05-02', '2026-05-03',
                         '2026-05-04', '2026-05-05', '2026-05-06'])
        self.assertEqual([p['fatigue'] for p in result['days']], [12.0, 24.6, 35.3, 30.3, 30.3])
        self.assertEqual(result['projected_form'], result['days'][-2]['form'])
        self.assertTrue(result['days'][-1]['projected'])
        self.assertEqual([point['load_sources'] for point in result['days']],
                         [{'unknown_power': 84}, {'heart_rate': 100}, {'planned': 100}, {}, {}])

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_ride_type_filters_power_fit_and_daily_load_sources(self, _now):
        trainer = self.ride(NOW - timedelta(hours=3), sport_type='VirtualRide',
                            avg_power=250, source='fit', training_load=80, best_efforts=saved_efforts(260, 18000))
        road = self.ride(NOW - timedelta(hours=2), rpe=7, best_efforts=saved_efforts(220, 16000))
        self.ride(NOW - timedelta(hours=1), sport_type='WeightTraining')
        self.client.force_login(self.rider.user)
        for ride_type, cp, ride, sources in (
            ('indoor', 260, trainer, {'measured_power': 80}),
            ('outdoor', 220, road, {'rpe': 49}),
        ):
            with self.subTest(ride_type=ride_type):
                data = self.client.get('/api/performance/analysis/', {'ride_type': ride_type}).json()
                self.assertEqual(data['power_model']['cp_watts'], cp)
                self.assertEqual({effort['ride_id'] for effort in data['power_model']['efforts']}, {ride.pk})
                self.assertEqual(data['load']['days'][-1]['load_sources'], sources)
                self.assertEqual(data['load']['strength_sessions'], 0)

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_load_sources_prefer_power_then_heart_rate_then_rpe(self, _now):
        self.rider.training_zones = {'hr_zones': [[0, 99], [100, 119], [120, 139], [140, 159], [160, None]]}
        self.rider.save(update_fields=['training_zones'])
        self.ride(NOW - timedelta(days=2), normalized_power=225, avg_hr=144, rpe=7,
                  training_load=84, avg_power_source=Activity.PowerSource.MEASURED)
        self.ride(NOW - timedelta(days=1), avg_hr=144, rpe=7, training_load=62)
        self.ride(NOW - timedelta(hours=1), rpe=7, training_load=62)
        self.client.force_login(self.rider.user)

        response = self.client.get('/api/performance/analysis/')
        self.assertEqual(response.status_code, 200)
        load = response.json()['load']
        self.assertEqual((load['power_rides'], load['estimated_rides']), (1, 2))
        self.assertEqual(
            [(day['recorded'], day['load_sources']) for day in load['days']],
            [(84, {'measured_power': 84}), (81, {'heart_rate': 81}), (49, {'rpe': 49})],
        )

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_saved_load_and_zero_load_fallbacks(self, _now):
        self.ride(NOW - timedelta(hours=1))
        self.client.force_login(self.rider.user)
        response = self.client.get('/api/performance/analysis/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['load']['days'], [])

        self.ride(NOW - timedelta(days=2), avg_hr=144, rpe=7, training_load=62)
        self.ride(NOW - timedelta(days=1), training_load=56)
        response = self.client.get('/api/performance/analysis/')
        self.assertEqual(response.status_code, 200)
        load = response.json()['load']
        self.assertEqual((load['power_rides'], load['estimated_rides']), (0, 2))
        self.assertEqual(
            [(day['recorded'], day['load_sources']) for day in load['days']],
            [(62, {'duration': 62}), (56, {'duration': 56}), (0, {})],
        )

    def test_strength_sessions_count_as_load_recorded_and_planned(self):
        self.rider.a_race_date = date(2026, 5, 5)
        self.ride(NOW - timedelta(hours=15), avg_power=200, training_load=84)                # May 2 local
        self.ride(NOW - timedelta(hours=2), sport_type='WeightTraining', training_load=500)  # May 3: time at RPE 6.5, not the saved load
        Workout.objects.create(athlete=self.rider, name='Gym', workout_type='Strength', scheduled_date=date(2026, 5, 4),
                               duration_minutes=60, target_intensity=0)
        result = season_load(self.rider, NOW.date(), NOW, rider_zone(self.rider))
        self.assertEqual(result['strength_sessions'], 1)
        self.assertEqual([p['fatigue'] for p in result['days']], [12.0, 16.3, 20.0, 20.0])
        recap = monthly_fitness(self.rider, date(2026, 5, 1), date(2026, 5, 3), rider_zone(self.rider))
        self.assertEqual(recap['end'], round(84 / 42 * (41 / 42) + 42.25 / 42, 1))

    @patch('training.views.season_analysis.timezone.now', return_value=NOW)
    def test_coach_sees_same_season_only_with_active_link_and_consent(self, _now):
        self.ride(NOW - timedelta(days=2), training_load=100, avg_power=200, best_efforts=saved_efforts(240, 18000))
        self.client.force_login(self.rider.user)
        own = self.client.get('/api/performance/analysis/').json()
        self.assertEqual(own['power_model']['cp_watts'], 240)
        self.assertTrue(all(point['status'] == 'insufficient_efforts' for point in own['power_history'][:-1]))
        path = f'/api/coach/athletes/{self.rider.pk}/analysis/'
        self.assertEqual(self.client.get(path).status_code, 403)

        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json(), own)

        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)

    def test_balance_uses_only_power_fitted_before_the_ride_and_leaves_gaps(self):
        ride = self.ride(NOW, is_race=True, best_efforts=saved_efforts(375, 24000))
        samples = [(0, (340,)), (1, (340,)), (20, (180,)), (21, (180,))]
        self.assertEqual(modeled_balance(ride, samples, [], 5, 5), (None, 'no_cp_fit'))
        self.ride(NOW - timedelta(days=1), best_efforts=saved_efforts(240, 18000))
        result, reason = modeled_balance(ride, samples, [], 5, 5)
        self.assertIsNone(reason)
        self.assertEqual(result['cp_watts'], 240)
        self.assertEqual(result['minimum_kj'], 17.9)
        self.assertEqual(result['buckets'][1:4], [None, None, None])

    def test_balance_distinguishes_unusable_power_from_power_at_or_below_cp(self):
        ride = self.ride(NOW, is_race=True)
        self.ride(NOW - timedelta(days=1), best_efforts=saved_efforts(240, 18000))
        samples = [(0, (300,)), (20, (240,))]
        self.assertEqual(modeled_balance(ride, samples, [], 5, 5), (None, 'no_power'))
        samples = [(0, (240,)), (1, (200,)), (2, (200,))]
        self.assertEqual(modeled_balance(ride, samples, [], 5, 5), (None, 'never_above_cp'))

    def test_decoupling_uses_steady_recorded_power_and_heart_rate(self):
        samples = [(t, (200, 140 if t < 2400 else 150)) for t in range(0, 4201)]
        result = aerobic_decoupling(samples, [], 4200)
        self.assertEqual(result, {'percent': 6.7, 'start_seconds': 600, 'duration_seconds': 3600,
                                  'first_hr': 140, 'second_hr': 150})
        self.assertIsNone(aerobic_decoupling(samples, [(2300, 2400)], 4200))
        uneven = [(t, (power * 2 if t < 2400 else power, hr)) for t, (power, hr) in samples]
        self.assertIsNone(aerobic_decoupling(uneven, [], 4200))
