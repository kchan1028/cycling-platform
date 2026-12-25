from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, AthleteSetting, Climb, ClimbEffort
from training.services.climbs import find_climbs, save_ride_climbs, strava_samples
from training.services.effort_backfill import rides_lacking_climbs
from training.services.strava import StravaStreamError

NOW = timezone.now()
SPEED = 5   # metres a second
METRES_PER_DEGREE = 111_000


def ride_samples(profile, *, length, watts=250, hr=None, start=(45.0, 6.0), gap_at=None, missing_at=None):
    """One sample a second riding north at SPEED, with altitude profile(distance)."""
    samples = []
    for second in range(int(length / SPEED) + 1):
        distance = second * SPEED
        time = second + (60 if gap_at is not None and distance >= gap_at else 0)
        altitude = None if missing_at is not None and abs(distance - missing_at) < 20 else profile(distance)
        samples.append((time, distance, altitude, start[0] + distance / METRES_PER_DEGREE, start[1], watts, hr))
    return samples


def climb_profile(flat_before=1000, climb=1500, grade=0.05, dip=None):
    """Flat, then a climb at grade, then flat. dip=(at, depth) drops depth metres over 100 m and climbs back."""
    def altitude(distance):
        rise = min(max(distance - flat_before, 0), climb) * grade
        if dip and flat_before + dip[0] <= distance < flat_before + dip[0] + 200:
            into = distance - flat_before - dip[0]
            rise = (flat_before + dip[0] - flat_before) * grade - dip[1] * (into / 100 if into < 100 else (200 - into) / 100)
        return 100 + rise
    return altitude


class FindClimbsTests(TestCase):
    def test_finds_a_climb_through_a_small_dip(self):
        climbs = find_climbs(ride_samples(climb_profile(dip=(700, 6)), length=3500))
        self.assertEqual(len(climbs), 1)
        climb = climbs[0]
        self.assertAlmostEqual(climb['distance_m'], 1500, delta=150)
        self.assertGreater(climb['gain_m'], 65)
        self.assertGreaterEqual(climb['avg_grade'], 4)
        self.assertEqual(climb['avg_power'], 250)
        self.assertEqual(climb['seconds'], climb['end_seconds'] - climb['start_seconds'])
        self.assertAlmostEqual(climb['start_seconds'], 200, delta=20)

    def test_rejects_short_and_gentle_rises(self):
        self.assertEqual(find_climbs(ride_samples(climb_profile(climb=400, grade=0.1), length=2500)), [])
        self.assertEqual(find_climbs(ride_samples(climb_profile(climb=2000, grade=0.02), length=4000)), [])

    def test_a_deep_dip_ends_the_climb(self):
        # 700 m at 5% (35 m), a 20 m drop, then the rest: the first part alone is a climb, the rest is too short.
        climbs = find_climbs(ride_samples(climb_profile(climb=900, dip=(700, 20)), length=2500))
        self.assertEqual(len(climbs), 1)
        self.assertLess(climbs[0]['distance_m'], 800)

    def test_finds_a_steep_climb_after_a_long_gentle_drag(self):
        def profile(distance):   # 5 km at 1%, then 1 km at 6%
            return 100 + min(distance, 5000) * 0.01 + max(min(distance, 6000) - 5000, 0) * 0.06
        climb, = find_climbs(ride_samples(profile, length=6500))
        self.assertGreaterEqual(climb['avg_grade'], 3)
        self.assertGreater(climb['gain_m'], 55)
        self.assertLess(climb['distance_m'], 3000)

    def test_gaps_split_the_recording(self):
        whole = ride_samples(climb_profile(climb=800), length=2500)
        self.assertEqual(len(find_climbs(whole)), 1)
        self.assertEqual(find_climbs(ride_samples(climb_profile(climb=800), length=2500, gap_at=1400)), [])
        self.assertEqual(find_climbs(ride_samples(climb_profile(climb=800), length=2500, missing_at=1400)), [])
        no_position = [(t, d, a, None, None, w, h) if 1380 < d < 1420 else (t, d, a, lat, lng, w, h)
                       for t, d, a, lat, lng, w, h in whole]
        self.assertEqual(find_climbs(no_position), [])

    def test_heart_rate_only_when_recorded(self):
        climb, = find_climbs(ride_samples(climb_profile(), length=3000, hr=150))
        self.assertEqual(climb['avg_hr'], 150)
        climb, = find_climbs(ride_samples(climb_profile(), length=3000))
        self.assertIsNone(climb['avg_hr'])

    def test_power_only_when_measured(self):
        climb, = find_climbs(ride_samples(climb_profile(), length=3000, watts=None))
        self.assertIsNone(climb['avg_power'])


class ClimbStorageTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('climber', email='climber@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Climber', health_data_consent_at=NOW,
                                              performance_data_confirmed=True, strava_refresh_token='refresh')
        AthleteSetting.objects.filter(athlete=self.athlete).delete()
        Athlete.objects.filter(pk=self.athlete.pk).update(weight_kg=62.5)
        self.athlete.refresh_from_db()
        self.client.force_login(self.user)

    def ride(self, days_ago, **fields):
        fields.setdefault('source', 'fit')
        return Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=days_ago),
                                       duration_seconds=3600, name=f'Ride {days_ago}', **fields)

    def save(self, ride, **sample_options):
        return save_ride_climbs(ride, ride_samples(climb_profile(), length=3000, **sample_options),
                                self.athlete.health_data_consent_at)

    def test_matches_efforts_on_the_same_climb_across_rides(self):
        first, second, elsewhere = self.ride(10), self.ride(3), self.ride(1)
        self.assertEqual(self.save(first), 1)
        self.assertEqual(self.save(second, watts=300, start=(45.0002, 6.0002)), 1)   # about 25 m away
        self.assertEqual(self.save(elsewhere, start=(45.01, 6.0)), 1)                # a kilometre north
        self.assertEqual(Climb.objects.count(), 2)
        effort = second.climb_efforts.get()
        self.assertEqual(effort.climb, first.climb_efforts.get().climb)
        self.assertEqual((effort.avg_power, effort.watts_per_kg), (300, 4.8))
        self.assertGreater(effort.vam, 0)
        second.refresh_from_db()
        self.assertTrue(second.climbs_checked)
        # Scanning again replaces the ride's efforts and keeps its climbs, even one only this ride reaches.
        climbs = set(Climb.objects.values_list('id', flat=True))
        self.assertEqual(self.save(second), 1)
        self.assertEqual(self.save(elsewhere, start=(45.01, 6.0), watts=None), 1)
        self.assertEqual(set(Climb.objects.values_list('id', flat=True)), climbs)
        self.assertEqual(ClimbEffort.objects.count(), 3)
        self.assertIsNone(elsewhere.climb_efforts.get().avg_power)

    def test_refuses_to_save_when_the_ride_was_corrected_meanwhile(self):
        ride = self.ride(1)
        Activity.objects.filter(pk=ride.pk).update(sensor_corrections={'fit:x': {'revision': 1, 'exclusions': []}})
        self.assertIsNone(self.save(ride))
        ride.refresh_from_db()
        self.assertFalse(ride.climbs_checked)

    def test_indoor_rides_are_marked_without_efforts(self):
        for ride in (self.ride(1, is_indoor=True), self.ride(2, sport_type='VirtualRide'), self.ride(3, sport_type='Run')):
            self.assertEqual(self.save(ride), 0)
            ride.refresh_from_db()
            self.assertTrue(ride.climbs_checked)
        self.assertFalse(ClimbEffort.objects.exists())

    def test_refuses_to_save_after_consent_changed(self):
        ride = self.ride(1)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=NOW + timedelta(seconds=1))
        self.assertIsNone(self.save(ride))
        ride.refresh_from_db()
        self.assertFalse(ride.climbs_checked)
        self.assertFalse(ClimbEffort.objects.exists())

    def test_deleting_the_only_ride_removes_the_climb(self):
        ride = self.ride(1)
        self.save(ride)
        ride.delete()
        self.assertFalse(Climb.objects.exists())

    def test_deleting_the_first_ride_leaves_none_of_its_positions(self):
        first, second = self.ride(10), self.ride(3)
        self.save(first)
        self.save(second, start=(45.0002, 6.0002))
        first.delete()
        climb = Climb.objects.get()
        effort = second.climb_efforts.get()
        self.assertEqual((climb.start_lat, climb.start_lng, climb.end_lat, climb.end_lng),
                         (effort.start_lat, effort.start_lng, effort.end_lat, effort.end_lng))
        self.assertAlmostEqual(climb.start_lng, 6.0002)

    def test_strava_streams_become_samples(self):
        ride = self.ride(1, source='strava', strava_id=5)
        samples = strava_samples(ride, [
            {'type': 'time', 'data': [0, 1]}, {'type': 'distance', 'data': [0, 5]},
            {'type': 'altitude', 'data': [100, 100.5]}, {'type': 'latlng', 'data': [[45, 6], [45.00005, 6]]},
            {'type': 'watts', 'data': [200]},   # misaligned: left out
            {'type': 'heartrate', 'data': [140, 142]},
        ])
        self.assertEqual(samples, [(0, 0, 100, 45, 6, None, 140), (1, 5, 100.5, 45.00005, 6, None, 142)])

    def test_api_lists_best_latest_and_change_without_duplicates(self):
        old, recent = self.ride(20), self.ride(2)
        self.save(old, watts=300)
        self.save(recent, watts=200)
        copy = self.ride(2)
        self.save(copy)
        Activity.objects.filter(pk=copy.pk).update(duplicate_of=recent)
        indoor = self.ride(1)
        self.save(indoor)
        Activity.objects.filter(pk=indoor.pk).update(is_indoor=True)   # changed after scanning: not counted
        # Make the old effort the fastest.
        ClimbEffort.objects.filter(activity=old).update(seconds=250)
        ClimbEffort.objects.filter(activity=recent).update(seconds=300)

        climb, = self.client.get('/api/climbs/').json()['climbs']
        self.assertEqual(climb['efforts'], 2)
        self.assertEqual((climb['best']['ride_id'], climb['latest']['ride_id']), (old.pk, recent.pk))
        self.assertEqual(climb['change'], {'seconds': 50, 'avg_power': -100})
        self.assertEqual(set(climb['latest']), {'id', 'ride_id', 'ride_name', 'date', 'seconds', 'avg_power',
                                                'watts_per_kg', 'vam', 'start_seconds', 'end_seconds'})

        detail = self.client.get(f'/api/climbs/{climb["id"]}/').json()
        self.assertEqual([effort['ride_id'] for effort in detail['efforts']], [recent.pk, old.pk])

        ride = self.client.get(f'/api/activities/{recent.pk}/').json()
        effort, = ride['climb_efforts']
        self.assertEqual((effort['climb_id'], effort['seconds']), (climb['id'], 300))
        self.assertEqual(self.client.get(f'/api/activities/{copy.pk}/').json()['climb_efforts'], [])

    def test_api_is_the_riders_own_and_needs_consent(self):
        ride = self.ride(1)
        self.save(ride)
        climb = Climb.objects.get()
        other = get_user_model().objects.create_user('other')
        Athlete.objects.create(user=other, name='Other', health_data_consent_at=NOW)
        self.client.force_login(other)
        self.assertEqual(self.client.get('/api/climbs/').json(), {'climbs': []})
        self.assertEqual(self.client.get(f'/api/climbs/{climb.pk}/').status_code, 404)
        self.client.force_login(self.user)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get('/api/climbs/').status_code, 403)

    @patch('training.management.commands.backfill_best_efforts.time.sleep')
    @patch('training.services.effort_backfill.get_activity_streams')
    def test_backfill_scans_outdoor_strava_rides_for_climbs(self, streams, sleep):
        samples = ride_samples(climb_profile(), length=3000)
        streams.return_value = {
            'time': {'data': [s[0] for s in samples]}, 'distance': {'data': [s[1] for s in samples]},
            'altitude': {'data': [s[2] for s in samples]}, 'latlng': {'data': [[s[3], s[4]] for s in samples]},
            'watts': {'data': [s[5] for s in samples]},
        }
        # Marked as having no recording for repeatability or conditions, so the backfill fetches these rides only for climbs.
        analysed = {'power': {}, 'zones_refreshed': True, 'repeatability_unavailable': True,
                    'ride_conditions_unavailable': True}
        outdoor = self.ride(1, source='strava', strava_id=1, best_efforts=analysed)
        gone = self.ride(2, source='strava', strava_id=2, best_efforts=analysed)
        self.ride(3, source='strava', strava_id=3, best_efforts=analysed, is_indoor=True)
        self.ride(4, source='strava', strava_id=4, best_efforts=analysed, climbs_checked=True)
        self.ride(5, source='strava', strava_id=5, best_efforts=analysed, duplicate_of=outdoor)
        self.assertEqual(list(rides_lacking_climbs(self.athlete)), [outdoor, gone])
        streams.side_effect = [streams.return_value, StravaStreamError('gone', 422, unavailable=True)]
        out = StringIO()
        call_command('backfill_best_efforts', email='climber@example.com', stdout=out)
        self.assertEqual([call.args[1] for call in streams.call_args_list], [1, 2])
        self.assertEqual(outdoor.climb_efforts.count(), 1)
        self.assertIn('Climbs: 1 scanned, 1 unavailable. 0 rides left to scan for climbs.', out.getvalue())

    @patch('training.management.commands.backfill_best_efforts.time.sleep')
    @patch('training.services.effort_backfill.get_activity_streams', side_effect=StravaStreamError('no', 422, denied=True))
    def test_a_refused_ride_waits_for_strava_to_be_reconnected(self, streams, sleep):
        refused = self.ride(1, source='strava', strava_id=1, best_efforts={'power': {}, 'zones_refreshed': True})
        out = StringIO()
        call_command('backfill_best_efforts', email='climber@example.com', stdout=out)
        self.assertIn('Climbs: 1 denied. 0 rides left to scan for climbs.', out.getvalue())
        refused.refresh_from_db()
        self.assertEqual((refused.climbs_checked, refused.climbs_denied), (False, True))
        # Reconnecting clears the hold (as the Strava callback does).
        Activity.objects.filter(pk=refused.pk).update(climbs_denied=False)
        self.assertEqual(list(rides_lacking_climbs(self.athlete)), [refused])

    def test_a_power_correction_drops_climb_power_and_queues_a_rescan(self):
        from training.services.sensor_corrections import recording_key
        from training.views.sensor_corrections import _save
        ride = self.ride(1, source='strava', strava_id=1)
        self.save(ride)
        ride.refresh_from_db()
        _save(ride, recording_key(ride), {}, [{'id': 'a', 'sensor': 'power', 'start': 0, 'end': 10}], 'power')
        ride.refresh_from_db()
        self.assertFalse(ride.climbs_checked)
        self.assertEqual(list(ride.climb_efforts.values_list('avg_power', 'watts_per_kg')), [(None, None)])

    def test_ride_details_leave_out_rides_marked_indoor_since(self):
        ride = self.ride(1)
        self.save(ride)
        Activity.objects.filter(pk=ride.pk).update(is_indoor=True)
        self.assertEqual(self.client.get(f'/api/activities/{ride.pk}/').json()['climb_efforts'], [])

    @patch('training.services.effort_backfill.get_activity_streams', side_effect=StravaStreamError('slow down', 429))
    def test_backfill_stops_on_a_rate_limit(self, streams):
        ride = self.ride(1, source='strava', strava_id=1, best_efforts={'power': {}, 'zones_refreshed': True})
        out = StringIO()
        call_command('backfill_best_efforts', email='climber@example.com', stdout=out)
        self.assertIn('Stopped early', out.getvalue())
        ride.refresh_from_db()
        self.assertFalse(ride.climbs_checked)

    def strava_streams(self):
        samples = ride_samples(climb_profile(), length=3000)
        return {'time': {'data': [s[0] for s in samples]}, 'distance': {'data': [s[1] for s in samples]},
                'altitude': {'data': [s[2] for s in samples]}, 'latlng': {'data': [[s[3], s[4]] for s in samples]},
                'watts': {'data': [s[5] for s in samples]}}

    @patch('training.services.effort_backfill.get_activity_streams')
    def test_opening_a_ride_scans_it_once(self, streams):
        streams.return_value = self.strava_streams()
        ride = self.ride(1, source='strava', strava_id=1)
        self.assertTrue(self.client.get(f'/api/activities/{ride.pk}/').json()['climbs_pending'])
        reply = self.client.post(f'/api/activities/{ride.pk}/climbs/').json()
        self.assertEqual((len(reply['climb_efforts']), reply['climbs_pending']), (1, False))
        self.assertFalse(self.client.get(f'/api/activities/{ride.pk}/').json()['climbs_pending'])
        # Scanned already: opening it again doesn't ask Strava.
        self.assertEqual(len(self.client.post(f'/api/activities/{ride.pk}/climbs/').json()['climb_efforts']), 1)
        self.assertEqual(streams.call_count, 1)

    @patch('training.services.effort_backfill.get_activity_streams')
    def test_a_failed_scan_on_open_is_retried_at_most_once_a_minute(self, streams):
        from django.core.cache import cache
        streams.side_effect = StravaStreamError('bad gateway', 502)
        ride = self.ride(1, source='strava', strava_id=1)
        self.assertTrue(self.client.post(f'/api/activities/{ride.pk}/climbs/').json()['climbs_pending'])
        self.assertTrue(self.client.post(f'/api/activities/{ride.pk}/climbs/').json()['climbs_pending'])
        self.assertEqual(streams.call_count, 1)
        cache.delete(f'climb-scan:{ride.pk}')
        streams.side_effect = StravaStreamError('slow down', 429)
        self.assertEqual(self.client.post(f'/api/activities/{ride.pk}/climbs/').status_code, 503)
        cache.delete(f'climb-scan:{ride.pk}')

    def test_scanning_on_open_is_the_riders_own_ride_with_consent(self):
        ride = self.ride(1, source='strava', strava_id=1)
        other = get_user_model().objects.create_user('other')
        Athlete.objects.create(user=other, name='Other', health_data_consent_at=NOW)
        self.client.force_login(other)
        self.assertEqual(self.client.post(f'/api/activities/{ride.pk}/climbs/').status_code, 404)
        self.client.force_login(self.user)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.post(f'/api/activities/{ride.pk}/climbs/').status_code, 403)

    def upload(self, **session):
        from django.core.files.uploadedfile import SimpleUploadedFile
        from training.tests.test_fit_import import fit_file
        return self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('Hills.fit', fit_file(sub_sport='road', **session))})

    @patch('training.services.climbs.fit_samples')
    def test_a_fit_upload_is_scanned_from_its_file_even_when_not_kept(self, samples):
        samples.return_value = ride_samples(climb_profile(), length=3000)
        response = self.upload()
        self.assertEqual(response.status_code, 201, response.content)
        ride = Activity.objects.get(pk=response.json()['activity']['id'])
        self.assertTrue(ride.climbs_checked)
        self.assertEqual(ride.climb_efforts.count(), 1)
        self.assertIsInstance(samples.call_args.args[1], bytes)

    @patch('training.services.climbs.fit_samples', side_effect=RuntimeError('broken'))
    def test_a_failed_scan_never_fails_the_import(self, samples):
        response = self.upload()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertFalse(Activity.objects.get(pk=response.json()['activity']['id']).climbs_checked)


class CoachClimbsTests(TestCase):
    def setUp(self):
        from training.models import CoachAthlete
        User = get_user_model()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Coach', role='coach')
        self.athlete = Athlete.objects.create(user=User.objects.create_user('ann'), name='Ann', health_data_consent_at=NOW)
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.athlete, status='active')
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=NOW - timedelta(days=1), duration_seconds=3600,
                                            name='Hills', source='strava', strava_id=9)
        save_ride_climbs(self.ride, ride_samples(climb_profile(), length=3000), NOW)
        self.climb = Climb.objects.get()
        self.client.force_login(self.coach.user)

    def test_an_active_coach_reads_the_athletes_climbs_without_positions(self):
        reply = self.client.get(f'/api/coach/athletes/{self.athlete.pk}/climbs/').json()
        climb, = reply['climbs']
        self.assertEqual((reply['athlete_name'], climb['id'], climb['latest']['ride_id']), ('Ann', self.climb.pk, self.ride.pk))
        self.assertFalse({'start_lat', 'start_lng', 'end_lat', 'end_lng'} & set(climb))
        detail = self.client.get(f'/api/coach/athletes/{self.athlete.pk}/climbs/{self.climb.pk}/').json()
        self.assertEqual([effort['ride_id'] for effort in detail['efforts']], [self.ride.pk])
        ride = self.client.get(f'/api/coach/athletes/{self.athlete.pk}/rides/{self.ride.pk}/').json()
        self.assertEqual([effort['climb_id'] for effort in ride['climb_efforts']], [self.climb.pk])

    def test_access_is_checked_on_every_request(self):
        url = f'/api/coach/athletes/{self.athlete.pk}/climbs/'
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(url).status_code, 403)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=NOW)
        self.link.status = 'pending'
        self.link.save()
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.get(f'{url}{self.climb.pk}/').status_code, 404)
        self.link.status = 'active'
        self.link.save()
        self.assertEqual(self.client.get(url).status_code, 200)
        # Only coaches, and the athlete's own climbs only through their own list.
        self.client.force_login(self.athlete.user)
        self.assertEqual(self.client.get(url).status_code, 403)
