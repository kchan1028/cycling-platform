"""FIT activity upload: a recorded ride becomes an Activity; duplicates, workout
files, missing consent and bad files are refused with a clear reason."""
from datetime import datetime, timedelta, timezone

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.utils import timezone as django_timezone
from garmin_fit_sdk import Encoder, Profile

from training.models import Activity, Athlete, CoachAthlete

START = datetime(2026, 12, 9, 15, 0, tzinfo=timezone.utc)


def fit_file(file_type='activity', start=START, *, laps=(), devices=(), file_fields=None, **session):
    encoder = Encoder()
    encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': file_type, 'manufacturer': 'development', 'product': 0,
                                                     'serial_number': 1, 'time_created': start, **(file_fields or {})})
    if file_type == 'activity':
        for device in devices:
            encoder.on_mesg(Profile['mesg_num']['DEVICE_INFO'], {'timestamp': start, **device})
        for second in laps:
            encoder.on_mesg(Profile['mesg_num']['LAP'], {'start_time': start + timedelta(seconds=second),
                                                         'timestamp': start + timedelta(seconds=second + 10)})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {
            'timestamp': start, 'start_time': start, 'sport': 'cycling', 'sub_sport': 'virtual_activity',
            'total_timer_time': 3600.4, 'total_elapsed_time': 3700, 'total_distance': 30500.0,
            'avg_power': 200, 'normalized_power': 215, 'avg_heart_rate': 140, 'max_heart_rate': 170,
            'avg_cadence': 88, 'total_ascent': 300, **session})
        encoder.on_mesg(Profile['mesg_num']['ACTIVITY'], {'timestamp': start, 'num_sessions': 1, 'type': 'manual'})
    return encoder.close()


class FitImportTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('rider', password='pw-12345678')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=250,
                                              health_data_consent_at=django_timezone.now())
        self.client = Client(); self.client.force_login(self.user)

    def upload(self, data, name='Morning_ride.fit'):
        return self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile(name, data)})

    def test_ride_is_imported_with_its_summary(self):
        response = self.upload(fit_file())
        self.assertEqual(response.status_code, 201, response.content)
        ride = Activity.objects.get(athlete=self.athlete)
        self.assertEqual((ride.name, ride.source, ride.sport_type), ('Morning ride', 'fit', 'VirtualRide'))
        self.assertEqual((ride.started_at, ride.duration_seconds, ride.distance_km), (START, 3600, 30.5))
        self.assertEqual((ride.avg_power, ride.normalized_power, ride.avg_hr, ride.max_hr), (200, 215, 140, 170))
        self.assertEqual((ride.avg_cadence, ride.elevation_m), (88, 300))
        self.assertGreater(ride.training_load, 0)

    def test_keeps_only_creator_details_and_unique_laps_inside_the_ride(self):
        original = fit_file(
            laps=(-2, 0, 72, 72, 180, 3700),
            devices=(
                {'device_index': 1, 'manufacturer': 'garmin', 'product_name': 'Accessory', 'serial_number': 987},
                {'device_index': 0, 'manufacturer': 'wahoo_fitness', 'product_name': '  ELEMNT BOLT  ',
                 'serial_number': 123},
            ),
        )
        self.assertEqual(self.upload(original).status_code, 201)
        ride = self.athlete.activities.get()
        expected = {'manufacturer': 'wahoo_fitness', 'device_name': 'ELEMNT BOLT', 'lap_starts': [0, 72, 180]}
        self.assertEqual(ride.import_context, expected)
        self.assertEqual(ride.avg_power_source, Activity.PowerSource.UNKNOWN)

        # Existing rides may need their original file uploaded again to fill these fields.
        Activity.objects.filter(pk=ride.pk).update(import_context={})
        self.assertEqual(self.upload(original).json()['reason'], 'same_file')
        ride.refresh_from_db()
        self.assertEqual(ride.import_context, expected)
        self.assertEqual(self.athlete.activities.count(), 1)
        self.assertEqual(self.client.get(f'/api/activities/{ride.pk}/').json()['import_context'], expected)
        self.assertNotIn(b'import_context', self.client.get('/api/activities/').content)

        coach_user = get_user_model().objects.create_user('fit-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach_user)
        response = self.client.get(f'/api/coach/athletes/{self.athlete.pk}/rides/{ride.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('import_context', response.json())

    def test_uses_the_standard_file_id_when_device_info_is_missing(self):
        original = fit_file(file_fields={'manufacturer': 'garmin', 'product': 4061})
        self.assertEqual(self.upload(original).status_code, 201)
        self.assertEqual(self.athlete.activities.get().import_context, {
            'manufacturer': 'garmin', 'device_name': 'Edge 540', 'product_id': 4061,
        })

    def test_same_ride_is_not_imported_twice(self):
        Activity.objects.create(athlete=self.athlete, name='From Strava', started_at=START + timedelta(seconds=40),
                                duration_seconds=3600, source='strava')
        response = self.upload(fit_file())
        self.assertEqual((response.status_code, response.json()['status']), (200, 'duplicate'))
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 1)

    def test_probable_duplicate_can_be_imported_anyway(self):
        # A 60 s FIT effort starting with a 180 s Strava ride looks like the same ride;
        # the rider sees the match and can force the import.
        Activity.objects.create(athlete=self.athlete, name='Strava', started_at=START,
                                duration_seconds=180, source='strava')
        probable = self.upload(fit_file(total_timer_time=60)).json()
        self.assertEqual((probable['status'], probable['reason']), ('duplicate', 'probable'))
        forced = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('effort.fit', fit_file(total_timer_time=60)),
                                                       'force': 'true'})
        self.assertEqual(forced.status_code, 201)
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 2)

    def test_moving_time_vs_timer_time_still_matches_the_strava_ride(self):
        # Same ride: Strava counts 45 min of moving time, the FIT timer an hour.
        Activity.objects.create(athlete=self.athlete, name='Strava', started_at=START,
                                duration_seconds=2700, source='strava')
        self.assertEqual(self.upload(fit_file()).json()['status'], 'duplicate')

    def test_force_never_imports_the_same_fit_file_twice(self):
        self.assertEqual(self.upload(fit_file()).status_code, 201)
        again = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('r.fit', fit_file()), 'force': 'true'})
        self.assertEqual(again.json()['status'], 'duplicate')
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 1)

    def test_a_run_at_the_same_time_does_not_hide_the_ride(self):
        Activity.objects.create(athlete=self.athlete, name='Run', started_at=START, duration_seconds=3600,
                                source='strava', sport_type='Run')
        self.assertEqual(self.upload(fit_file()).status_code, 201)
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 2)

    def test_cycling_leg_without_start_time_is_refused_cleanly(self):
        encoder = Encoder()
        encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                                         'product': 0, 'serial_number': 1, 'time_created': START})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': START, 'start_time': START, 'sport': 'running',
                        'total_timer_time': 600})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': START, 'sport': 'cycling', 'total_timer_time': 3600})
        response = self.upload(encoder.close())
        self.assertEqual(response.status_code, 422)
        self.assertFalse(Activity.objects.exists())

    def test_multisport_file_imports_only_the_cycling_leg(self):
        encoder = Encoder()
        encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                                         'product': 0, 'serial_number': 1, 'time_created': START})
        run_start = START + timedelta(hours=1)
        for lap_start in (START + timedelta(seconds=60), run_start):
            encoder.on_mesg(Profile['mesg_num']['LAP'], {'start_time': lap_start, 'timestamp': lap_start})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': START, 'start_time': START, 'sport': 'cycling',
                        'total_timer_time': 3600, 'total_elapsed_time': 3600, 'total_distance': 30000.0,
                        'avg_power': 200, 'normalized_power': 210})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': run_start, 'start_time': run_start,
                        'sport': 'running', 'total_timer_time': 1800, 'total_distance': 5000.0})
        self.assertEqual(self.upload(encoder.close()).status_code, 201)
        ride = Activity.objects.get(athlete=self.athlete)
        self.assertEqual((ride.duration_seconds, ride.distance_km, ride.sport_type), (3600, 30.0, 'Ride'))
        self.assertEqual(ride.import_context['lap_starts'], [60])

    def force_upload(self, data, name='ride.fit'):
        return self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile(name, data), 'force': 'true'})

    def test_different_fit_file_with_identical_summary_can_be_imported_anyway(self):
        # Same start, length and sport, different power: a different recording.
        self.assertEqual(self.upload(fit_file()).status_code, 201)
        other = fit_file(avg_power=150, normalized_power=160)
        self.assertEqual(self.upload(other, name='other.fit').json()['status'], 'duplicate')
        self.assertEqual(self.force_upload(other, name='other.fit').status_code, 201)
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 2)

    def test_nearby_fit_rides_are_flagged_and_can_both_be_kept(self):
        self.assertEqual(self.upload(fit_file(total_timer_time=60), name='a.fit').status_code, 201)
        later = fit_file(start=START + timedelta(seconds=90), total_timer_time=60)
        self.assertEqual(self.upload(later, name='b.fit').json()['status'], 'duplicate')
        self.assertEqual(self.force_upload(later, name='b.fit').status_code, 201)
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 2)

    def test_reuploading_the_same_fit_file_is_a_duplicate(self):
        self.assertEqual(self.upload(fit_file()).status_code, 201)
        again = self.upload(fit_file()).json()
        self.assertEqual((again['status'], again['reason']), ('duplicate', 'same_file'))
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 1)

    def test_reuploading_the_same_file_adds_its_power_zones_and_keeps_saved_efforts(self):
        from unittest.mock import patch
        saved = {'power': {'5': {'value': 400, 'offset_seconds': 0}}}
        with patch('training.services.fit_import.calculate_efforts', return_value=saved):
            self.assertEqual(self.upload(fit_file()).status_code, 201)
        zones = {'ftp': 250.0, 'seconds': [60.0, 0, 0, 0, 0, 0]}
        analysed = {'power': {}, 'power_zones': zones, 'aerobic_decoupling': None}
        with patch('training.services.fit_import.calculate_efforts', return_value=analysed):
            self.assertEqual(self.upload(fit_file()).json()['reason'], 'same_file')
        ride = Activity.objects.get(athlete=self.athlete)
        # Its decoupling too, saved before decoupling was: none (no steady hour) is a result.
        self.assertEqual(ride.best_efforts, {**saved, 'power_zones': zones, 'aerobic_decoupling': None})

    def test_records_are_not_kept_in_memory(self):
        from training.services.fit_import import _decode
        encoder = Encoder()
        encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                                         'product': 0, 'serial_number': 1, 'time_created': START})
        for second in range(500):
            encoder.on_mesg(Profile['mesg_num']['RECORD'], {'timestamp': START + timedelta(seconds=second), 'power': 200})
        encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': START, 'start_time': START, 'sport': 'cycling',
                        'total_timer_time': 500})
        kept, errors = _decode(encoder.close())
        self.assertEqual(errors, [])
        self.assertEqual(set(kept), {'file_id_mesgs', 'session_mesgs'})
        self.assertEqual(len(kept['session_mesgs']), 1)

    def test_at_most_three_summary_messages_are_kept(self):
        from training.services.fit_import import _decode
        encoder = Encoder()
        for _ in range(50):
            encoder.on_mesg(Profile['mesg_num']['FILE_ID'], {'type': 'activity', 'manufacturer': 'development',
                                                             'product': 0, 'serial_number': 1, 'time_created': START})
        for sport in ['running'] * 100 + ['cycling'] * 100:
            encoder.on_mesg(Profile['mesg_num']['SESSION'], {'timestamp': START, 'start_time': START, 'sport': sport,
                            'total_timer_time': 60})
        kept, errors = _decode(encoder.close())
        self.assertEqual(errors, [])
        self.assertEqual(len(kept['file_id_mesgs']), 1)
        self.assertEqual([s['sport'] for s in kept['session_mesgs']], ['running', 'cycling'])

    def test_consent_withdrawn_during_import_saves_nothing(self):
        from unittest.mock import patch
        from training.services import fit_import
        real_decode = fit_import._decode

        def decode_then_withdraw(data, **kwargs):
            result = real_decode(data, **kwargs)
            Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
            return result

        with patch.object(fit_import, '_decode', decode_then_withdraw):
            response = self.upload(fit_file())
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Activity.objects.exists())

    def test_another_riders_ride_at_the_same_time_is_not_a_duplicate(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('other', password='pw-12345678'), name='O')
        Activity.objects.create(athlete=other, name='Theirs', started_at=START, duration_seconds=3600)
        self.assertEqual(self.upload(fit_file()).status_code, 201)
        self.assertEqual(Activity.objects.filter(athlete=other).count(), 1)

    def test_workout_file_is_refused(self):
        response = self.upload(fit_file(file_type='workout'))
        self.assertEqual(response.status_code, 422)
        self.assertIn('not a recorded ride', response.json()['detail'])

    def test_garbage_and_wrong_extension_are_refused(self):
        self.assertEqual(self.upload(b'not a fit file at all').status_code, 422)
        self.assertEqual(self.upload(fit_file(), name='ride.gpx').status_code, 400)
        self.assertFalse(Activity.objects.exists())

    def test_damaged_file_with_a_readable_summary_is_refused(self):
        data = bytearray(fit_file())
        data[-1] ^= 0xFF   # break the file CRC; the session is still decodable
        response = self.upload(bytes(data))
        self.assertEqual(response.status_code, 422)
        self.assertIn('damaged', response.json()['detail'])
        self.assertFalse(Activity.objects.exists())

    def test_consent_is_required(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.upload(fit_file()).status_code, 403)
        self.assertFalse(Activity.objects.exists())

    def test_signed_out_upload_is_refused(self):
        self.assertIn(Client().post('/api/fit/upload/', {'file': SimpleUploadedFile('r.fit', fit_file())}).status_code,
                      (401, 403))
        self.assertFalse(Activity.objects.exists())
