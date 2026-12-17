"""Why a ride's data is missing: the Activities analysis filter reads the analysis queue, each ride's saved analysis,
a kept FIT file and the import's GPS flag, and says what the rider can do next."""
from datetime import datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from garmin_fit_sdk import Encoder, Profile

from training.models import Activity, Athlete, QueuedStravaRide, SavedRecording
from training.services.best_efforts import DENIED, UNAVAILABLE
from training.services.strava import _save_synced_activities, strava_recorded_gps

ANALYSED = {'power': {'5': {'value': 300, 'offset_seconds': 0}}, 'cadence': {'5': {'value': 90, 'offset_seconds': 0}}}


class RideDataStatusTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('status-rider', email='status@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now(),
                                              strava_athlete_id=31, strava_refresh_token='refresh')
        self.client.force_login(self.user)
        self.started = timezone.now() - timedelta(days=1)

    def ride(self, **fields):
        fields = {'source': 'strava', 'started_at': self.started, 'duration_seconds': 3600, **fields}
        self.started -= timedelta(hours=3)   # never a probable duplicate of another
        return Activity.objects.create(athlete=self.athlete, **fields)

    def statuses(self):
        response = self.client.get('/api/activities/data-status/')
        self.assertEqual(response.status_code, 200)
        body = response.json()
        return {int(ride_id): status for ride_id, status in body['rides'].items()}, body['waiting_to_import']

    def test_strava_rides_waiting_retry_or_needing_a_fit_file(self):
        queued = self.ride(strava_id=1)
        QueuedStravaRide.objects.create(athlete=self.athlete, strava_id=1, attempts=2)
        QueuedStravaRide.objects.create(athlete=self.athlete, strava_id=99)   # not imported yet
        never = self.ride(strava_id=2)
        corrected = self.ride(strava_id=3, best_efforts={**ANALYSED, 'sensor_refresh_pending': True})
        denied = self.ride(strava_id=4, best_efforts=DENIED)
        gone = self.ride(strava_id=5, best_efforts=UNAVAILABLE)
        kept = self.ride(strava_id=6, best_efforts=UNAVAILABLE)
        SavedRecording.objects.create(activity=kept, filename='ride.fit', sha256='a' * 64, size_bytes=1,
                                      stored_bytes=1, data=b'x')
        statuses, waiting = self.statuses()
        self.assertEqual(statuses[queued.id], {'state': 'queued', 'attempts': 2})
        self.assertEqual(statuses[never.id], {'state': 'retry', 'reason': 'not_analysed'})
        self.assertEqual(statuses[corrected.id], {'state': 'retry', 'reason': 'not_analysed'})
        self.assertEqual(statuses[denied.id], {'state': 'retry', 'reason': 'strava_denied'})
        self.assertEqual(statuses[gone.id], {'state': 'needs_fit', 'reason': 'strava_unavailable'})
        self.assertEqual(statuses[kept.id]['state'], 'unknown')
        self.assertEqual(statuses[kept.id]['reason'], 'saved_file')
        self.assertEqual(waiting, 1)

    def test_analysed_rides_name_each_missing_stream(self):
        complete = self.ride(strava_id=1, best_efforts=ANALYSED, avg_hr=140, import_context={'gps': True})
        no_power = self.ride(strava_id=2, best_efforts={'cadence': ANALYSED['cadence']}, avg_hr=140,
                             import_context={'gps': False})
        indoor = self.ride(strava_id=3, best_efforts=ANALYSED, sport_type='VirtualRide')   # no route expected
        old = self.ride(strava_id=4, best_efforts=ANALYSED, avg_hr=150)   # imported before the GPS flag
        # The rider excluded the power meter: it recorded, so it isn't missing.
        excluded = self.ride(strava_id=5, best_efforts={'cadence': ANALYSED['cadence'], 'corrected_sensors': ['power'],
                                                        'heart_rate_zones': {'seconds': [60]}}, import_context={'gps': True})
        run = self.ride(strava_id=6, sport_type='Run')
        # Samples too sparse for a best effort: the summary's averages show the sensors recorded.
        sparse = self.ride(strava_id=7, best_efforts={'zones_refreshed': True}, avg_hr=130, avg_cadence=85,
                           avg_power=180, avg_power_source='measured', import_context={'gps': True})
        unsure = self.ride(strava_id=8, best_efforts={'zones_refreshed': True}, avg_hr=130, avg_cadence=85,
                           avg_power=180, import_context={'gps': True})   # power source not reported
        estimated = self.ride(strava_id=9, best_efforts={'zones_refreshed': True}, avg_hr=130, avg_cadence=85,
                              avg_power=150, avg_power_source='estimated', import_context={'gps': True})
        statuses, _ = self.statuses()
        self.assertEqual(statuses[complete.id], {'state': 'complete', 'missing': [], 'unknown': []})
        self.assertEqual(statuses[no_power.id], {'state': 'missing', 'missing': ['power', 'gps'], 'unknown': []})
        self.assertEqual(statuses[indoor.id], {'state': 'missing', 'missing': ['heart_rate'], 'unknown': []})
        self.assertEqual(statuses[old.id], {'state': 'unknown', 'missing': [], 'unknown': ['gps']})
        self.assertEqual(statuses[excluded.id], {'state': 'complete', 'missing': [], 'unknown': []})
        self.assertNotIn(run.id, statuses)
        self.assertEqual(statuses[sparse.id], {'state': 'complete', 'missing': [], 'unknown': []})
        self.assertEqual(statuses[unsure.id], {'state': 'unknown', 'missing': [], 'unknown': ['power']})
        self.assertEqual(statuses[estimated.id], {'state': 'missing', 'missing': ['power'], 'unknown': []})

    def test_fit_and_wahoo_rides_without_an_analysis_need_their_file(self):
        fit = self.ride(source='fit')
        wahoo = self.ride(source='wahoo', wahoo_activity_id=8)
        corrected = self.ride(source='fit', best_efforts={**ANALYSED, 'sensor_refresh_pending': True})
        corrected_kept = self.ride(source='fit', best_efforts={**ANALYSED, 'sensor_refresh_pending': True})
        SavedRecording.objects.create(activity=corrected_kept, filename='ride.fit', sha256='b' * 64, size_bytes=1,
                                      stored_bytes=1, data=b'x')
        statuses, _ = self.statuses()
        self.assertEqual(statuses[fit.id], {'state': 'needs_fit', 'reason': 'not_analysed'})
        self.assertEqual(statuses[wahoo.id], {'state': 'needs_fit', 'reason': 'wahoo_summary'})
        self.assertEqual(statuses[corrected.id], {'state': 'needs_fit', 'reason': 'not_analysed'})
        self.assertEqual(statuses[corrected_kept.id], {'state': 'retry', 'reason': 'open_ride'})

    def test_only_the_riders_own_rides_and_only_with_consent(self):
        other_user = get_user_model().objects.create_user('other-rider', email='other@example.com')
        other = Athlete.objects.create(user=other_user, name='Other', health_data_consent_at=timezone.now())
        theirs = Activity.objects.create(athlete=other, source='strava', strava_id=50, started_at=self.started,
                                         duration_seconds=3600)
        mine = self.ride(strava_id=51)
        statuses, _ = self.statuses()
        self.assertEqual(set(statuses), {mine.id})
        self.assertNotIn(theirs.id, statuses)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.statuses(), ({}, 0))
        self.client.logout()
        self.assertIn(self.client.get('/api/activities/data-status/').status_code, (401, 403))


class RecordedGpsTests(TestCase):
    def test_strava_summary_says_whether_the_ride_has_a_route(self):
        self.assertTrue(strava_recorded_gps({'start_latlng': [51.5, -0.1], 'map': {'summary_polyline': 'abc'}}))
        self.assertFalse(strava_recorded_gps({'start_latlng': [], 'map': {'summary_polyline': ''}}))
        self.assertIsNone(strava_recorded_gps({'id': 1}))
        athlete = Athlete.objects.create(name='Rider', health_data_consent_at=timezone.now(),
                                         strava_access_token='test', strava_athlete_id=20)
        ride = {'id': 7, 'start_date': '2026-10-01T20:00:00Z', 'moving_time': 3600}
        _save_synced_activities(athlete, [{**ride, 'start_latlng': [], 'map': {'summary_polyline': ''}}])
        self.assertEqual(athlete.activities.get().import_context, {'gps': False})
        _save_synced_activities(athlete, [ride])   # a summary that doesn't say keeps what was known
        self.assertEqual(athlete.activities.get().import_context, {'gps': False})
        _save_synced_activities(athlete, [{**ride, 'start_latlng': [51.5, -0.1]}])
        self.assertEqual(athlete.activities.get().import_context, {'gps': True})

    def test_fit_import_records_whether_any_sample_had_a_position(self):
        user = get_user_model().objects.create_user('fit-gps', email='fit-gps@example.com')
        athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(user)
        for hour, position in ((8, True), (12, False)):
            start = datetime(2026, 10, 1, hour, tzinfo=dt_timezone.utc)
            encoder = Encoder()
            encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                                             'product': 0, 'serial_number': hour, 'time_created': start})
            for second in range(0, 30):
                record = {'timestamp': start + timedelta(seconds=second), 'power': 200}
                if position:
                    record.update(position_lat=600000000, position_long=-1000000)
                encoder.on_mesg(Profile['mesg_num']['RECORD'], record)
            encoder.on_mesg(Profile['mesg_num']['SESSION'], {
                'timestamp': start, 'start_time': start, 'sport': 'cycling', 'total_timer_time': 30,
                'total_elapsed_time': 30, 'total_distance': 300.0})
            encoder.on_mesg(Profile['mesg_num']['ACTIVITY'], {'timestamp': start, 'num_sessions': 1, 'type': 'manual'})
            upload = SimpleUploadedFile(f'ride-{hour}.fit', encoder.close(), content_type='application/octet-stream')
            self.assertEqual(self.client.post('/api/fit/upload/', {'file': upload}).status_code, 201)
            ride = athlete.activities.get(started_at=start)
            self.assertIs(ride.import_context['gps'], position)
