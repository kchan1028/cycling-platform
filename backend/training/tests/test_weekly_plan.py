"""Weekly planner: metrics -> state -> plan -> structured workouts -> export,
plus editing, planned vs completed, Strava import and access control."""
import json
from datetime import date, datetime, time, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command
from django.test import Client, TestCase
from django.utils import timezone
from garmin_fit_sdk import Decoder, Stream

from training.models import Activity, Athlete, TrainingWeek, Workout
from training.services.coaching import planner, sessions as lib
from training.services.coaching.persist import ImportRefused, import_strava, match_completed
from training.services.coaching.state import build_state
from training.services.coaching.types import ActivityRecord, Zones
from training.services.exporters import fit
from training.services.strava import purge_strava_data
from training.services.workout_structure import estimated_seconds, normalize_workout, summary, validate_structure

WEEK = date(2026, 10, 5)   # a Monday
HR = [[0, 132], [133, 164], [165, 181], [182, 197], [198, None]]
STALE = Zones(ftp=275, ftp_is_estimated=False, hr_zones=HR)
PREFS = {'rest_days': [0], 'ride_days': [1, 2, 3, 4, 5, 6], 'strength_per_week': 2}
# PREFS as the API saves them, with this week's optional inputs left unset.
SAVED_PREFS = {**PREFS, 'focus': 'auto', 'hours': None, 'long_day': None, 'ftp_test': False}


def ride(day, minutes, name='Ride', sport='Ride', **kw):
    kw.setdefault('elevation_m', 200)
    return ActivityRecord(id=None, strava_id=None, name=name, sport_type=sport,
                          started_at=datetime.combine(day, time(9)), moving_seconds=minutes * 60,
                          distance_m=minutes * 450, **kw)


def d(offset):
    return WEEK + timedelta(days=offset)


def rebuilding():
    """Shaped like the athlete this was built for: a big trainer block, a
    near-zero gap, then weekend-only rides that were all hard."""
    acts = []
    for day in range(-56, -49):                      # Aug 10-16: ~11 h of trainer rides
        acts.append(ride(d(day), 95, sport='VirtualRide', avg_watts=125, avg_cadence=63))
    for day in (-52, -55, -48, -43):
        acts.append(ride(d(day), 60, name='Morning Weight Training', sport='WeightTraining', elevation_m=0))
    for day in (-49, -46, -45, -44):                 # Aug 17-23: ~7.5 h
        acts.append(ride(d(day), 112, sport='VirtualRide', avg_watts=130, description='60s VO2Max' if day == -44 else ''))
    acts.append(ride(d(-36), 60, sport='VirtualRide', avg_watts=75))                     # Aug 30: 1 h
    acts.append(ride(d(-35), 95, sport='VirtualRide', avg_watts=120))                    # Aug 31: 1.6 h
    acts.append(ride(d(-16), 238, name='First ride after eye surgery', relative_effort=381, avg_hr=164,
                     avg_watts=131, elevation_m=1195, avg_cadence=62))
    acts.append(ride(d(-15), 124, relative_effort=91, avg_hr=145, avg_watts=121, avg_cadence=61))
    acts.append(ride(d(-9), 99, name='Unstructured Interval', relative_effort=136, avg_hr=160, avg_watts=150,
                     avg_cadence=58, power_bests={'5min': 266, '20min': 194}))
    acts.append(ride(d(-2), 155, name='Group ride', relative_effort=226, avg_hr=162, avg_watts=121, elevation_m=412,
                     avg_cadence=62, power_bests={'5min': 276, '20min': 183}))
    acts.append(ride(d(-1), 175, name='Group ride', relative_effort=392, avg_hr=173, avg_watts=141, elevation_m=1139,
                     avg_cadence=70, power_bests={'5min': 244, '20min': 222}))
    return acts


def steady(weeks=8, hard=True):
    """Four riding days every week, one tempo session, current FTP."""
    acts = []
    for week in range(1, weeks + 1):
        base = -7 * week
        acts += [ride(d(base + 1), 60, relative_effort=40, avg_hr=140, avg_watts=170, avg_cadence=88),
                 ride(d(base + 3), 75, name='Tempo 2x12' if hard else 'Ride', relative_effort=90, avg_hr=158,
                      avg_watts=210, avg_cadence=88, power_bests={'5min': 320, '20min': 262}),
                 ride(d(base + 5), 150, relative_effort=110, avg_hr=145, avg_watts=180, avg_cadence=86),
                 ride(d(base + 6), 90, relative_effort=60, avg_hr=138, avg_watts=165, avg_cadence=87)]
    return acts


def plan_for(acts, zones=STALE, prefs=None):
    return planner.build_plan(build_state(acts, zones, WEEK), prefs or {})


def by_day(plan, kind='ride'):
    return {s.day.weekday(): s for s in plan.sessions if (s.session_type == 'strength') == (kind == 'strength')}


def targets(structure):
    for step in structure['steps']:
        for child in step['steps'] if step['kind'] == 'repeat' else [step]:
            yield child['target']


class PlanGenerationTests(TestCase):
    def test_rebuild_week_with_rider_preferences(self):
        plan = plan_for(rebuilding(), prefs=PREFS)
        rides = by_day(plan)
        self.assertEqual(plan.objective, 'rebuild_consistency')
        self.assertEqual(rides[0].session_type, 'rest')
        self.assertEqual({d for d, s in rides.items() if s.session_type != 'rest'}, {1, 2, 3, 4, 5, 6})
        self.assertEqual(rides[5].session_type, 'long_controlled')
        self.assertTrue(rides[5].hard)
        self.assertEqual([s for s in rides.values() if s.hard], [rides[5]])
        self.assertEqual((rides[2].session_type, rides[4].session_type), ('recovery', 'recovery'))
        self.assertEqual(rides[3].session_type, 'endurance_cadence')    # median cadence < 75 rpm
        self.assertEqual(rides[6].session_type, 'endurance')
        self.assertEqual(set(by_day(plan, 'strength')), {1, 3})
        # Progresses from last week (~5.5 h) without a spike.
        total = sum(s.duration_minutes for s in rides.values())
        self.assertLessEqual(total, 1.15 * plan.state.facts['last7_hours'] * 60)
        self.assertLessEqual(rides[5].duration_minutes, plan.state.facts['longest14_minutes'])
        for session in plan.sessions:
            self.assertTrue(session.why, session.title)

    def test_every_session_has_a_valid_structure_matching_its_duration(self):
        for plan in (plan_for(rebuilding(), prefs=PREFS), plan_for(steady(), Zones(ftp=280, hr_zones=HR))):
            for session in plan.sessions:
                if session.session_type in ('rest', 'strength'):
                    self.assertIsNone(session.structure)
                    continue
                self.assertEqual(validate_structure(session.structure), session.structure)
                self.assertEqual(estimated_seconds(session.structure), session.duration_minutes * 60, session.title)

    def test_stale_ftp_uses_heart_rate_targets(self):
        plan = plan_for(rebuilding(), prefs=PREFS)
        self.assertEqual(plan.state.ftp_status, 'possibly_stale')
        self.assertEqual(plan.state.target_mode, 'hr')
        for session in plan.sessions:
            for target in targets(session.structure) if session.structure else []:
                self.assertNotEqual(target['type'], 'power_ftp')
        self.assertIn('out of date', by_day(plan)[1].guidance['power'])

    def test_current_ftp_uses_percentage_targets(self):
        plan = plan_for(steady(), Zones(ftp=280, hr_zones=HR))
        self.assertEqual(plan.state.ftp_status, 'current')
        self.assertEqual(plan.objective, 'progressive_overload')
        hard_mid = [s for s in plan.sessions if s.session_type == 'threshold']
        self.assertEqual(len(hard_mid), 1)
        work = [t for t in targets(hard_mid[0].structure) if t['type'] == 'power_ftp' and t['low'] >= 90]
        self.assertTrue(work)
        self.assertEqual((work[0]['low'], work[0]['high']), (95, 100))

    def test_ftp_percentage_calculations(self):
        ctx = {'mode': 'power', 'hr_zones': HR, 'ftp': 250}
        self.assertEqual((lib.intensity('endurance', ctx).low, lib.intensity('endurance', ctx).high), (60, 70))
        self.assertEqual((lib.intensity('endurance', ctx, -1).low, lib.intensity('endurance', ctx, -1).high), (55, 65))
        easy = lib.intensity('easy', ctx, -1)
        self.assertEqual((easy.low, easy.high), (0, 50))            # "below X" only moves its top
        structure, *_ = lib.build('threshold', {}, ctx)
        minutes, intensity = summary(structure)
        self.assertEqual(minutes, 15 + 2 * (12 + 6) + 10)
        self.assertTrue(0.5 < intensity < 1.0)
        hr = {'mode': 'hr', 'hr_zones': HR}
        self.assertEqual(lib.hr_range('endurance', HR), (133, 150))
        self.assertEqual(lib.intensity('vo2', hr).mode, 'rpe')      # HR lags short efforts

    def test_interval_repetition_and_duration(self):
        ctx = {'mode': 'power', 'hr_zones': HR, 'ftp': 250}
        structure, title, _, line, params = lib.build('vo2', {'reps': 6}, ctx)
        repeat = [s for s in structure['steps'] if s['kind'] == 'repeat'][0]
        self.assertEqual(repeat['count'], 6)
        self.assertEqual(title, 'VO2max 6 × 3 min')
        self.assertIn('6 × 3 min', line)
        self.assertEqual(estimated_seconds(structure), (15 + 6 * 6 + 10) * 60)
        cadence, *_ = lib.build('endurance_cadence', {'duration_min': 45, 'reps': 9}, ctx)
        self.assertEqual(estimated_seconds(cadence), 45 * 60)     # reps reduced to fit
        recovery, *_ = lib.build('recovery', {'duration_min': 30, 'spin_ups': 3}, ctx)
        self.assertEqual(estimated_seconds(recovery), 30 * 60)

    def test_missing_ftp(self):
        plan = plan_for(rebuilding(), Zones(hr_zones=HR), PREFS)
        self.assertEqual(plan.state.ftp_status, 'missing')
        self.assertEqual(plan.state.target_mode, 'hr')
        self.assertTrue(any('No FTP' in gap for gap in plan.state.data_gaps))
        self.assertEqual(by_day(plan)[1].guidance['power'], 'No FTP set: add it in Profile')

    def test_missing_heart_rate(self):
        no_hr = [ride(a.day, a.moving_seconds // 60, name=a.name, avg_watts=a.avg_watts, power_bests=a.power_bests)
                 for a in rebuilding() if a.is_ride]
        plan = plan_for(no_hr, Zones(ftp=275), PREFS)
        self.assertEqual(plan.state.target_mode, 'rpe')      # stale FTP and no HR zones
        self.assertTrue(any('heart-rate zones' in gap for gap in plan.state.data_gaps))
        for session in plan.sessions:
            for target in targets(session.structure) if session.structure else []:
                self.assertEqual(target['type'], 'none')
            if session.structure:
                self.assertTrue(session.guidance['rpe'])

    def test_incomplete_and_absent_strava_data(self):
        sparse = [ride(d(-3), 60, elevation_m=None), ride(d(-10), 45, elevation_m=None)]
        plan = plan_for(sparse, Zones())
        self.assertEqual(plan.state.ftp_status, 'missing')
        self.assertTrue(plan.sessions)
        empty = plan_for([], Zones())
        self.assertEqual(empty.objective, 'aerobic_base')
        self.assertEqual(empty.target_minutes, planner.NO_DATA_MINUTES)
        self.assertTrue(any('No rides' in gap for gap in empty.state.data_gaps))
        self.assertFalse([s for s in empty.sessions if s.hard])

    def test_recovery_week_after_a_spike(self):
        acts = steady()
        acts += [ride(d(-7 + day), 150, name='Hard group ride', relative_effort=330, avg_hr=170) for day in (0, 2, 4)]
        plan = plan_for(acts, Zones(ftp=280, hr_zones=HR))
        self.assertEqual(plan.objective, 'recovery')
        self.assertFalse([s for s in plan.sessions if s.hard])
        self.assertLess(sum(s.duration_minutes for s in plan.sessions), plan.state.facts['last7_hours'] * 60 * 0.7)

    def test_low_recent_volume_progresses_gently(self):
        acts = [ride(d(-7 * w + 5), 60, relative_effort=40) for w in range(1, 9)]
        plan = plan_for(acts, Zones(ftp=250, hr_zones=HR))
        total = sum(s.duration_minutes for s in plan.sessions if s.session_type != 'strength')
        self.assertLessEqual(plan.target_minutes, 75)
        self.assertLessEqual(total, 90)
        self.assertNotEqual(plan.load_checks[0].status, 'spike')

    def test_excessive_increase_is_flagged(self):
        plan = plan_for(rebuilding(), prefs=PREFS)
        long = by_day(plan)[5]
        long.duration_minutes = 330
        for session in plan.sessions:
            if session.session_type == 'endurance':
                session.duration_minutes = 180
        checks = {c.label: c for c in planner.load_checks(plan.sessions, plan.state)}
        self.assertEqual(checks['Cycling time'].status, 'spike')
        self.assertEqual(checks['Long ride'].status, 'spike')

    def test_observations_describe_without_diagnosing(self):
        state = build_state(rebuilding(), STALE, WEEK)
        text = ' '.join(o.detail for o in state.observations)
        self.assertIn('not a diagnosis', text)
        self.assertIn("'surgery'", text)
        for word in ('dehydrat', 'overtrain', 'you are sick', 'illness is'):
            self.assertNotIn(word, text.lower())

    def test_strength_levels_and_head_up_variant(self):
        restart = lib.strength_session({'variant': 'A', 'level': 'restart'})
        self.assertEqual({e['sets'] for e in restart['exercises']}, {2})
        self.assertIn('Dumbbell Romanian deadlift', [e['name'] for e in restart['exercises']])
        upright = lib.strength_session({'variant': 'B', 'level': 'intro', 'no_head_down': True})
        names = [e['name'] for e in upright['exercises']]
        self.assertNotIn('Single-leg Romanian deadlift', names)
        self.assertIn('Incline push-up (hands on a bench)', names)
        self.assertIn('no breath-holding', upright['notes'])

    def test_review_overrides_a_session(self):
        plan = plan_for(rebuilding(), prefs=PREFS)
        reviewed = planner.apply_review(plan, {'sessions': {d(6).isoformat(): {
            'session_type': 'endurance', 'params': {'duration_min': 75}, 'why': 'Coach: a little longer, still easy.'}},
            'coach_notes': {'watch': ['Custom note']}})
        sunday = by_day(reviewed)[6]
        self.assertEqual((sunday.duration_minutes, sunday.why), (75, 'Coach: a little longer, still easy.'))
        self.assertEqual(reviewed.coach_notes['watch'], ['Custom note'])
        strength = planner.apply_review(reviewed, {'sessions': {d(1).isoformat(): {
            'kind': 'strength', 'params': {'level': 'intro', 'no_head_down': True}}}})
        tuesday = by_day(strength, 'strength')[1]
        self.assertTrue(tuesday.why)                      # kept from the original session
        self.assertIn('Glute bridge (dumbbell on hips)', [e['name'] for e in tuesday.params['exercises']])
        self.assertEqual(by_day(strength)[1].session_type, 'endurance')   # the ride that day is untouched


class WeekApiTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user('kc@example.com', email='kc@example.com', password='x')
        self.athlete = Athlete.objects.create(user=self.user, name='KC', training_zones={
            'source': 'strava', 'ftp': 275, 'ftp_is_estimated': False, 'hr_zones': HR})
        for a in rebuilding():
            Activity.objects.create(athlete=self.athlete, name=a.name, sport_type=a.sport_type,
                                    started_at=timezone.make_aware(a.started_at), duration_seconds=a.moving_seconds,
                                    distance_km=a.distance_m / 1000, avg_power=a.avg_watts, avg_hr=a.avg_hr,
                                    avg_cadence=a.avg_cadence, relative_effort=a.relative_effort,
                                    elevation_m=a.elevation_m, power_bests=a.power_bests or None, description=a.description)
        self.client.force_login(self.user)
        self.other = User.objects.create_user('other@example.com', email='other@example.com', password='x')
        Athlete.objects.create(user=self.other, name='Other')

    def generate(self):
        response = self.client.post('/api/training-week/generate/', {'start': WEEK.isoformat(), 'preferences': PREFS},
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()['week']

    def session(self, week, weekday, kind='ride'):
        day = week['days'][weekday]
        return [s for s in day['sessions'] if (s['workout_type'] == 'Strength') == (kind == 'strength')][0]

    def adjust(self, session_id, action, value=None, client=None):
        return (client or self.client).post(f'/api/training-week/sessions/{session_id}/', {'action': action, 'value': value},
                                            content_type='application/json')

    def test_generate_and_read_week(self):
        week = self.generate()
        self.assertEqual(week['week_start'], WEEK.isoformat())
        self.assertEqual(week['totals']['hard_sessions'], 1)
        self.assertEqual(week['totals']['ride_days'], 6)
        self.assertEqual(week['totals']['strength_sessions'], 2)
        self.assertEqual(week['totals']['long_ride']['date'], d(5).isoformat())
        self.assertEqual(self.session(week, 0)['status'], 'rest')
        self.assertTrue(self.session(week, 1, 'strength')['exercises'])
        self.assertIn('strava', {item['source'] for item in week['analysis']['snapshot']['last_7_days']})
        again = self.client.get('/api/training-week/', {'start': d(3).isoformat()}).json()
        self.assertEqual(again['week']['id'], week['id'])
        self.assertEqual(again['preferences'], SAVED_PREFS)
        # Regenerating replaces the planned sessions instead of duplicating them.
        count = Workout.objects.filter(training_week_id=week['id']).count()
        self.generate()
        self.assertEqual(Workout.objects.filter(training_week_id=week['id']).count(), count)

    def test_rejects_bad_preferences(self):
        response = self.client.post('/api/training-week/generate/', {'preferences': {'rest_days': [7], 'ride_days': [0, 1]}},
                                    content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_editing_regenerates_the_structure_and_export(self):
        week = self.generate()
        thursday = self.session(week, 3)
        week = self.adjust(thursday['id'], 'reps', -2).json()['week']
        edited = self.session(week, 3)
        self.assertTrue(edited['edited'])
        self.assertEqual(edited['params']['reps'], thursday['params']['reps'] - 2)
        self.assertEqual(edited['original']['title'], thursday['title'])

        tuesday = self.session(week, 1)
        week = self.adjust(tuesday['id'], 'duration', 75).json()['week']
        self.assertEqual(self.session(week, 1)['duration_minutes'], 75)
        week = self.adjust(tuesday['id'], 'intensity', -1).json()['week']
        self.assertEqual(self.session(week, 1)['params']['intensity'], -1)
        week = self.adjust(tuesday['id'], 'replace', 'tempo').json()['week']
        replaced = self.session(week, 1)
        self.assertEqual((replaced['session_type'], replaced['workout_type']), ('tempo', 'Tempo'))
        self.assertTrue(replaced['hard'])
        self.assertEqual(self.adjust(tuesday['id'], 'duration', 90).status_code, 400)   # intervals: change reps

        workout = Workout.objects.get(id=tuesday['id'])
        messages, errors = Decoder(Stream.from_byte_array(bytearray(fit.render(normalize_workout(workout)['workout'])))).read()
        self.assertFalse(errors)
        repeat = [s for s in messages['workout_step_mesgs'] if s['duration_type'] == 'repeat_until_steps_cmplt']
        self.assertEqual(repeat[0].get('repeat_steps', repeat[0].get('target_value')), 2)
        self.assertEqual(messages['workout_step_mesgs'][1]['target_type'], 'heart_rate')

        friday = self.session(week, 4)
        week = self.adjust(friday['id'], 'move', d(2).isoformat()).json()['week']
        self.assertEqual(len([s for s in week['days'][2]['sessions'] if s['workout_type'] != 'Strength']), 2)
        self.assertEqual(self.adjust(friday['id'], 'move', d(9).isoformat()).status_code, 400)
        week = self.adjust(friday['id'], 'rest').json()['week']
        self.assertEqual([s['status'] for s in week['days'][2]['sessions'] if s['id'] == friday['id']], ['rest'])
        self.adjust(friday['id'], 'delete')
        self.assertFalse(Workout.objects.filter(id=friday['id']).exists())

    def test_garmin_fit_download_for_a_generated_session(self):
        week = self.generate()
        saturday = self.session(week, 5)
        self.assertTrue(saturday['exportable'])
        response = self.client.get(f"/api/export-workout/{saturday['id']}/", {'file': 'fit'})
        self.assertEqual(response.status_code, 200)
        messages, errors = Decoder(Stream.from_byte_array(bytearray(b''.join(response)))).read()
        self.assertFalse(errors)
        self.assertEqual(messages['file_id_mesgs'][0]['type'], 'workout')
        self.assertEqual(len(messages['workout_step_mesgs']), 3)
        self.assertFalse(self.session(week, 1, 'strength')['exportable'])

    def test_planned_vs_completed(self):
        week = self.generate()
        Activity.objects.create(athlete=self.athlete, name='Tuesday ride', sport_type='Ride', strava_id=99,
                                started_at=timezone.make_aware(datetime.combine(d(1), time(18))), duration_seconds=3500,
                                avg_hr=146)
        match_completed(TrainingWeek.objects.get(id=week['id']))
        week = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week']
        tuesday = self.session(week, 1)
        self.assertEqual(tuesday['status'], 'completed')
        self.assertEqual(tuesday['completed']['minutes'], 58)
        self.assertEqual(tuesday['completed']['difference_minutes'], -2)
        self.assertEqual(week['totals']['completed'], 1)

    def test_other_athletes_cannot_see_or_edit(self):
        week = self.generate()
        other = Client()
        other.force_login(self.other)
        self.assertIsNone(other.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week'])
        self.assertEqual(self.adjust(self.session(week, 1)['id'], 'delete', client=other).status_code, 404)
        self.assertEqual(other.post('/api/training-week/generate/', {}, content_type='application/json').status_code, 400)
        # Plan fields can't be written through the generic workout API.
        tuesday = self.session(week, 1)
        self.client.patch(f"/api/workouts/{tuesday['id']}/", {'plan': {'session_type': 'vo2'}, 'training_week': None},
                          content_type='application/json')
        workout = Workout.objects.get(id=tuesday['id'])
        self.assertEqual(workout.plan['session_type'], 'endurance')
        self.assertIsNotNone(workout.training_week_id)


class StravaImportTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('kc@example.com', email='kc@example.com')
        self.athlete = Athlete.objects.create(user=user, name='KC', health_data_consent_at=timezone.now())
        other = get_user_model().objects.create_user('o@example.com', email='o@example.com')
        self.other = Athlete.objects.create(user=other, name='O')
        Activity.objects.create(athlete=self.other, strava_id=2, name='Theirs', started_at=timezone.now(), duration_seconds=60)

    def payload(self):
        return {'pulled_at': '2026-10-05', 'athlete': {'weight_kg': 81.0},
                'zones': {'ftp': 275, 'ftp_is_estimated': False, 'ftp_unchanged_since': '2026-01-01', 'hr_zones': HR},
                'activities': [
                    {'id': '1', 'name': 'Ride', 'sport_type': 'Ride', 'start_local': '2026-10-04T08:49:03', 'moving_time': 600,
                     'distance': 5000, 'elevation_gain': 50, 'has_heartrate': False, 'avg_hr': 150, 'has_power': True,
                     'avg_watts': 140, 'power_bests': {'5min': 244}, 'relative_effort': 20},
                    {'id': '2', 'name': 'Not mine', 'start_local': '2026-10-04T08:00:00', 'moving_time': 60},
                    {'name': 'broken'},
                ]}

    def test_import_upserts_and_protects_other_accounts(self):
        result = import_strava(self.athlete, self.payload())
        self.assertEqual((result['created'], result['updated'], len(result['skipped'])), (1, 0, 2))
        activity = Activity.objects.get(strava_id=1)
        self.assertEqual(activity.athlete, self.athlete)
        self.assertIsNone(activity.avg_hr)        # has_heartrate false: not stored
        self.assertEqual(timezone.localtime(activity.started_at).date(), date(2026, 10, 4))
        self.assertEqual(Activity.objects.get(strava_id=2).athlete, self.other)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.ftp, self.athlete.weight_kg, self.athlete.training_zones['ftp']), (275, 81.0, 275))
        self.assertEqual(import_strava(self.athlete, self.payload())['updated'], 1)

    def test_import_needs_the_consent_the_rider_was_loaded_with(self):
        early = Athlete.objects.get(pk=self.athlete.pk)
        renewed = timezone.now() + timedelta(minutes=1)
        for consent_at in (None, renewed):   # withdrawn meanwhile; withdrawn and given again
            with self.subTest(consent_at):
                Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=consent_at)
                with self.assertRaises(ImportRefused):
                    import_strava(early, self.payload())
                self.athlete.refresh_from_db()
                self.assertIsNone(self.athlete.training_zones)
                self.assertFalse(self.athlete.activities.exists())
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        export = Path(self.enterContext(TemporaryDirectory())) / 'export.json'
        export.write_text(json.dumps(self.payload()))
        with self.assertRaisesMessage(CommandError, 'has not consented'):
            call_command('import_strava_activities', email='kc@example.com', file=str(export))

    def test_import_loaded_before_a_strava_disconnect_is_refused(self):
        rider = Athlete.objects.filter(pk=self.athlete.pk)
        # Never linked in the app, unlinked by the disconnect, and linked to the same account again after it.
        for linked, reconnected in ((None, None), (77, None), (77, 77)):
            with self.subTest(linked=linked, reconnected=reconnected):
                rider.update(strava_athlete_id=linked)
                early = rider.get()
                purge_strava_data(rider.get())
                rider.update(strava_athlete_id=reconnected)
                with self.assertRaisesMessage(ImportRefused, 'disconnected Strava'):
                    import_strava(early, self.payload())
                self.athlete.refresh_from_db()
                self.assertIsNone(self.athlete.training_zones)
                self.assertFalse(self.athlete.activities.exists())
        self.assertEqual(import_strava(rider.get(), self.payload())['created'], 1)   # one begun afterwards is fine

    def test_confirmed_profile_values_are_kept(self):
        self.athlete.ftp, self.athlete.performance_data_confirmed = 240, True
        self.athlete.save()
        import_strava(self.athlete, self.payload())
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.ftp, 240)
        self.assertEqual(self.athlete.training_zones['ftp'], 275)
