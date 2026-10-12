"""Structured workouts: normalization, FIT/ZWO/ERG export, ownership and the public FIT endpoint."""
import io, json, zipfile
from datetime import date
from django.contrib.auth import get_user_model
from django.test import TestCase, Client
from garmin_fit_sdk import Decoder, Stream
from training.models import Athlete, Workout, WorkoutTemplateGroup, WorkoutTemplateGroupItem
from training.services.workout_structure import from_notes, normalize_workout, validate_structure, summary, StructureError
from training.services.exporters import EXPORTERS, fit

CLASSIC = {'version': 1, 'steps': [
    {'kind': 'warmup', 'label': 'Warmup', 'duration': {'type': 'time', 'seconds': 600}, 'target': {'type': 'power_ftp', 'low': 50, 'high': 65}},
    {'kind': 'repeat', 'count': 4, 'steps': [
        {'kind': 'work', 'label': 'Work', 'instruction': 'Seated', 'duration': {'type': 'time', 'seconds': 300}, 'target': {'type': 'power_ftp', 'low': 105, 'high': 110}, 'cadence': {'low': 90, 'high': 100}},
        {'kind': 'recovery', 'label': 'Rec', 'duration': {'type': 'time', 'seconds': 180}, 'target': {'type': 'power_ftp', 'low': 50, 'high': 60}}]},
    {'kind': 'cooldown', 'label': 'Cool', 'duration': {'type': 'open'}, 'target': {'type': 'power_ftp', 'low': 0, 'high': 60}},
]}


def decode(data):
    messages, errors = Decoder(Stream.from_byte_array(bytearray(data))).read()
    return messages, errors


class WorkoutExportTests(TestCase):
    def setUp(self):
        U = get_user_model()
        self.u1 = U.objects.create_user('a1', password='pw-12345678')
        self.u2 = U.objects.create_user('a2', password='pw-12345678')
        self.a1 = Athlete.objects.create(user=self.u1, name='A1')
        self.a2 = Athlete.objects.create(user=self.u2, name='A2')
        self.w = Workout.objects.create(athlete=self.a1, scheduled_date=date(2026, 9, 28), name='VO2', workout_type='VO2',
                                        structure=validate_structure(CLASSIC))
        self.c1 = Client(); self.c1.force_login(self.u1)
        self.c2 = Client(); self.c2.force_login(self.u2)

    def test_notes_parser_strict(self):
        s, bad = from_notes('10 min warmup 50-65%\n4x: 5 min 105-110% / 3 min easy 55%\n10 min cooldown <60%')
        self.assertFalse(bad)
        self.assertEqual(s['steps'][1]['kind'], 'repeat')
        self.assertEqual(s['steps'][2]['target'], {'type': 'power_ftp', 'low': 0, 'high': 60.0})
        for ambiguous in ['Target 88-92% FTP', '2 sets of 10x [30s @ 125% / 15s rest]', 'Include 3x10m tempo efforts']:
            self.assertIsNone(from_notes(ambiguous)[0], ambiguous)
        s, _ = from_notes('5x: 1 min under 95% / 1 min over 105%')
        self.assertEqual([c['kind'] for c in s['steps'][0]['steps']], ['work', 'work'])

    def test_validation_rejects_bad(self):
        with self.assertRaises(StructureError):
            validate_structure({'version': 1, 'steps': [{'kind': 'work', 'duration': {'type': 'time', 'seconds': 0}}]})
        with self.assertRaises(StructureError):
            validate_structure({'version': 1, 'steps': [{'kind': 'repeat', 'count': 2, 'steps': [{'kind': 'repeat', 'count': 2, 'steps': []}]}]})

    def test_summary(self):
        minutes, intensity = summary(validate_structure({'version': 1, 'steps': [CLASSIC['steps'][0], CLASSIC['steps'][1]]}))
        self.assertEqual(minutes, 42)
        self.assertIsNotNone(intensity)

    def test_fit_roundtrip(self):
        workout = normalize_workout(self.w)['workout']
        data = fit.render(workout)
        messages, errors = decode(data)
        self.assertFalse(errors, errors)
        self.assertEqual(messages['file_id_mesgs'][0]['type'], 'workout')
        self.assertEqual(messages['workout_mesgs'][0]['num_valid_steps'], 5)
        self.assertEqual(messages['workout_mesgs'][0]['sport'], 'cycling')
        steps = messages['workout_step_mesgs']
        self.assertEqual(len(steps), 5)
        work = steps[1]
        self.assertEqual(work['intensity'], 'active')
        self.assertEqual(work['duration_type'], 'time')
        self.assertEqual(work['target_type'], 'power')
        self.assertEqual(work['custom_target_power_low'] if 'custom_target_power_low' in work else work['custom_target_value_low'], 105)
        rep = steps[3]
        self.assertEqual(rep['duration_type'], 'repeat_until_steps_cmplt')
        self.assertEqual(rep.get('duration_step', rep.get('duration_value')), 1)
        self.assertEqual(rep.get('repeat_steps', rep.get('target_value')), 4)
        self.assertEqual(steps[4]['duration_type'], 'open')

    def test_trainer_exporters(self):
        workout = normalize_workout(self.w)['workout']
        codes = {i['code'] for i in EXPORTERS['erg'].check(workout, self.a1)}
        self.assertIn('ftp_required', codes)         # unconfirmed FTP
        self.assertIn('unsupported_duration', codes)  # open cooldown
        timed = validate_structure({'version': 1, 'steps': CLASSIC['steps'][:2]})
        workout2 = {'name': 'x', 'description': '', 'sport': 'cycling', 'scheduled_date': None, **timed}
        self.assertFalse([i for i in EXPORTERS['zwo'].check(workout2, self.a1) if i['severity'] == 'blocking'])
        self.assertIn(b'IntervalsT', EXPORTERS['zwo'].render(workout2, self.a1))
        self.a1.performance_data_confirmed = True; self.a1.ftp = 250
        self.assertIn(b'FTP = 250', EXPORTERS['erg'].render(workout2, self.a1))

    def test_export_ownership(self):
        self.assertEqual(self.c1.get(f'/api/export-workout/{self.w.id}/?file=fit').status_code, 200)
        self.assertEqual(self.c2.get(f'/api/export-workout/{self.w.id}/?file=fit').status_code, 404)
        self.assertEqual(self.c2.get(f'/api/workouts/{self.w.id}/device/').status_code, 404)
        self.assertEqual(Client().get(f'/api/workouts/{self.w.id}/device/').status_code, 403)
        draft = Workout.objects.create(athlete=self.a1, scheduled_date=date(2026, 9, 29), name='D', workout_type='VO2', is_draft=True, structure=self.w.structure)
        self.assertEqual(self.c1.get(f'/api/export-workout/{draft.id}/?file=fit').status_code, 404)
        r = self.c1.get('/api/workouts/export-fit/?start=2026-09-28&end=2026-10-04')
        self.assertEqual(r.status_code, 200)
        names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
        self.assertEqual(len([n for n in names if n.endswith('.fit')]), 1, names)
        self.assertEqual(self.c2.get('/api/workouts/export-fit/?start=2026-09-28&end=2026-10-04').status_code, 422)

    def test_needs_structure(self):
        legacy = Workout.objects.create(athlete=self.a1, scheduled_date=date(2026, 9, 30), name='Old', workout_type='Threshold', notes='Alternating 95% and 105% FTP')
        r = self.c1.get(f'/api/workouts/{legacy.id}/device/').json()
        self.assertEqual(r['status'], 'needs_details')
        self.assertEqual(self.c1.get(f'/api/export-workout/{legacy.id}/?file=fit').status_code, 422)

    def test_plan_export_access(self):
        g = WorkoutTemplateGroup.objects.create(key='private-a1', name='Mine', created_by=self.a1)
        WorkoutTemplateGroupItem.objects.create(group=g, day_offset=8, title='Thr', workout_type='Threshold', structure=self.w.structure)
        r = self.c1.get(f'/api/training-plans/{g.id}/export-fit/')
        self.assertEqual(r.status_code, 200)
        self.assertIn('week-02-tue', zipfile.ZipFile(io.BytesIO(r.content)).namelist()[0])
        self.assertEqual(self.c2.get(f'/api/training-plans/{g.id}/export-fit/').status_code, 404)

    def test_structure_write_and_summary(self):
        r = self.c1.patch(f'/api/workouts/{self.w.id}/', data=json.dumps({'structure': {'version': 1, 'steps': [CLASSIC['steps'][0]]}}), content_type='application/json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['duration_minutes'], 10)
        bad = self.c1.patch(f'/api/workouts/{self.w.id}/', data=json.dumps({'structure': {'version': 2}}), content_type='application/json')
        self.assertEqual(bad.status_code, 400)

    def test_public_endpoint(self):
        anon = Client(enforce_csrf_checks=True)
        r = anon.post('/api/public/fit-workout/', data=json.dumps({'name': 'Test', 'structure': CLASSIC}), content_type='application/json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertFalse(decode(r.content)[1])
        p = anon.post('/api/public/fit-workout/', data=json.dumps({'name': 'Test', 'structure': CLASSIC, 'preview': True}), content_type='application/json')
        self.assertEqual(len(p.json()['steps']), 5)
        self.assertEqual(anon.post('/api/public/fit-workout/', data=json.dumps({'structure': {'version': 1, 'steps': []}}), content_type='application/json').status_code, 400)
