"""A ride's original FIT file kept privately: offered at import or attached to an existing ride, reused by the
timeline on later visits, downloadable and removable, within a per-rider cap, and gone with the ride."""
import gzip
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.test.client import BOUNDARY, MULTIPART_CONTENT, encode_multipart
from django.utils import timezone

from training.models import Activity, Athlete, SavedRecording
from training.services import saved_recordings
from training.tests.test_fit_import import fit_file
from training.tests.test_interval_analysis import START, recording
from training.tests.consent import withdrawal


class SavedRecordingTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('kept-rider')
        self.client.force_login(self.user)
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=timezone.now())
        self.data = recording((0, {'power': 180}), (5, {'power': 220, 'heart_rate': 141}))
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=100,
                                            source='strava', strava_id=77)

    def url(self, ride=None):
        return f'/api/activities/{(ride or self.ride).pk}/recording/'

    def attach(self, data, ride=None):
        # Django's test client sends PUT as raw bytes, so the multipart body is encoded here.
        body = encode_multipart(BOUNDARY, {'file': SimpleUploadedFile('ride.fit', data)})
        return self.client.put(self.url(ride), body, content_type=MULTIPART_CONTENT)

    def test_a_recording_of_the_ride_is_kept_compressed_downloaded_and_removed(self):
        response = self.attach(self.data)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['saved_recording']['size_bytes'], len(self.data))
        saved = SavedRecording.objects.get(activity=self.ride)
        self.assertEqual(gzip.decompress(bytes(saved.data)), self.data)
        self.assertEqual(self.client.get(f'/api/activities/{self.ride.pk}/').json()['saved_recording']['filename'], 'ride.fit')
        download = self.client.get(self.url())
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.content, self.data)
        self.assertIn('attachment', download['Content-Disposition'])
        # HEAD reads like GET and never stores anything.
        self.assertEqual(self.client.head(self.url()).status_code, 200)
        self.assertEqual(SavedRecording.objects.count(), 1)
        self.assertEqual(self.client.delete(self.url()).json(), {'saved_recording': None})
        self.assertEqual(self.client.get(self.url()).status_code, 404)
        self.assertIsNone(self.client.get(f'/api/activities/{self.ride.pk}/').json()['saved_recording'])

    def test_a_file_of_another_ride_is_refused(self):
        other = Activity.objects.create(athlete=self.athlete, started_at=START + timedelta(hours=3), duration_seconds=100)
        response = self.attach(self.data, ride=other)
        self.assertEqual(response.status_code, 400)
        self.assertIn('isn’t a recording of this ride', response.json()['detail'])
        # Another sport recorded at the same time isn't this ride.
        run = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=100, sport_type='Run')
        self.assertEqual(self.attach(self.data, ride=run).status_code, 400)
        # A ride imported from a FIT file takes only that very file.
        uploaded = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=100,
                                           source='fit', source_file_sha256='0' * 64)
        self.assertEqual(self.attach(self.data, ride=uploaded).status_code, 400)

    def test_the_timeline_reopens_from_the_kept_file_without_an_upload(self):
        self.assertEqual(self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {}).status_code, 400)
        self.attach(self.data)
        timeline = self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {})
        self.assertEqual(timeline.status_code, 200, timeline.content)
        self.assertEqual(timeline.json()['series']['power'][0]['average'], 180)

    def test_keeping_needs_consent_and_fits_the_cap(self):
        with patch.object(saved_recordings, 'MAX_STORED_BYTES', 10):
            self.assertEqual(self.attach(self.data).status_code, 400)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        with self.assertRaises(saved_recordings.RecordingError):
            saved_recordings.keep(self.ride, self.data, 'ride.fit')
        self.assertFalse(SavedRecording.objects.exists())

    def test_the_kept_file_goes_with_the_ride_and_another_rider_cant_reach_it(self):
        self.attach(self.data)
        other = get_user_model().objects.create_user('someone-else')
        Athlete.objects.create(user=other, name='Other', health_data_consent_at=timezone.now())
        self.client.force_login(other)
        self.assertEqual(self.client.get(self.url()).status_code, 404)
        self.client.force_login(self.user)
        # Withdrawing training data consent deletes the rides, and with them the kept files.
        with patch('training.views.account.deauthorize'):
            self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.assertFalse(SavedRecording.objects.exists())

    def test_an_import_can_keep_its_file(self):
        Activity.objects.all().delete()
        data = fit_file()
        response = self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('Morning.fit', data), 'keep_file': 'true'})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['saved_recording']['sha256'], Activity.objects.get().source_file_sha256)
        # Without asking, nothing is kept.
        Activity.objects.all().delete()
        self.client.post('/api/fit/upload/', {'file': SimpleUploadedFile('Morning.fit', data)})
        self.assertFalse(SavedRecording.objects.exists())
