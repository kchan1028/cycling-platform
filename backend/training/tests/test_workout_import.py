from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from training.models import Athlete, SavedWorkout, Workout
from training.services.exporters import fit
from training.services.workout_import import MAX_FILE_BYTES, WorkoutImportError, read_workout_file
from training.services.workout_structure import MAX_STEPS, validate_structure

ZWO = b"""<workout_file><name>Morning ride</name><workout>
<Warmup Duration="300" PowerLow="0.4" PowerHigh="0.7" Cadence="90"/>
<SteadyState Duration="600" Power="0.7"/>
<IntervalsT Repeat="3" OnDuration="60" OffDuration="60" OnPower="1.2" OffPower="0.5"/>
<FreeRide Duration="180"/>
<MaxEffort Duration="60"/>
<Ramp Duration="60" PowerLow="0.6" PowerHigh="0.8"/>
<Cooldown Duration="240" PowerLow="0.6" PowerHigh="0.3"/>
</workout></workout_file>"""

COURSE = """[COURSE HEADER]
DESCRIPTION = Power changes
MINUTES {unit}
[END COURSE HEADER]
[COURSE DATA]
0 {start}
1 {start}
1 {middle}
2 {end}
3 {start}
[END COURSE DATA]
"""


class WorkoutFileTests(SimpleTestCase):
    def test_zwo_preserves_all_steps(self):
        result = read_workout_file('ride.ZWO', ZWO)
        self.assertEqual((result['name'], result['duration_minutes'], result['target_intensity'], result['workout_type']),
                         ('Morning ride', 30, .67, 'Endurance'))
        warmup, steady, repeat, free, max_effort, ramp, cooldown = result['structure']['steps']
        self.assertEqual(warmup['cadence'], {'low': 90, 'high': 90})
        self.assertEqual(warmup['kind'], 'warmup')
        self.assertTrue(warmup['ramp'])
        self.assertEqual(steady['target'], {'type': 'power_ftp', 'low': 70, 'high': 70})
        self.assertEqual(repeat['count'], 3)
        self.assertEqual([step['kind'] for step in repeat['steps']], ['work', 'recovery'])
        self.assertEqual(free['target'], {'type': 'none'})
        self.assertEqual(max_effort['label'], 'Max effort')
        self.assertTrue(ramp['ramp'])
        self.assertFalse(cooldown['ramp'])
        self.assertEqual(cooldown['target'], {'type': 'power_ftp', 'low': 30, 'high': 60})

    def test_erg_and_mrc_preserve_steady_ramp_and_step_changes(self):
        for extension, unit, target, values, intensity in (
            ('erg', 'WATTS', 'power_watts', (100, 200, 250), None),
            ('mrc', 'PERCENT', 'power_ftp', (60, 80, 100), .77),
        ):
            with self.subTest(extension=extension):
                start, middle, end = values
                result = read_workout_file(f'ride.{extension}', COURSE.format(
                    unit=unit, start=start, middle=middle, end=end).encode())
                self.assertEqual(result['name'], 'Power changes')
                self.assertEqual(result['duration_minutes'], 3)
                self.assertEqual(result['target_intensity'], intensity)
                steady, rise, fall = result['structure']['steps']
                self.assertEqual(steady['target'], {'type': target, 'low': start, 'high': start})
                self.assertEqual(rise['target'], {'type': target, 'low': middle, 'high': end})
                self.assertEqual(fall['target'], {'type': target, 'low': start, 'high': end})
                self.assertEqual([step['ramp'] for step in (steady, rise, fall)], [False, True, False])

    def test_fit_export_round_trip(self):
        timed = {'type': 'time', 'seconds': 120}
        watts = {'type': 'power_watts', 'low': 220, 'high': 240}
        ftp = {'type': 'power_ftp', 'low': 65, 'high': 75}
        cadence = {'low': 85, 'high': 95}
        structure = validate_structure({'version': 1, 'steps': [
            {'kind': 'warmup', 'label': 'Warm up', 'instruction': 'Ride seated.',
             'duration': timed, 'target': ftp, 'cadence': cadence},
            {'kind': 'repeat', 'count': 3, 'steps': [
                {'kind': 'work', 'duration': {'type': 'distance', 'meters': 500}, 'target': watts},
                {'kind': 'recovery', 'duration': timed, 'target': {'type': 'hr_zone', 'zone': 2}},
            ]},
            {'kind': 'work', 'duration': timed, 'target': {'type': 'power_zone', 'zone': 4}},
            {'kind': 'work', 'duration': timed, 'target': {'type': 'hr_bpm', 'low': 140, 'high': 155}},
            {'kind': 'work', 'duration': timed, 'target': {'type': 'hr_max_pct', 'low': 70, 'high': 80}},
            {'kind': 'cooldown', 'duration': {'type': 'open'}, 'cadence': cadence},
        ]})
        data = fit.render({'name': 'FIT intervals', **structure})
        result = read_workout_file('roundtrip.fit', data)
        self.assertEqual(result['name'], 'FIT intervals')
        self.assertEqual(result['structure'], structure)
        self.assertIsNone(result['duration_minutes'])
        self.assertEqual(result['target_intensity'], .7)
        with self.assertRaises(WorkoutImportError):
            read_workout_file('truncated.fit', data[:-5])

    def test_xml_refuses_document_types_and_invalid_encodings(self):
        xml = '<!DOCTYPE workout_file [<!ENTITY test "Ride">]><workout_file/>'
        for encoding in ('utf-8', 'utf-16'):
            with self.subTest(encoding=encoding), self.assertRaisesRegex(WorkoutImportError, 'document type'):
                read_workout_file('unsafe.zwo', xml.encode(encoding))
        with self.assertRaisesRegex(WorkoutImportError, 'readable ZWO'):
            read_workout_file('bad.zwo', b'<?xml version="1.0" encoding="unknown"?><workout_file/>')

    def test_file_size_and_step_limits(self):
        with self.assertRaisesRegex(WorkoutImportError, 'larger than 1 MB'):
            read_workout_file('large.zwo', b' ' * (MAX_FILE_BYTES + 1))
        steps = b'<IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="1" OffPower=".5"/>' * (
            MAX_STEPS // 3 + 1)
        with self.assertRaisesRegex(WorkoutImportError, 'limited to 200 steps'):
            read_workout_file('many.zwo', b'<workout_file><workout>' + steps + b'</workout></workout_file>')

    def test_invalid_step_refuses_entire_workout(self):
        for bad in (b'<Unsupported Duration="10"/>', b'<SteadyState Duration="10"/>',
                    b'<Ramp Duration="10" PowerLow=".6" PowerHigh="NaN"/>'):
            with self.subTest(bad=bad), self.assertRaises(WorkoutImportError):
                read_workout_file('bad.zwo', ZWO.replace(b'</workout>', bad + b'</workout>'))


class WorkoutImportEndpointTests(TestCase):
    url = '/api/saved-workouts/import/'

    def setUp(self):
        self.user = get_user_model().objects.create_user('rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client = APIClient()

    def test_partial_batch_saves_only_readable_files_to_my_library(self):
        other = get_user_model().objects.create_user('other')
        other_athlete = Athlete.objects.create(user=other, name='Other rider')
        self.client.force_authenticate(self.user)
        result = self.client.post(self.url, {
            'athlete': other_athlete.pk,
            'files': [SimpleUploadedFile('ride.zwo', ZWO), SimpleUploadedFile('broken.zwo', b'<broken'),
                      SimpleUploadedFile('large.zwo', b' ' * (MAX_FILE_BYTES + 1)),
                      SimpleUploadedFile('watts.erg', COURSE.format(unit='WATTS', start=150, middle=180,
                                                                   end=200).encode())],
        }, format='multipart')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual([item['name'] for item in result.data['imported']], ['Morning ride', 'Power changes'])
        self.assertEqual([item['file'] for item in result.data['skipped']], ['broken.zwo', 'large.zwo'])
        self.assertIn('readable ZWO', result.data['skipped'][0]['reason'])
        self.assertIn('larger than 1 MB', result.data['skipped'][1]['reason'])
        self.assertEqual(SavedWorkout.objects.filter(athlete=self.athlete).count(), 2)
        self.assertFalse(Workout.objects.exists())
        self.assertEqual(self.client.get('/api/workout-library/').data, result.data['imported'])
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get('/api/workout-library/').data, [])

    def test_requires_authentication(self):
        result = self.client.post(self.url, {'files': [SimpleUploadedFile('ride.zwo', ZWO)]}, format='multipart')
        self.assertEqual(result.status_code, 403)
        self.assertFalse(SavedWorkout.objects.exists())

    def test_requires_at_least_one_file(self):
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post(self.url, {}, format='multipart').status_code, 400)
        self.assertFalse(SavedWorkout.objects.exists())
