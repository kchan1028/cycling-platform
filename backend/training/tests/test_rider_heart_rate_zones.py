"""A rider's own heart-rate zones, from the threshold heart rate they enter in Profile."""
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from training.models import Activity, Athlete
from training.services.coaching.persist import athlete_state, generate, import_strava, zones_for
from training.services.coaching.sessions import hr_range
from training.services.ride_zones import heart_rate_zones
from training.services.rider_heart_rate_zones import zones_from_threshold
from training.services.season_analysis import heart_rate_threshold
from training.services.strava import purge_strava_data
from training.tests.consent import withdrawal

STRAVA = [[0, 120], [121, 150], [151, 165], [166, 180], [181, None]]
OWN = [[0, 133], [134, 148], [149, 164], [165, 174], [175, None]]     # threshold 165


class RiderHeartRateZonesTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('hr-rider', password='pw')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def save(self, **fields):
        return self.client.patch(f'/api/athletes/{self.athlete.pk}/', fields, format='json')

    def ride(self, bounds, days_ago=1, source='fit'):
        return Activity.objects.create(
            athlete=self.athlete, sport_type='Ride', source=source, duration_seconds=3600,
            started_at=timezone.now() - timedelta(days=days_ago),
            best_efforts={'heart_rate_zones': {'bounds': bounds, 'seconds': [1, 2, 3, 4, 5]}})

    def bounds(self, zones):
        return [[low, None if high is None else high + 1] for low, high in zones]

    def test_a_threshold_becomes_five_touching_zones(self):
        self.assertEqual(zones_from_threshold(165), OWN)
        for threshold in range(100, 211):
            zones = zones_from_threshold(threshold)
            self.assertEqual(zones[3][0], threshold)
            for (low, high), (following, _) in zip(zones, zones[1:]):
                self.assertLess(low, high)
                self.assertEqual(high + 1, following)
            for key in ('easy', 'warmup', 'endurance', 'long', 'tempo', 'sweet_spot', 'threshold'):
                low, high = hr_range(key, zones)
                self.assertLess(low, high, (threshold, key))   # every plan target is a usable range

    def test_saving_a_threshold_sets_the_zones_everything_reads(self):
        reply = self.save(threshold_hr=165)
        self.assertEqual(reply.status_code, 200)
        self.assertNotIn('threshold_hr', reply.data)
        self.assertEqual(reply.data['heart_rate_zones'], {
            'source': 'rider', 'threshold_hr': 165, 'confirmed': False,
            'zones': [{'zone': f'Z{n}', 'min': low, 'max': high} for n, (low, high) in enumerate(OWN, 1)]})
        self.athlete.refresh_from_db()
        self.assertEqual(zones_for(self.athlete).hr_zones, OWN)
        self.assertEqual(heart_rate_threshold(self.athlete), 165)
        # The first zones stand for every earlier ride.
        self.assertEqual(len(heart_rate_zones(self.athlete, timezone.now() - timedelta(days=400))), 5)

    def test_limits_and_consent(self):
        for value in (99, 211, 'fast'):
            self.assertEqual(self.save(threshold_hr=value).status_code, 400, value)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        reply = self.save(threshold_hr=165)
        self.assertEqual(reply.status_code, 400)
        self.assertIn('consent', reply.data['threshold_hr'])
        self.assertEqual(self.save(name='Still saves').status_code, 200)

    def test_other_saves_leave_the_zones_and_null_removes_them(self):
        self.save(threshold_hr=165)
        self.assertEqual(self.save(name='Renamed').data['heart_rate_zones']['threshold_hr'], 165)
        reply = self.save(threshold_hr=None)
        self.assertEqual(reply.data['heart_rate_zones'], {'source': None, 'threshold_hr': None, 'zones': [], 'confirmed': False})
        self.athlete.refresh_from_db()
        self.assertEqual(heart_rate_zones(self.athlete, timezone.now()), [])

    def test_the_riders_zones_come_ahead_of_stravas(self):
        self.save(threshold_hr=165)
        # `self.athlete` was loaded before the save, as a long import's would be.
        import_strava(self.athlete, {'zones': {'ftp': 240, 'hr_zones': STRAVA, 'hr_zone_source': 'custom'}})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones['hr_zones'], OWN)
        self.assertEqual(self.athlete.training_zones['ftp'], 240)

    def test_a_strava_disconnect_keeps_the_riders_zones_and_their_records_only(self):
        import_strava(self.athlete, {'zones': {'hr_zones': STRAVA}})
        self.save(threshold_hr=165)
        old = self.ride(self.bounds(STRAVA), days_ago=30)
        own = self.ride(self.bounds(OWN), days_ago=0)
        self.athlete.refresh_from_db()
        purge_strava_data(self.athlete)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones, {'hr_zones': OWN, 'hr_zone_source': 'rider', 'threshold_hr': 165})
        self.assertEqual(list(self.athlete.heart_rate_zone_history.values_list('zones', 'effective_at')), [(OWN, None)])
        old.refresh_from_db()
        own.refresh_from_db()
        self.assertNotIn('heart_rate_zones', old.best_efforts)
        self.assertIn('heart_rate_zones', own.best_efforts)

    def test_a_disconnect_or_import_that_loaded_the_rider_earlier_uses_the_zones_saved_since(self):
        early = Athlete.objects.get(pk=self.athlete.pk)
        self.save(threshold_hr=165)
        purge_strava_data(early)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones['threshold_hr'], 165)
        early = Athlete.objects.get(pk=self.athlete.pk)
        self.save(threshold_hr=None)
        import_strava(early, {'zones': {'hr_zones': STRAVA}})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones['hr_zones'], STRAVA)
        self.assertNotIn('threshold_hr', self.athlete.training_zones)

    def test_removing_the_threshold_brings_stravas_zones_back(self):
        import_strava(self.athlete, {'zones': {'ftp': 240, 'hr_zones': STRAVA, 'hr_zone_source': 'custom'}})
        before = Athlete.objects.get(pk=self.athlete.pk).training_zones
        self.save(threshold_hr=165)
        self.save(threshold_hr=170)
        reply = self.save(threshold_hr=None)
        self.assertEqual(reply.data['heart_rate_zones']['source'], 'strava')
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones, before)
        # An import made while the rider's zones are in use updates the ones that come back.
        self.save(threshold_hr=165)
        newer = [[0, 125], *STRAVA[1:]]
        import_strava(self.athlete, {'zones': {'hr_zones': newer}})
        self.save(threshold_hr=None)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones['hr_zones'], newer)
        # Strava's zones go with Strava's data, and the rider's removed ones stay removed.
        purge_strava_data(self.athlete)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.training_zones)
        self.assertEqual(heart_rate_zones(self.athlete, timezone.now()), [])
        kept = self.athlete.heart_rate_zone_history.values_list('zones', flat=True)
        self.assertFalse([zones for zones in kept if zones in (STRAVA, newer)])

    def test_a_disconnect_drops_the_held_strava_zones(self):
        import_strava(self.athlete, {'zones': {'hr_zones': STRAVA}})
        self.save(threshold_hr=165)
        self.athlete.refresh_from_db()
        purge_strava_data(self.athlete)
        self.save(threshold_hr=None)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.training_zones)

    def test_a_disconnect_tells_strava_records_from_the_riders_when_the_zones_are_equal(self):
        import_strava(self.athlete, {'zones': {'hr_zones': OWN}})
        self.save(threshold_hr=165)
        stravas = self.ride(self.bounds(OWN), days_ago=30)
        riders = self.ride(self.bounds(OWN), days_ago=0)
        self.athlete.refresh_from_db()
        purge_strava_data(self.athlete)
        stravas.refresh_from_db()
        riders.refresh_from_db()
        self.assertNotIn('heart_rate_zones', stravas.best_efforts)
        self.assertIn('heart_rate_zones', riders.best_efforts)

    def test_an_unreadable_zone_record_is_dropped_and_never_blocks_a_disconnect(self):
        self.save(threshold_hr=165)
        rides = [self.ride(None, days_ago=0) for _ in range(4)]
        for ride, record in zip(rides, (['x'], 'x', None, {})):
            Activity.objects.filter(pk=ride.pk).update(best_efforts={'heart_rate_zones': record, 'kept': 1})
        self.athlete.refresh_from_db()
        purge_strava_data(self.athlete)
        for ride in rides:
            ride.refresh_from_db()
            self.assertEqual(ride.best_efforts, {'kept': 1})

    def test_an_import_without_heart_rate_zones_keeps_stravas_saved_ones(self):
        saved = {'hr_zones': STRAVA, 'hr_zone_source': 'custom'}
        for threshold in (None, 165):   # Strava's zones in use, then held behind the rider's
            for export in ({}, {'zones': {'ftp': 250}}):
                with self.subTest(threshold=threshold, export=export):
                    self.save(threshold_hr=None)
                    import_strava(self.athlete, {'zones': saved})
                    self.save(threshold_hr=threshold)
                    import_strava(self.athlete, export)
                    self.save(threshold_hr=None)
                    self.athlete.refresh_from_db()
                    self.assertEqual({key: self.athlete.training_zones[key] for key in saved}, saved)
        for cleared in (None, []):
            import_strava(self.athlete, {'zones': saved})
            self.save(threshold_hr=165)
            import_strava(self.athlete, {'zones': {'hr_zones': cleared}})
            self.save(threshold_hr=None)
            self.athlete.refresh_from_db()
            self.assertFalse(self.athlete.training_zones['hr_zones'])

    def test_the_plan_uses_effort_when_there_are_not_five_zones(self):
        user_zones = {'two': STRAVA[:1] + [[121, None]], 'four': [*STRAVA[:3], [166, None]],
                      'six': [*STRAVA[:4], [181, 190], [191, None]], 'broken': ['x'] * 5}
        for name, zones in user_zones.items():
            with self.subTest(name):
                self.save(threshold_hr=165)
                import_strava(self.athlete, {'zones': {'hr_zones': zones}})
                self.assertEqual(self.save(threshold_hr=None).status_code, 200)
                self.athlete.refresh_from_db()
                self.assertIsNone(zones_for(self.athlete).hr_zones)
                state = athlete_state(self.athlete, date(2026, 10, 5))
                self.assertEqual(state.target_mode, 'rpe')
                generate(self.athlete, date(2026, 10, 5))

    def test_an_import_cannot_mark_zones_as_the_riders(self):
        for _ in range(2):   # a second import reads what the first one saved
            import_strava(self.athlete, {'zones': {'hr_zones': STRAVA, 'hr_zone_source': 'rider', 'threshold_hr': 165}})
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.training_zones['hr_zone_source'], '')
        self.assertFalse(self.athlete.heart_rate_zone_history.filter(rider_entered=True).exists())
        purge_strava_data(self.athlete)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.training_zones)

    def test_a_rider_marker_without_a_usable_threshold_never_blocks_deletion(self):
        for extra in ({}, {'threshold_hr': None}, {'threshold_hr': '165'}, {'threshold_hr': 5}):
            with self.subTest(extra):
                Athlete.objects.filter(pk=self.athlete.pk).update(
                    training_zones={'hr_zones': STRAVA, 'hr_zone_source': 'rider', **extra})
                self.athlete.refresh_from_db()
                purge_strava_data(self.athlete)
                self.athlete.refresh_from_db()
                self.assertIsNone(self.athlete.training_zones)

    def test_removed_zones_stay_removed_after_a_strava_disconnect(self):
        self.save(threshold_hr=165)
        self.save(threshold_hr=None)
        self.athlete.refresh_from_db()
        import_strava(self.athlete, {'zones': {'hr_zones': STRAVA}})
        purge_strava_data(self.athlete)
        self.athlete.refresh_from_db()
        self.assertEqual(heart_rate_zones(self.athlete, timezone.now()), [])

    def test_withdrawing_consent_deletes_the_riders_zones_too(self):
        self.save(threshold_hr=165)
        self.assertEqual(self.client.post('/api/account/health-consent/', withdrawal(self.client), format='json').status_code, 200)
        self.athlete.refresh_from_db()
        self.assertIsNone(self.athlete.training_zones)
        self.assertFalse(self.athlete.heart_rate_zone_history.exists())
