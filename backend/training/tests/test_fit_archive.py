"""Ride history import from a zip of FIT files: unpacked safely, imported in batches with the same checks as one
upload, overlapping rides sent to the duplicate review, and a report of what was imported and skipped."""
import io
import zipfile
from datetime import timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.utils import timezone

from training.models import Activity, Athlete, FitArchiveFile, FitArchiveImport, SavedRecording
from training.services import fit_archive
from training.tests.consent import withdrawal

from .test_fit_import import START, fit_file


def zip_of(entries, nested=None):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in entries:
            archive.writestr(name, data)
        if nested:
            archive.writestr('DI_CONNECT/UploadedFiles_0-_Part1.zip', zip_of(nested))
    return buffer.getvalue()


class FitArchiveImportTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('zip-rider', password='pw-12345678')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=250,
                                              health_data_consent_at=timezone.now())
        self.client = Client(); self.client.force_login(self.user)

    def upload(self, data, name='export.zip', **extra):
        return self.client.post('/api/fit/imports/', {'file': SimpleUploadedFile(name, data), **extra})

    def run_all(self, job_id):
        for _ in range(50):
            body = self.client.post(f'/api/fit/imports/{job_id}/continue/').json()['import']
            if body['status'] != 'running':
                return body
        self.fail('import never finished')

    def test_imports_rides_and_reports_every_skip_with_its_reason(self):
        ride = fit_file()
        Activity.objects.create(athlete=self.athlete, name='Strava ride', source='strava', sport_type='Ride',
                                started_at=START + timedelta(days=1, minutes=1), duration_seconds=3600)
        already = fit_file(start=START + timedelta(days=5))
        self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('old.fit', already)})
        data = zip_of([
            ('rides/Morning_ride.fit', ride),
            ('rides/copy/Morning_ride.FIT', ride),                         # the same file twice
            ('rides/Overlap.fit', fit_file(start=START + timedelta(days=1))),   # overlaps the Strava ride
            ('rides/already.fit', already),                                # imported before
            ('rides/workout.fit', fit_file('workout')),                    # not a ride
            ('rides/broken.fit', b'not a fit file'),                       # unreadable
            ('summary.json', b'{}'),                                       # not a FIT file: ignored
        ])
        response = self.upload(data)
        self.assertEqual(response.status_code, 201, response.content)
        started = response.json()['import']
        self.assertEqual((started['status'], started['total'], started['remaining'], started['ignored_entries']),
                         ('running', 6, 5, 1))

        report = self.run_all(started['id'])
        self.assertEqual((report['status'], report['remaining'], report['imported'], report['review'], report['skipped']),
                         ('done', 0, 1, 1, 4))
        outcomes = {(f['name'], f['status']) for f in report['files']}
        self.assertEqual(outcomes, {('Morning_ride.fit', 'imported'), ('Morning_ride.FIT', 'skipped'),
                                    ('Overlap.fit', 'review'), ('already.fit', 'skipped'),
                                    ('workout.fit', 'skipped'), ('broken.fit', 'skipped')})
        reasons = {f['name']: f['reason'] for f in report['files']}
        self.assertIn('earlier in this zip', reasons['Morning_ride.FIT'])
        self.assertIn('already on file', reasons['already.fit'])
        self.assertIn('not a recorded ride', reasons['workout.fit'])
        self.assertIn('damaged or incomplete', reasons['broken.fit'])

        # The overlapping record was imported, so the duplicate review offers the pair to decide.
        review = self.client.get('/api/activities/duplicates/').json()
        names = [{r['name'] for r in pair['rides']} for pair in review['probable']]
        self.assertIn({'Overlap', 'Strava ride'}, names)
        self.assertEqual(self.athlete.activities.filter(source='fit').count(), 3)
        # Handled files don't keep their bytes.
        self.assertFalse(FitArchiveFile.objects.exclude(data=b'').exists())

    def test_batches_resume_where_they_stopped(self):
        rides = [(f'ride{i}.fit', fit_file(start=START + timedelta(days=i))) for i in range(3)]
        job_id = self.upload(zip_of(rides)).json()['import']['id']
        job = FitArchiveImport.objects.get(pk=job_id)
        fit_archive.run_batch(job, seconds=0)   # one file per batch
        self.assertEqual(fit_archive.report(job)['remaining'], 2)
        # A batch already running elsewhere holds the lease: this request imports nothing.
        FitArchiveImport.objects.filter(pk=job_id).update(working_until=timezone.now() + timedelta(minutes=1))
        fit_archive.run_batch(job, seconds=0)
        self.assertEqual(fit_archive.report(job)['remaining'], 2)
        # A lease left by a request that died lapses.
        FitArchiveImport.objects.filter(pk=job_id).update(working_until=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.run_all(job_id)['imported'], 3)

    def test_nested_garmin_zip_is_opened_and_kept_files_saved(self):
        data = zip_of([], nested=[('a.fit', fit_file())])
        job_id = self.upload(data, keep_files='true').json()['import']['id']
        report = self.run_all(job_id)
        self.assertEqual(report['imported'], 1)
        self.assertTrue(SavedRecording.objects.filter(activity__athlete=self.athlete).exists())

    def test_one_import_at_a_time_and_stop_keeps_the_report(self):
        first = self.upload(zip_of([('a.fit', fit_file())])).json()['import']
        second = self.upload(zip_of([('b.fit', fit_file(start=START + timedelta(days=1)))]))
        self.assertEqual(second.status_code, 400)
        self.assertIn('already running', second.json()['detail'])

        stopped = self.client.post(f'/api/fit/imports/{first["id"]}/').json()['import']
        self.assertEqual((stopped['status'], stopped['skipped'], stopped['remaining']), ('stopped', 1, 0))
        self.assertFalse(self.athlete.activities.exists())
        self.assertEqual(self.client.get('/api/fit/imports/').json()['import']['id'], first['id'])
        # A new import replaces the finished report.
        self.assertEqual(self.upload(zip_of([('b.fit', fit_file())])).status_code, 201)
        self.assertEqual(self.athlete.fit_archive_imports.count(), 1)
        self.assertEqual(self.client.delete(f'/api/fit/imports/{first["id"]}/').status_code, 404)

    def test_a_file_stopped_while_importing_is_rolled_back(self):
        job_id = self.upload(zip_of([('a.fit', fit_file())])).json()['import']['id']
        job = FitArchiveImport.objects.get(pk=job_id)
        waiting = job.files.get()                 # this batch picked the file up...
        fit_archive.stop(job)                     # ...and the rider stopped the import meanwhile
        with self.assertRaises(fit_archive._Cancelled):
            fit_archive._import_one(job, self.athlete, waiting)
        self.assertFalse(self.athlete.activities.exists())
        self.assertEqual(fit_archive.report(job)['status'], 'stopped')

    def test_consent_withdrawn_stops_the_import_and_deletes_it(self):
        job_id = self.upload(zip_of([('a.fit', fit_file()), ('b.fit', fit_file(start=START + timedelta(days=1)))])).json()['import']['id']
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        report = self.client.post(f'/api/fit/imports/{job_id}/continue/').json()['import']
        self.assertEqual(report['status'], 'stopped')
        self.assertIn('consent', report['stop_reason'])
        self.assertFalse(self.athlete.activities.exists())

        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=timezone.now())
        self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.assertFalse(FitArchiveImport.objects.filter(athlete=self.athlete).exists())

    def test_consent_is_required_to_start(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.upload(zip_of([('a.fit', fit_file())])).status_code, 403)

    def test_refuses_what_isnt_a_safe_zip_of_fit_files(self):
        self.assertEqual(self.upload(b'PK not really', name='x.zip').json()['detail'],
                         'That file isn’t a zip archive. Choose a .zip of .FIT files.')
        self.assertEqual(self.upload(fit_file(), name='ride.fit').status_code, 400)
        self.assertIn('no .FIT files', self.upload(zip_of([('a.txt', b'x')])).json()['detail'])
        with mock.patch.object(fit_archive, 'MAX_FILES', 2):
            many = zip_of([(f'{i}.fit', b'x') for i in range(3)])
            self.assertIn('more than 2 FIT files', self.upload(many).json()['detail'])
        # A zip bomb: small compressed, huge unpacked. Reading stops at the limit.
        with mock.patch.object(fit_archive, 'MAX_UNPACKED_BYTES', 1024 * 1024):
            bomb = zip_of([('a.fit', b'\0' * (900 * 1024)), ('b.fit', b'\1' * (900 * 1024))])
            self.assertIn('unpacks to more than', self.upload(bomb).json()['detail'])
        with mock.patch.object(fit_archive, 'MAX_FILE_BYTES', 1024):
            report = self.run_all(self.upload(zip_of([('big.fit', b'\0' * 4096), ('a.fit', fit_file())])).json()['import']['id'])
            self.assertIn('larger than 10 MB', report['files'][0]['reason'])
            self.assertEqual(report['imported'], 1)
        self.assertEqual(Activity.objects.filter(athlete=self.athlete).count(), 1)

    def test_damaged_and_oversized_entries_still_count_toward_the_unpacked_limit(self):
        with mock.patch.object(fit_archive, 'MAX_UNPACKED_BYTES', 1024 * 1024), \
                mock.patch.object(fit_archive, 'MAX_FILE_BYTES', 600 * 1024):
            big = zip_of([('a.fit', b'\0' * (700 * 1024)), ('b.fit', b'\1' * (700 * 1024))])
            self.assertIn('unpacks to more than', self.upload(big).json()['detail'])
            nested = zip_of([], nested=[('a.fit', b'\0' * (700 * 1024)), ('b.fit', b'\1' * (700 * 1024))])
            self.assertIn('unpacks to more than', self.upload(nested).json()['detail'])

    def test_too_many_entries_is_refused_before_the_directory_is_loaded(self):
        with mock.patch.object(fit_archive, 'MAX_ENTRIES', 3):
            many = zip_of([(f'{i}.json', b'{}') for i in range(4)])
            with mock.patch.object(fit_archive.zipfile, 'ZipFile', side_effect=AssertionError('opened')):
                self.assertIn('too many files', self.upload(many).json()['detail'])
            nested = zip_of([('a.fit', fit_file())], nested=[(f'{i}.json', b'{}') for i in range(3)])
            self.assertIn('too many files', self.upload(nested).json()['detail'])

    def test_a_corrupt_compressed_entry_is_skipped_not_an_error(self):
        data = bytearray(zip_of([('bad.fit', bytes(range(256)) * 200), ('a.fit', fit_file())]))
        offset = data.index(b'bad.fit') + len('bad.fit') + 5   # inside bad.fit's deflate stream
        data[offset:offset + 40] = b'\xff' * 40
        response = self.upload(bytes(data))
        self.assertEqual(response.status_code, 201, response.content)
        report = self.run_all(response.json()['import']['id'])
        self.assertIn('damaged in the zip', report['files'][0]['reason'])
        self.assertEqual(report['imported'], 1)

    def test_entries_with_unbounded_compression_are_not_opened(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('lzma.fit', fit_file(), compress_type=zipfile.ZIP_LZMA)
            archive.writestr('a.fit', fit_file(start=START + timedelta(days=1)), compress_type=zipfile.ZIP_DEFLATED)
        report = self.run_all(self.upload(buffer.getvalue()).json()['import']['id'])
        self.assertIn('compressed in a way', report['files'][0]['reason'])
        self.assertEqual(report['imported'], 1)

    def test_an_understated_entry_count_is_still_charged(self):
        data = bytearray(zip_of([(f'{i}.json', b'{}') for i in range(4)]))
        end = data.rindex(b'PK\x05\x06')
        data[end + 8:end + 12] = (1).to_bytes(2, 'little') * 2   # the end record claims one entry
        with mock.patch.object(fit_archive, 'MAX_ENTRIES', 3):
            self.assertIn('too many files', self.upload(bytes(data)).json()['detail'])

    def test_a_batch_whose_import_was_deleted_meanwhile_reports_nothing(self):
        job_id = self.upload(zip_of([('a.fit', fit_file())])).json()['import']['id']
        job = FitArchiveImport.objects.get(pk=job_id)
        FitArchiveImport.objects.filter(pk=job_id).delete()
        fit_archive.run_batch(job)
        self.assertIsNone(fit_archive.report(job))
        self.assertEqual(self.client.post(f'/api/fit/imports/{job_id}/continue/').status_code, 404)

    def test_entries_that_fail_their_crc_check_still_count_toward_the_unpacked_limit(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_STORED) as archive:
            for i in range(3):
                archive.writestr(f'{i}.fit', bytes([i]) * (900 * 1024))
        data = bytearray(buffer.getvalue())
        for i in range(3):
            data[data.index(bytes([i]) * 1024, 40)] ^= 0xFF   # inside each file: its CRC no longer matches
        with mock.patch.object(fit_archive, 'MAX_UNPACKED_BYTES', 2560 * 1024):
            self.assertIn('unpacks to more than', self.upload(bytes(data)).json()['detail'])

    def test_entry_names_are_never_used_as_paths(self):
        report = self.run_all(self.upload(zip_of([('../../etc/evil.fit', fit_file())])).json()['import']['id'])
        self.assertEqual(report['files'][0]['name'], 'evil.fit')

    def test_another_rider_cannot_see_or_run_the_import(self):
        job_id = self.upload(zip_of([('a.fit', fit_file())])).json()['import']['id']
        other = get_user_model().objects.create_user('someone-else')
        Athlete.objects.create(user=other, name='Other', health_data_consent_at=timezone.now())
        client = Client(); client.force_login(other)
        self.assertEqual(client.post(f'/api/fit/imports/{job_id}/continue/').status_code, 404)
        self.assertEqual(client.delete(f'/api/fit/imports/{job_id}/').status_code, 404)
        self.assertIsNone(client.get('/api/fit/imports/').json()['import'])
