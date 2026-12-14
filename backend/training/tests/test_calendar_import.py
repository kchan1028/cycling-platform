from datetime import date

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from training.models import Activity, Athlete, SavedWorkout, Workout
from training.services.calendar_import import MAX_CALENDAR_BYTES, MAX_CALENDAR_ROWS, CalendarImportError, read_calendar_csv

HEADER = b'scheduled_date,name,workout_type,duration_minutes,notes,target_intensity\n'
ROW = b'2026-12-20,Long ride,Endurance,120,"Easy, seated",0.70\n'


class CalendarCsvTests(SimpleTestCase):
    def test_trainingpeaks_planned_fields_and_original_dates(self):
        data = (
            b'\xef\xbb\xbfWorkoutDay,Title,WorkoutType,PlannedDuration,WorkoutDescription,TimeTotalInHours,IF\r\n'
            b'12/20/2026,Long ride,Bike,1.5,"Warm up.\r\nRide seated.",1.75,0.9\r\n'
            b'2026-12-21,Recovery day,Day Off,,,0,\r\n'
            b'2026-12-22,Unplanned ride,Bike,,,1.25,0.8\r\n'
            b'2026-12-23,Pool,Swim,1,,,\r\n'
            b'2026-12-24,Gym,Strength,0.5,,,\r\n'
        )
        workouts, skipped = read_calendar_csv(data)
        self.assertEqual([line for line, _ in workouts], [2, 4, 7])
        ride, rest, strength = [fields for _, fields in workouts]
        self.assertEqual(ride['scheduled_date'], date(2026, 12, 20))
        self.assertEqual(ride['duration_minutes'], 90)
        self.assertEqual(ride['target_intensity'], .65)
        self.assertEqual(ride['notes'], 'Warm up.\r\nRide seated.')
        self.assertEqual((ride['workout_type'], rest['workout_type'], strength['workout_type']), ('Ride', 'Rest', 'Strength'))
        self.assertEqual(rest['duration_minutes'], 0)
        self.assertEqual([item['row'] for item in skipped], [5, 6])
        self.assertIn('no planned duration', skipped[0]['reason'])

    def test_file_errors_and_limits(self):
        for data, reason in (
            (b'date,title\n', 'CSV columns'),
            (HEADER, 'no workout rows'),
            (HEADER + b'2026-12-20,"unterminated\n', 'could not be read'),
            (b'\xff', 'UTF-8'),
            (b'x' * (MAX_CALENDAR_BYTES + 1), 'larger than 1 MB'),
            (HEADER + ROW * (MAX_CALENDAR_ROWS + 1), '1,000 calendar rows'),
        ):
            with self.subTest(reason=reason), self.assertRaisesRegex(CalendarImportError, reason):
                read_calendar_csv(data)

    def test_row_errors_keep_valid_rows(self):
        workouts, skipped = read_calendar_csv(HEADER + ROW +
            b'2026-02-30,Invalid date,Endurance,60,,\n'
            b'2026-12-21,Invalid duration,Endurance,60.5,,\n'
            b'2026-12-22,Missing columns\n'
            b'2026-12-23,Invalid intensity,Endurance,60,,NaN\n')
        self.assertEqual([line for line, _ in workouts], [2])
        self.assertEqual([item['row'] for item in skipped], [3, 4, 5, 6])
        self.assertEqual(workouts[0][1]['notes'], 'Easy, seated')


class CalendarImportTests(TestCase):
    url = '/api/calendar/import/'

    def setUp(self):
        self.user = get_user_model().objects.create_user('rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client = APIClient()

    def upload(self, data, **extra):
        return self.client.post(self.url, {'file': SimpleUploadedFile('workouts.csv', data), **extra}, format='multipart')

    def test_import_scope_duplicates_and_readable_rows(self):
        other = get_user_model().objects.create_user('other')
        other_athlete = Athlete.objects.create(user=other, name='Other rider')
        Workout.objects.create(athlete=other_athlete, scheduled_date='2026-12-20', name='Long ride',
                               workout_type='Endurance', duration_minutes=120, target_intensity=.7, notes='Easy, seated')
        self.client.force_authenticate(self.user)
        data = HEADER + ROW + b'bad,Missing date,Endurance,60,,\n' + ROW
        reply = self.upload(data, athlete=other_athlete.pk)
        self.assertEqual(reply.status_code, 200, reply.data)
        self.assertEqual(reply.json()['first_date'], '2026-12-20')
        self.assertEqual(reply.data['imported_count'], 1)
        self.assertEqual([row['row'] for row in reply.data['skipped']], [3, 4])
        self.assertIn('identical workout', reply.data['skipped'][1]['reason'])
        saved = Workout.objects.get(athlete=self.athlete)
        self.assertEqual(saved.status, 'planned')
        self.assertIsNone(saved.assigned_by_id)
        self.assertFalse(saved.completion_confirmed)
        self.assertEqual(self.client.get('/api/workouts/').data[0]['id'], saved.pk)
        self.assertEqual(self.upload(data).data['imported_count'], 0)
        self.assertEqual(Workout.objects.count(), 2)
        self.assertFalse(Activity.objects.exists())
        self.assertFalse(SavedWorkout.objects.exists())

    def test_auth_and_no_writes_on_file_error(self):
        self.assertEqual(self.upload(HEADER + ROW).status_code, 403)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.upload(HEADER + ROW + b'"broken').status_code, 400)
        self.assertFalse(Workout.objects.exists())
