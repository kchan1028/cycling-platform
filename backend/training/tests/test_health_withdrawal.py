"""Withdrawing training data consent also clears FTP, weight and every saved figure worked out from the rides."""
import json
import re
from datetime import timedelta
from importlib import import_module
from io import StringIO
from types import SimpleNamespace
from unittest.mock import patch

from django.conf import settings
from django.apps import apps
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, PastGoal, SavedWorkout, WeeklySummary, Workout
from training.services.challenges import athlete_today
from training.services.coaching.persist import generate, week_start_for
from training.services.coaching.sessions import RPE, SESSION_TYPES, _instruction, build, strength_session
from training.services.health_withdrawal import LOAD_REASONS, STEP_FIGURES, SUMMARY_FIGURE, _workout_holds_figures, _holds_figures, _by_feel, _guidance, _lines_without_numbers, _notes_without_figures, _reasons_from_rides, _summary_beside_its_target, _without_own_numbers, consent_stamp, content_version, holds_performance
from training.services.training import recommendation
from training.services.workout_block import copy_fields

HR_ZONES = [[0, 121], [121, 147], [147, 163], [163, 179], [179, None]]


def _version(workout):
    return content_version(workout, Athlete.objects.get(pk=workout.athlete_id))


class HealthWithdrawalTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', email='rider@example.com', password='a-long-password-1')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now(),
                                              ftp=287, weight_kg=68.5, performance_data_confirmed=True)
        self.athlete.training_zones = {'source': 'strava', 'hr_zones': HR_ZONES}
        self.athlete.save()
        self.athlete.ftp = 293
        self.athlete.save()
        self.today = athlete_today(self.athlete)
        self.start = week_start_for(self.today)
        now = timezone.now()
        for days in range(1, 80, 2):
            Activity.objects.create(athlete=self.athlete, name='Loop', sport_type='Ride', source='fit', started_at=now - timedelta(days=days),
                                    duration_seconds=5400, distance_km=45, avg_power=201, avg_hr=139, max_hr=171)
        self.client.force_login(user)

    def withdraw(self):
        with patch('training.views.account.deauthorize'), self.captureOnCommitCallbacks(execute=True):
            response = self.post('/api/account/health-consent/', {'consent': False})
        self.assertEqual(response.status_code, 200)
        self.athlete.refresh_from_db()

    def post(self, path, body):
        if path.endswith('/health-consent/'):   # as the page does
            body = {'consent_stamp': consent_stamp(Athlete.objects.get(pk=self.athlete.pk)), **body}
        return self.client.post(path, body, content_type='application/json')

    def test_ftp_weight_history_and_power_tests_go(self):
        self.assertGreater(self.athlete.settings_history.count(), 2)
        Athlete.objects.filter(pk=self.athlete.pk).update(
            plan_ftp=301, ftp_proposal={'id': 'a', 'watts': 305}, tested_power_model={'cp_watts': 281},
            power_model_proposal={'cp_watts': 283})
        PastGoal.objects.create(athlete=self.athlete, metric='ftp', target=310, target_date=self.today, set_at=timezone.now(),
                                closed_at=timezone.now(), closed_on=self.today, closing='removed', outcome='behind', last_value=293)
        self.withdraw()
        self.assertEqual((self.athlete.ftp, self.athlete.weight_kg, self.athlete.performance_data_confirmed), (250, 75, False))
        for field in ('plan_ftp', 'ftp_proposal', 'tested_power_model', 'power_model_proposal'):
            self.assertIsNone(getattr(self.athlete, field), field)
        self.assertFalse(self.athlete.settings_history.exists())
        past = self.athlete.past_goals.get()                        # the goal the rider chose stays
        self.assertEqual((past.target, past.last_value), (310, None))

    def test_only_the_riders_own_weekly_summaries_go(self):
        other = Athlete.objects.create(name='Other', health_data_consent_at=timezone.now())
        for athlete in (self.athlete, other):
            WeeklySummary.objects.create(athlete=athlete, week_start=self.start, content={'ridden_minutes': 412})
        self.withdraw()
        self.assertEqual(list(WeeklySummary.objects.values_list('athlete', flat=True)), [other.pk])

    def test_plans_and_workouts_stay_without_the_riders_figures(self):
        old_start = self.start - timedelta(days=14)
        for start in (old_start, self.start, self.start + timedelta(days=7)):
            generate(self.athlete, start)
        ridden = self.athlete.workouts.filter(training_week__week_start=old_start).exclude(structure=None).first()
        ridden.notes += '\nMy own note'
        ridden.interval_result = {'ride_id': 1, 'targeted_seconds': 600}
        ridden.save()
        # One still to ride, with a comment on its own line, one inside the first line.
        ahead = self.athlete.workouts.filter(training_week__week_start__gt=self.start, notes__contains='Power: ').exclude(structure=None).first()
        ahead.notes = 'Bring a jacket\n' + ahead.notes.replace('\nHR: ', ' (with Sam)\nHR: ') + ', stay low'
        ahead.save()
        before = {w.pk: (w.scheduled_date, w.name, w.duration_minutes) for w in self.athlete.workouts.all()}
        saved = json.dumps([[w.analysis, w.coach_notes] for w in self.athlete.training_weeks.all()])
        self.assertIn('293', saved + json.dumps([w.plan for w in self.athlete.workouts.all()]))
        self.withdraw()

        after = {w.pk: (w.scheduled_date, w.name, w.duration_minutes) for w in self.athlete.workouts.all()}
        self.assertEqual(after, before)
        self.assertFalse(self.athlete.workouts.filter(interval_result__isnull=False).exists())
        for week in self.athlete.training_weeks.all():
            facts = week.analysis['facts']
            self.assertFalse(facts['last7_hours'] or facts['avg8_hours'], facts)
            self.assertIsNone(week.analysis['targets']['ftp'])
            self.assertIsNone(week.analysis['targets']['hr_zones'])
            self.assertEqual(week.analysis['objective_reason'], week.coach_notes['objective'])
            self.assertIn('deleted when you withdrew consent', week.coach_notes['objective'])
        for workout in self.athlete.workouts.all():
            kept = json.dumps([workout.plan, workout.structure, workout.notes])
            for figure in ('hr_bpm', ' bpm', '293', ' W)'):
                self.assertNotIn(figure, kept, workout.name)
            self.assertFalse(_reasons_from_rides(workout.plan), workout.plan['why'])
        ridden.refresh_from_db()
        self.assertIn('My own note', ridden.notes)
        ahead.refresh_from_db()
        for typed in ('Bring a jacket\n', ' (with Sam)\nHR: ', ', stay low'):
            self.assertIn(typed, ahead.notes)
        week = self.client.get('/api/training-week/', {'start': old_start.isoformat()})   # the page still opens
        self.assertEqual(week.status_code, 200)

    def test_steps_someone_changed_stay_changed_and_the_planners_own_go_by_feel(self):
        for confirmed in (True, False):   # targets by share of FTP, then by heart rate
            self.athlete.workouts.all().delete()
            self.athlete.training_weeks.all().delete()
            self.athlete.health_data_consent_at = timezone.now()
            self.athlete.training_zones = {'source': 'strava', 'hr_zones': HR_ZONES}
            self.athlete.ftp, self.athlete.performance_data_confirmed = (293, True) if confirmed else (250, False)
            self.athlete.save()
            generate(self.athlete, self.start + timedelta(days=7))
            rides = list(self.athlete.workouts.exclude(structure=None).order_by('scheduled_date'))
            edited, planned = rides[0], rides[1:]
            self.assertTrue(planned)
            self.assertIn('power_ftp' if confirmed else 'hr_bpm', json.dumps([ride.structure for ride in planned]))
            steps = edited.structure['steps']
            extra = {'kind': 'work', 'label': 'Sprint for the sign', 'instruction': 'Race Sam', 'cadence': None, 'ramp': False,
                     'duration': {'type': 'time', 'seconds': 420}, 'target': {'type': 'hr_bpm', 'low': 150, 'high': 160}}
            Workout.objects.filter(pk=edited.pk).update(structure={**edited.structure, 'steps': [*steps, extra]}, duration_minutes=77)
            self.withdraw()
            edited.refresh_from_db()
            self.assertEqual((len(edited.structure['steps']), edited.duration_minutes), (len(steps) + 1, 77))
            self.assertEqual(edited.structure['steps'][-1], {**extra, 'target': {'type': 'none'}})
            for ride in planned:
                ride.refresh_from_db()
                self.assertNotIn('low', json.dumps([s.get('target') for s in ride.structure['steps']]), ride.name)

    def test_a_steps_instruction_loses_its_bpm_and_watts_in_every_target_mode(self):
        for mode in ('power', 'hr', 'rpe'):
            text = _instruction('tempo', {'mode': mode, 'hr_zones': HR_ZONES, 'ftp': 293}, 'Even pacing.')
            self.assertRegex(text, 'bpm| W ')
            self.assertEqual(_by_feel(text), 'Even pacing. RPE 5–6/10.')

    def test_a_plan_by_feel_keeps_every_instruction(self):
        def steps(items):
            for step in items:
                yield from steps(step['steps']) if step['kind'] == 'repeat' else [step]
        for session_type in SESSION_TYPES:
            for step in steps((build(session_type, {}, {'mode': 'rpe'})[0] or {'steps': []})['steps']):
                self.assertEqual(_by_feel(step['instruction']), step['instruction'])
        for rpe in RPE.values():
            self.assertEqual(_by_feel(f'RPE {rpe}.'), f'RPE {rpe}.')

    def test_an_edited_instruction_loses_every_sentence_with_a_number_that_isnt_by_feel(self):
        for text, kept in (('Even pacing. RPE 5–6/10. HR 155 beats/min. Stay seated.', 'Even pacing. RPE 5–6/10. Stay seated.'),
                           ('Hold 275 on the climb', ''), ('Stay smooth\nPower 223-264', 'Stay smooth'),
                           ('RPE 5–6/10 at 150', ''), ('270 W on +4.0% for 0.9 km, about 3 min, 281 max', ''),
                           ('+4.0% for 0.9 km', '+4.0% for 0.9 km'), ('Eat early', 'Eat early')):
            self.assertEqual(_by_feel(text), kept)

    def test_what_a_coach_published_is_cleaned_on_its_own_and_not_replaced_by_the_riders_edit(self):
        generate(self.athlete, self.start + timedelta(days=7))
        changed, same = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').exclude(structure=None)[:2]
        published = lambda w: {'date': w.scheduled_date.isoformat(), 'name': w.name, 'duration_minutes': w.duration_minutes,
                               'structure': w.structure, 'notes': w.notes + '\nCoach says stay seated'}
        same.notes += '\nCoach says stay seated'
        same.assigned_snapshot = {**published(same), 'notes': same.notes}
        same.save()
        steps = len(changed.structure['steps'])
        changed.assigned_snapshot = published(changed)
        changed.structure = {**changed.structure, 'steps': changed.structure['steps'][:1]}
        changed.notes = 'Moved indoors'
        changed.save()
        self.withdraw()
        changed.refresh_from_db(); same.refresh_from_db()
        self.assertEqual(len(changed.assigned_snapshot['structure']['steps']), steps)
        self.assertIn('Coach says stay seated', changed.assigned_snapshot['notes'])
        self.assertNotIn('Moved indoors', changed.assigned_snapshot['notes'])
        self.assertNotRegex(json.dumps(changed.assigned_snapshot), r'bpm|293|\d W')
        self.assertEqual((same.assigned_snapshot['structure'], same.assigned_snapshot['notes']), (same.structure, same.notes))

    def test_copies_made_before_the_mark_existed_are_found_by_the_apps_wording(self):
        step = lambda text: {'version': 1, 'steps': [{'kind': 'repeat', 'count': 2, 'steps': [{'kind': 'work', 'instruction': text}]}]}
        ends = {'version': 1, 'steps': [
            {'kind': 'warmup', 'label': 'Warm-up', 'instruction': 'Build gradually. RPE 2–3/10.', 'target': {'type': 'hr_bpm', 'low': 0, 'high': 128}},
            {'kind': 'cooldown', 'label': 'Cool-down', 'instruction': 'Spin easy.', 'target': {'type': 'hr_bpm', 'low': 0, 'high': 121}}]}
        by_feel = {**ends, 'steps': [{**end, 'target': {'type': 'none'}} for end in ends['steps']]}
        aims = {'version': 1, 'steps': [{'kind': 'repeat', 'count': 2, 'steps': [{'kind': 'work', 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}]}
        rows = [('Tempo 2 × 12 min', 'HR: 147–163 bpm (from your heart-rate zones)', None, True),
                ('Tempo', 'Power: 76–85% FTP (223–249 W) from your Profile FTP of 293 W', None, True),
                ('Endurance ride', '', step('Steady; flat or rolling terrain. RPE 3–4/10. HR 121–135 bpm.'), True),
                ('Climb', '', step('275 W on +4.0% for 0.9 km, about 3 min'), True),
                ('Step in the notes', 'Even pacing. RPE 5–6/10. HR 147–163 bpm.', None, True),
                ('Note in a step', '', step('HR: 147–163 bpm (from your heart-rate zones)'), True),
                ('Own summary and steps', '2 × 20 min @ 147–163 bpm', aims, False),
                ('Own intervals', '2 × 20 min @ 147–163 bpm\nMeet at 9', None, False),
                ('Own range', '140–150 bpm on climbs', None, False),
                ('Race pacing: Hill', 'Hold 270 W', None, False),   # named by the rider: no plan on it
                ('By heart rate', '', ends, True),
                ('By feel', 'Meet at 9', by_feel, False),   # nothing of the rider's in it to delete
                ('Earlier wording', 'HR: 147–163 bpm (from your Strava HR zones)', None, True),
                ('Own effort', '', step('RPE moderate. HR 140–150 bpm.'), False),
                ('Own effort by number', '', step('RPE 5–6/10. HR 140–150 bpm.'), False),
                ('Own warm-up', 'Hold 270 W', step('Build gradually. RPE 2–3/10.'), False),
                ('Rated', 'RPE 5–6/10, HR 140–150 bpm. Around 250 W (80% FTP)', step('RPE 5–6/10.'), False),
                ('Mine', 'Hold 270 W, 150 bpm', step('Hold 270 W'), False)]
        for name, notes, structure, _ in rows:
            fields = {'athlete': self.athlete, 'name': name, 'workout_type': 'Tempo', 'notes': notes, 'structure': structure}
            Workout.objects.create(scheduled_date=self.today, **fields)
            SavedWorkout.objects.create(**fields)
        planned = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Planned', workout_type='Tempo',
                                         notes=rows[0][1], plan={'session_type': 'tempo'})
        steps = step('Even pacing. RPE 5–6/10. HR 147–163 bpm.')
        rewritten = [Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name=f'Rewritten {field}', workout_type='Tempo',
                                            notes='Ride with Sam', **{field: {'notes': notes, 'structure': structure}})
                     for field, notes, structure in (('assigned_snapshot', '', steps), ('wahoo_sent_snapshot', rows[0][1], None))]
        rewritten.append(Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Copied',
                                                workout_type='Race', notes='Start easy', plan={}))
        rewritten.append(Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Hill race', workout_type='Race',
                                                notes='CP 281 W, W′ 19.4 kJ', plan={}))
        rows += [(w.name, None, None, True) for w in rewritten]
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        for model in (Workout, SavedWorkout):
            marked = dict(model.objects.exclude(name='Planned').values_list('name', 'from_plan'))
            self.assertEqual(marked, {name: expected for name, _, _, expected in rows if name in marked})
            self.assertGreaterEqual(len(marked), 7)
        planned.refresh_from_db()
        self.assertFalse(planned.from_plan)
        # A saved pacing plan whose words were all changed still has its name and its watts.
        watts = {'version': 1, 'steps': [{'kind': 'work', 'instruction': 'Easy', 'target': {'type': 'power_watts', 'low': 270, 'high': 280}}]}
        saved = [SavedWorkout.objects.create(athlete=self.athlete, name=name, workout_type='Race', notes='Eat early', structure=watts)
                 for name in ('Race pacing: Hill', 'My intervals')]
        words = {'version': 1, 'steps': [{'kind': 'work', 'instruction': 'No power_watts here', 'target': {'type': 'none'}}]}
        saved.append(SavedWorkout.objects.create(athlete=self.athlete, name='Race pacing: Mine', workout_type='Race', notes='', structure=words))
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        self.assertEqual([SavedWorkout.objects.get(pk=item.pk).from_plan for item in saved], [True, False, False])

    PACING = ('Pacing plan for Hill: about 45 min at 266 W average, from CP 281 W and W′ 19.4 kJ, '
              'keeping 2.5 kJ of W′ for the finish.')

    def test_pacing_notes_lose_every_line_with_a_number(self):
        clean = lambda notes: _notes_without_figures(notes, {'race_pacing_event': 5})
        self.assertEqual(clean(f'Eat early. {self.PACING}\r\nMeet at 9\r\nCP 281 W\nRide home from CP with Sam'), 'Eat early. \nRide home from CP with Sam')
        self.assertEqual(clean(self.PACING.replace('average, from', 'average,\nfrom') + '\nEat early'), 'Eat early')
        for untouched in ('Ride home from CP with Sam', 'Bring a jacket\r\nEat early '):
            self.assertEqual(clean(untouched), untouched)

    def test_session_notes_lose_every_line_with_a_number_but_the_plans_text_by_feel(self):
        plan = {'session_type': 'tempo', 'params': {}, 'guidance': {
            'summary': '2 × 20 min · 147–163 bpm', 'hr': '147–163 bpm (from your heart-rate zones)',
            'power': '76–90% FTP (223–264 W) from your Profile FTP of 293 W', 'rpe': '5–6/10'}}
        by_feel = _guidance(plan)
        self.assertRegex(by_feel['summary'] + by_feel['rpe'], r'\d')
        written = f"{plan['guidance']['summary']}\nHR: {plan['guidance']['hr']}\nPower: {plan['guidance']['power']}, stay low\nRPE: {by_feel['rpe']}"
        left = f"{by_feel['summary']}\nHR: {by_feel['hr']}\nPower: {by_feel['power']}, stay low\nRPE: {by_feel['rpe']}"
        for typed in ('Hold 293 W', 'Meet at 9', 'My FTP is\n293 W', '147-163', written.replace('293 W', '293W').replace('163 bpm', '163')
                      .replace(by_feel['rpe'], '5').replace(', stay low', '')):
            cleaned = _notes_without_figures(f'Power: charge meter\n{written}\n{typed}\nBring a jacket', plan)
            self.assertEqual(cleaned.replace('\nMy FTP is', ''), f'Power: charge meter\n{left}\nBring a jacket', typed)
            self.assertEqual(_notes_without_figures(cleaned, {**plan, 'guidance': by_feel}), cleaned)
        # A number typed on a line of the plan's takes the line with it.
        self.assertEqual(_notes_without_figures(f"RPE: {by_feel['rpe']}, 293 W\nEat early", plan), 'Eat early')
        # The summary can be part of the heart-rate line.
        endurance = {'session_type': 'endurance', 'params': {}, 'guidance': {
            'summary': '147–163 bpm', 'hr': '147–163 bpm (from your heart-rate zones)'}}
        self.assertEqual(_notes_without_figures('147–163 bpm\nHR: 147–163 bpm (from your heart-rate zones)', endurance),
                         f"{_guidance(endurance)['summary']}\nHR: {_guidance(endurance)['hr']}")
        for guidance in ({}, None):
            self.assertEqual(_notes_without_figures('147–163 bpm\nBring a jacket', {**endurance, 'guidance': guidance}), 'Bring a jacket')
        # The plan's own strength exercises stay as well, but not what someone typed or changed.
        params = {'variant': 'A', 'level': 'restart'}
        exercises = strength_session(params)['notes']
        for typed in ('Weight 73 kg', 'HR 147–163 bpm', 'Meet at 9', '3 × 10 squats'):
            for kept in (params, {**params, 'notes': exercises}):
                self.assertEqual(_notes_without_figures(f'{exercises}\n{typed}\nSlowly', {'session_type': 'strength', 'params': kept}), f'{exercises}\nSlowly')
            self.assertEqual(_notes_without_figures(f'{typed}\nSlowly', {'session_type': 'rest'}), 'Slowly')

    def test_numbers_typed_into_a_cleaned_workout_go_from_its_copies_too(self):
        plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                      notes=self.PACING, plan={'race_pacing_event': 5})
        self.withdraw()
        for consent in (True, False):   # typed with consent given again, or without it
            self.post('/api/account/health-consent/', {'consent': consent})
            plan.refresh_from_db()
            edit = self.client.patch(f'/api/workouts/{plan.pk}/', {'notes': 'Hold 293 W\nEat early', 'content_version': _version(plan)},
                                     content_type='application/json')
            self.assertEqual((edit.status_code, edit.json()['figures_removed']), (200, True))
            self.assertTrue(self.post(f'/api/workouts/{plan.pk}/save-to-library/', {}).json()['from_plan'])
            self.post('/api/account/health-consent/', {'consent': True})
            self.withdraw()
            plan.refresh_from_db()
            self.assertEqual({plan.notes, *self.athlete.saved_workouts.values_list('notes', flat=True)}, {'Eat early'})

    def test_figures_typed_into_a_cleaned_library_entry_go_at_the_next_withdrawal(self):
        plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                      notes=self.PACING + '\nEat early', plan={'race_pacing_event': 5})
        self.post(f'/api/workouts/{plan.pk}/save-to-library/', {})
        self.withdraw()
        self.assertFalse(holds_performance(Athlete.objects.get(pk=self.athlete.pk)))
        self.post('/api/account/health-consent/', {'consent': True})
        entry = self.client.get('/api/workout-library/').json()[0]
        self.assertEqual((entry['notes'], entry['from_plan']), ('Eat early', True))
        added = self.post('/api/workouts/', {**entry, 'notes': 'Eat early\nHold 293 W', 'scheduled_date': self.today.isoformat()})
        self.assertEqual((added.status_code, added.json()['from_plan']), (201, True))
        self.withdraw()
        self.assertEqual(self.client.get(f"/api/workouts/{added.json()['id']}/").json()['notes'], 'Eat early')

    def test_a_repeated_withdrawal_leaves_what_was_typed_since(self):
        plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                      notes=self.PACING, plan={'race_pacing_event': 5})
        self.withdraw()
        plan.refresh_from_db()
        version = _version(plan)
        self.withdraw()
        edit = self.client.patch(f'/api/workouts/{plan.pk}/', {'notes': 'Meet at 9', 'content_version': version}, content_type='application/json')
        self.assertEqual(edit.status_code, 200)   # the form is still current
        self.withdraw()
        plan.refresh_from_db()
        self.assertEqual((plan.notes, self.athlete.figure_deletions), ('Meet at 9', 1))
        self.post(f'/api/workouts/{plan.pk}/save-to-library/', {})
        call_command('clean_accounts_without_consent', '--execute', stdout=StringIO())   # nor does the one-off clean-up take it
        self.assertEqual(self.athlete.saved_workouts.get().notes, 'Meet at 9')

    def test_a_rider_who_withdrew_before_figures_were_deleted_can_withdraw_again(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.withdraw()
        self.assertEqual((self.athlete.ftp, self.athlete.settings_history.count(), self.athlete.figure_deletions), (250, 0, 1))

    def test_the_load_of_recent_rides_goes_from_steps_too(self):
        steps = lambda text, label: {'version': 1, 'steps': [{'kind': 'work', 'label': label, 'instruction': text, 'target': {'type': 'none'}}]}
        for reason in LOAD_REASONS:
            for spaced in (reason, reason.replace(' ', '  '), reason.replace(' ', '\u00a0', 2), reason.replace(' fatigue ', ' fatigue\n').replace(' endurance ', '\r\nendurance ')):
                cleaned = _without_own_numbers(steps(f'{spaced} Bring a jacket.', f'Easy {spaced}'))
                self.assertEqual((cleaned['steps'][0]['instruction'], cleaned['steps'][0]['label']), ('Bring a jacket.', 'Easy'))
                self.assertEqual(_lines_without_numbers(f'{spaced}\nWith Sam'), 'With Sam')
        Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Copy', workout_type='Tempo', from_plan=True,
                               structure=steps(LOAD_REASONS[0], 'Easy'), assigned_snapshot={'notes': '', 'structure': steps(LOAD_REASONS[1], 'Easy')})
        SavedWorkout.objects.create(athlete=self.athlete, name='Copy', workout_type='Tempo', from_plan=True, structure=steps(LOAD_REASONS[2], 'Easy'))
        self.withdraw()
        workout = self.athlete.workouts.get()
        for kept in (workout.structure, workout.assigned_snapshot['structure'], self.athlete.saved_workouts.get().structure):
            self.assertEqual(kept['steps'][0]['instruction'], '')

    def test_a_steps_name_keeps_only_numbers_that_cannot_be_a_persons(self):
        name = lambda label: _without_own_numbers({'version': 1, 'steps': [{'kind': 'work', 'label': label, 'target': {'type': 'none'}}]})['steps'][0]['label']
        for label, left in (('FTP (W): 293', 'FTP (W):'), ('HR (bpm): 163', 'HR (bpm):'), ('HR 147–163', 'HR –'), ('HR155', 'HR'), ('Tempo 155', 'Tempo'), ('Hold @293', 'Hold @'),
                            ('64.5 kg', 'kg'), ('4.1 W/kg', '/kg'), ('Watts: 285-300', 'Watts: -'), ('W 1,293', 'W'), ('Zone 155', 'Zone'), ('3 x 293', '3 x'), ('Hold 293 / 20 min', 'Hold / 20 min')):
            self.assertEqual(name(label), left, label)
            self.assertEqual(name(left), left, label)   # nothing more to delete the next time
        for label in ('km 1.2–3.4', 'km 10.0–12.5', '20 min', '20-min test', '3 × 12 min', '3x12', '40/20s', 'Easy 5', 'VO2 max', 'Zone 2', 'Lap 12', 'RPE 5–6/10',
                      '1.5 h easy', '90 rpm', '95% effort', '+4.0% for 0.9 km', 'Highway 101 climb', '30 s hard'):
            self.assertEqual(name(label), label, label)

    def test_an_old_steps_target_stays_only_when_it_is_a_known_share_or_zone(self):
        clean = lambda **step: _without_own_numbers({'version': 1, 'steps': [step]})['steps'][0]
        for target in ({'type': 'watts', 'low': 270, 'high': 280}, {'type': 'HR', 'zone': 155}, {'type': 'hr_zone', 'zone': 155}, {'type': 'hr_max_pct', 'low': 147, 'high': 163},
                       {'type': 'power_ftp'}, {'type': ['watts'], 'high': 280}, {'low': 270, 'high': 280}, {'type': None, 'high': 280}, 293):
            self.assertEqual(clean(kind='work', target=target)['target'], {'type': 'none'}, target)
        for target in ({'type': 'power_ftp', 'low': 88, 'high': 94}, {'type': 'hr_max_pct', 'low': 0, 'high': 70}, {'type': 'power_zone', 'zone': 3}, {'type': 'hr_zone', 'zone': 2}):
            self.assertEqual(clean(kind='work', target=target)['target'], target)
        self.assertEqual(clean(kind='work', target={'type': 'power_ftp', 'low': 88, 'high': 94, 'zone': 293})['target'], {'type': 'power_ftp', 'low': 88, 'high': 94})
        self.assertEqual(clean(kind='293 W', ramp=293, duration={'type': '293 W', 'seconds': 60}),
                         {'kind': 'work', 'ramp': True, 'duration': {'seconds': 60}, 'instruction': '', 'target': {'type': 'none'}})

    def test_a_step_keeps_the_lines_without_a_number_whatever_the_line_endings(self):
        for end in ('\n', '\r\n', '\r'):
            steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Climb', 'instruction': f'Bring a jacket{end}Hold 293', 'target': {'type': 'none'}}]}
            self.assertEqual(_without_own_numbers(steps)['steps'][0]['instruction'], 'Bring a jacket', repr(end))

    def test_a_step_named_with_a_figure_after_a_comma_loses_it(self):
        for name, left in (('Tempo,155 bpm', 'Tempo,'), ('Climb,293 W', 'Climb,'), ('Climb.293W', 'Climb.'), ('Climb 1,293 W', 'Climb'), ('Hold 293.5 W', 'Hold')):
            steps = {'version': 1, 'steps': [{'kind': 'work', 'label': name, 'target': {'type': 'none'}}]}
            self.assertEqual(_without_own_numbers(steps)['steps'][0]['label'], left, name)

    def test_a_range_put_into_a_plans_copy_is_refused_while_consent_is_off(self):
        plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                      notes=self.PACING + '\nEat early', plan={'race_pacing_event': 5})
        self.withdraw()
        copy = self.post(f'/api/workouts/{plan.pk}/save-to-library/', {}).json()
        for path in ('/api/workouts/', '/api/workout-library/'):
            for notes, status in (('147–163 bpm', 400), ('2 × 20 min @ 147–163 bpm', 400), ('Bring a jacket\n  2 × 20 min @ 147–163 bpm', 400), ('Bring a jacket\r- 147–163 bpm', 400),
                                  ('Jacket\n• 2 ×  20 min\u00a0@ 147–163 bpm', 400), ('Jacket\n\tEasy · <121 bpm', 400), ('Eat early', 201)):
                sent = {**copy, 'notes': notes, 'scheduled_date': self.today.isoformat()}
                self.assertEqual(self.post(path, sent).status_code, status, notes)

    def test_an_indented_range_cannot_be_put_back_into_a_planned_workout_while_consent_is_off(self):
        plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                      notes=self.PACING + '\nEat early', plan={'race_pacing_event': 5})
        self.withdraw()
        plan.refresh_from_db()
        for notes, status in (('Jacket\n  2 × 20 min @ 147–163 bpm', 400), ('Jacket\r\n* 147–163 bpm', 400), ('Jacket\n  Eat early', 200)):
            edit = self.client.patch(f'/api/workouts/{plan.pk}/', {'notes': notes, 'content_version': _version(plan)}, content_type='application/json')
            self.assertEqual(edit.status_code, status, notes)
        step = lambda **words: {'kind': 'work', 'label': 'Climb', 'instruction': '', 'duration': {'type': 'time', 'seconds': 600}, 'target': {'type': 'none'}, 'cadence': None, 'ramp': False, **words}
        for words, status in (({'instruction': '147–163 bpm'}, 400), ({'label': ' 147–163 bpm'}, 400), ({'instruction': 'Smooth\n2 × 20 min @ 147–163 bpm'}, 400), ({'instruction': 'Smooth'}, 200)):
            for steps in ([step(**words)], [{'kind': 'repeat', 'count': 2, 'steps': [step(**words)]}]):
                plan.refresh_from_db()
                structure = {'version': 1, 'steps': steps}
                edit = self.client.patch(f'/api/workouts/{plan.pk}/', {'structure': structure, 'content_version': _version(plan)}, content_type='application/json')
                self.assertEqual(edit.status_code, status, words)
                copy = {'name': 'Copy', 'workout_type': 'Tempo', 'from_plan': True, 'consent_stamp': consent_stamp(Athlete.objects.get(pk=self.athlete.pk)), 'structure': structure}
                for path in ('/api/workouts/', '/api/workout-library/'):
                    self.assertEqual(self.post(path, {**copy, 'scheduled_date': self.today.isoformat()}).status_code, 201 if status == 200 else status, (path, words))

    def test_the_apps_words_are_known_however_they_are_spaced_or_wrapped(self):
        written = import_module('training.migrations.0101_workout_from_plan')._written_by_app
        step = lambda text: {'version': 1, 'steps': [{'kind': 'work', 'label': 'Climb', 'instruction': text, 'target': {'type': 'none'}}]}
        for text in ('Current FTP  is 293 W and weekly availability is about 8 hours.', 'Current FTP is\n293 W and weekly\r\navailability is about 8 hours.',
                     *(reason.replace(' and ', '\n and ').replace(' productive ', '\tproductive ') for reason in LOAD_REASONS), '275 W on +4.0% for 0.9 km,\nabout 3 min'):
            for notes, structure in ((text, None), ('', step(text))):
                self.assertTrue(written({'notes': notes, 'structure': structure}), text)
                self.assertTrue(_holds_figures(notes, structure), text)
        self.assertFalse(written({'notes': 'Current FTP is\nfine', 'structure': step('Meet at 9')}) or _holds_figures('Current FTP is\nfine', step('Meet at 9')))

    def test_giving_consent_twice_keeps_open_pages_current(self):
        stamp = consent_stamp(self.athlete)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_version=settings.HEALTH_CONSENT_VERSION)
        for body in ({'consent': True}, {'consent': True, 'consent_stamp': stamp}):
            self.assertEqual(self.client.post('/api/account/health-consent/', body, content_type='application/json').status_code, 200)
        self.athlete.refresh_from_db()
        self.assertEqual(consent_stamp(self.athlete), stamp)

    def test_a_late_change_of_consent_does_not_undo_a_newer_one(self):
        stamp = lambda: self.client.get(f'/api/athletes/{self.athlete.pk}/').json()['consent_stamp']
        first = stamp()
        with patch('training.views.account.deauthorize') as deauthorize:
            withdraw = lambda sent: self.client.post('/api/account/health-consent/', {'consent': False, 'consent_stamp': sent},
                                                     content_type='application/json').status_code
            self.assertEqual(withdraw(None), 409)   # it may be older than the consent, also for a rider's first withdrawal
            self.assertEqual((withdraw(first), withdraw(first)), (200, 200))   # a repeat changes nothing
            self.post('/api/account/health-consent/', {'consent': True})
            Athlete.objects.filter(pk=self.athlete.pk).update(ftp=301)
            deauthorize.reset_mock()
            self.assertEqual((withdraw(first), withdraw(None)), (409, 409))
            deauthorize.assert_not_called()
            self.athlete.refresh_from_db()
            self.assertEqual((self.athlete.ftp, self.athlete.has_health_consent, self.athlete.figure_deletions), (301, True, 1))
            self.assertEqual(withdraw(stamp()), 200)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.ftp, self.athlete.has_health_consent), (250, False))
        for late in ('withdrawn-1', first, None):   # nor does giving consent undo a withdrawal
            self.assertEqual(self.post('/api/account/health-consent/', {'consent': True, 'consent_stamp': late}).status_code, 409)
        self.athlete.refresh_from_db()
        self.assertFalse(self.athlete.has_health_consent)

    def test_a_withdrawal_deletes_numbers_typed_into_a_plan_by_feel(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(training_zones=None, performance_data_confirmed=False)
        self.athlete.activities.all().delete()
        self.athlete.refresh_from_db()
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(plan__session_type='endurance').first()
        planned = session.notes
        self.assertRegex(planned, r'\d')
        for _ in range(2):   # the second time it has been cleaned before
            Workout.objects.filter(pk=session.pk).update(notes=f'{planned}\nHold 293 W\nMeet at 9\nWith Sam')
            self.withdraw()
            session.refresh_from_db()
            self.assertEqual((session.notes, session.figures_removed), (f'{planned}\nWith Sam', True))
            self.post('/api/account/health-consent/', {'consent': True})

    def test_race_pacing_loses_its_watts_and_a_riders_own_workout_is_left_alone(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Climb', 'instruction': '275 W on +4.0% for 0.9 km, about 3 min', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'distance', 'meters': 900},
                                          'target': {'type': 'power_watts', 'low': 270, 'high': 280}}]}
        built = {**steps, 'steps': [{**steps['steps'][0], 'instruction': 'Hold 275 W'}]}
        day = self.today + timedelta(days=3)
        pacing = Workout.objects.create(athlete=self.athlete, scheduled_date=day, name='Race pacing: Hill', workout_type='Race',
                                        structure=steps, notes=self.PACING + ' Eat early.\nSam starts at 9.', plan={'race_pacing_event': 5},
                                        race_pacing_snapshot={'sections': [1]}, wahoo_workout_id='9', wahoo_sent_snapshot={'notes': 'CP 281 W'})
        own = Workout.objects.create(athlete=self.athlete, scheduled_date=day, name='Mine', workout_type='Tempo', structure=built, notes='Hold 270 W')
        self.withdraw()
        pacing.refresh_from_db(); own.refresh_from_db()
        self.assertEqual((pacing.structure['steps'][0]['target'], pacing.notes, pacing.race_pacing_snapshot, pacing.wahoo_sent_snapshot),
                         ({'type': 'none'}, 'Eat early.', None, {}))
        self.assertEqual(pacing.structure['steps'][0]['instruction'], '+4.0% for 0.9 km')
        self.assertEqual((own.structure, own.notes), (built, 'Hold 270 W'))
        # Withdrawing again takes what has been typed into it since.
        typed = {**steps, 'steps': [{**steps['steps'][0], 'instruction': 'Hold 240 W', 'target': {'type': 'power_watts', 'low': 235, 'high': 245}}]}
        added = self.client.patch(f'/api/workouts/{pacing.pk}/', {'structure': typed, 'content_version': _version(pacing)}, content_type='application/json')
        self.assertEqual(added.status_code, 200)
        self.post('/api/account/health-consent/', {'consent': True})
        self.withdraw()
        pacing.refresh_from_db()
        self.assertEqual((pacing.notes, pacing.structure['steps'][0]['instruction'], pacing.structure['steps'][0]['target']),
                         ('Eat early.', '', {'type': 'none'}))
        # Put back while consent was on, it goes again.
        self.post('/api/account/health-consent/', {'consent': True})
        put_back = self.client.patch(f'/api/workouts/{pacing.pk}/', {
            'notes': self.PACING + '\nEat early', 'content_version': _version(pacing)}, content_type='application/json')
        self.assertFalse(put_back.json()['figures_removed'])
        # That doesn't let a form from before the withdrawal back in.
        late = self.client.patch(f'/api/workouts/{pacing.pk}/', {'notes': 'Hold 266 watts'}, content_type='application/json')
        self.assertEqual(late.status_code, 409)
        self.withdraw()
        pacing.refresh_from_db()
        self.assertEqual(pacing.notes, 'Eat early')

    def test_a_plans_wording_put_back_into_a_session_goes_at_the_next_withdrawal(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        summary = '2 × 20 min @ 147–163 bpm'
        written = session.notes + '\n' + summary
        self.withdraw()
        session.refresh_from_db()
        for alone in (summary, '147–163 bpm', 'With Sam\n<121 bpm'):
            edit = {'notes': alone, 'content_version': _version(session)}
            self.assertEqual(self.client.patch(f'/api/workouts/{session.pk}/', edit, content_type='application/json').status_code, 400)
        self.assertEqual(_notes_without_figures('With Sam\n147–163 bpm', session.plan), 'With Sam')   # the guidance has no range now
        self.post('/api/account/health-consent/', {'consent': True})
        self.client.patch(f'/api/workouts/{session.pk}/', {
            'notes': written + '\nWith Sam', 'content_version': _version(self.athlete.workouts.get(pk=session.pk))}, content_type='application/json')
        self.withdraw()
        session.refresh_from_db()
        self.assertNotRegex(session.notes, r'bpm|293|\d W')
        self.assertIn('With Sam', session.notes)

    def test_copies_of_what_a_plan_wrote_lose_the_figures_however_they_were_edited(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        saved = self.post(f'/api/workouts/{session.pk}/save-to-library/', {}).json()
        self.assertTrue(saved['from_plan'])
        # Added from the library with the notes rewritten, then published copies and what was sent.
        draft = {**saved, 'notes': 'Hold 293 watts\nBring a jacket', 'scheduled_date': session.scheduled_date.isoformat()}
        copy = Workout.objects.get(pk=self.post('/api/workouts/', draft).json()['id'])
        self.client.patch(f'/api/workouts/{copy.pk}/', {'from_plan': False}, content_type='application/json')   # can't be undone
        Workout.objects.filter(pk=copy.pk).update(assigned_snapshot={'date': '2026-12-30', 'structure': session.structure, 'notes': session.notes},
                                                  wahoo_workout_id='9', wahoo_sent_snapshot={'notes': session.notes})
        event_plan = Workout(athlete=self.athlete, scheduled_date=session.scheduled_date, name='Race pacing: Hill', workout_type='Race',
                             notes=self.PACING.replace('266 W', '266 watts') + '\nStart easy', plan={'race_pacing_event': 5})
        pacing = Workout.objects.create(**copy_fields(event_plan, session.scheduled_date))
        self.assertTrue(pacing.from_plan)
        self.withdraw()
        for item in (self.athlete.saved_workouts.get(), copy):
            item.refresh_from_db()
            kept = json.dumps([item.structure, item.notes, getattr(item, 'assigned_snapshot', None), getattr(item, 'wahoo_sent_snapshot', None)])
            self.assertNotRegex(kept, r'bpm|293|\d W')
            self.assertTrue(item.structure['steps'])
            self.assertTrue(item.figures_removed if item is copy else item.from_plan)
        pacing.refresh_from_db()
        self.assertEqual((copy.notes, pacing.notes), ('Bring a jacket', 'Start easy'))

    def test_a_form_opened_before_the_withdrawal_cannot_bring_the_figures_back(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        draft = self.post(f'/api/workouts/{session.pk}/save-to-library/', {}).json()
        day = {'scheduled_date': session.scheduled_date.isoformat()}
        # Marked as a plan's copy even when the request leaves that out, here only by its steps.
        copy = self.post('/api/workouts/', {**draft, **day, 'from_plan': False, 'notes': 'Hold 293 watts'}).json()
        self.assertTrue(copy['from_plan'])
        opened = {pk: self.client.get(f'/api/workouts/{pk}/').json()['content_version'] for pk in (session.pk, copy['id'])}
        self.withdraw()
        count = lambda: (self.athlete.workouts.count(), self.athlete.saved_workouts.count())
        before = count()
        for path in ('/api/workouts/', '/api/workout-library/'):
            for said, status in (({}, 409), ({'from_plan': False}, 409), ({'from_plan': False, 'consent_stamp': None}, 400)):
                self.assertEqual(self.post(path, {**draft, **day, **said}).status_code, status)   # never saved with parts missing
            self.assertEqual(self.post(path, {**draft, **day, 'notes': 'Hold 293 watts', 'structure': None}).status_code, 409)
        # Only a target inside the repeat gives this one away.
        inner = json.loads(json.dumps(draft['structure']))
        for end in (inner['steps'][0], inner['steps'][-1]):
            end.update(target={'type': 'none'}, ramp=False)
        inner['steps'][1:-1] = [{'kind': 'repeat', 'count': 2, 'steps': [
            {'kind': 'work', 'label': 'Climb', 'instruction': 'Hold it', 'cadence': None, 'ramp': False,
             'duration': {'type': 'time', 'seconds': 300}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}]
        saved = self.post('/api/workouts/', {'name': 'Climbs', 'workout_type': 'Tempo', 'structure': inner, **day})
        self.assertEqual(saved.status_code, 400)
        self.assertEqual(count(), before)
        # An edit of the plan's own session or of a copy: refused from a form opened before, kept in full from a fresh one.
        for pk, version in opened.items():
            def edit(**fields):
                return self.client.patch(f'/api/workouts/{pk}/', fields, content_type='application/json')
            now = self.client.get(f'/api/workouts/{pk}/').json()
            for stale in ({'notes': 'Hold 293 watts too'}, {'structure': draft['structure']}):
                for sent in ({}, {'content_version': version}):
                    self.assertEqual(edit(**stale, **sent).status_code, 409)
            self.assertEqual(self.client.get(f'/api/workouts/{pk}/').json(), now)
            self.assertEqual(edit(notes=now['notes'], status='planned').status_code, 200)   # nothing new in it
            for figures in ({'notes': 'HR: 147–163 bpm (from your heart-rate zones)'}, {'structure': draft['structure']}):
                refused = edit(**figures, content_version=now['content_version'])
                self.assertEqual(refused.status_code, 400)
                self.assertIn('Turn on consent', refused.json()['detail'])
            fresh = edit(notes='Meet at 9\n' + now['notes'], content_version=now['content_version'])
            self.assertEqual((fresh.status_code, fresh.json()['notes']), (200, ('Meet at 9\n' + now['notes']).strip()))
        # A copy of a plan that is by feel now can be used, and is marked for the number typed into it.
        by_feel = self.post(f'/api/workouts/{session.pk}/save-to-library/', {}).json()
        self.assertEqual((by_feel['from_plan'], by_feel['consent_stamp']), (True, 'withdrawn-1'))
        used = self.post('/api/workouts/', {**by_feel, **day})
        self.assertEqual((used.status_code, used.json()['from_plan']), (201, True))
        self.assertIn('Meet at 9', used.json()['notes'])
        self.assertEqual(self.post('/api/workouts/', {**{k: v for k, v in by_feel.items() if k != 'consent_stamp'}, **day}).status_code, 409)
        # Once consent was given and withdrawn again, that copy is from before the last withdrawal.
        self.post('/api/account/health-consent/', {'consent': True})
        self.withdraw()
        self.assertEqual(self.post('/api/workouts/', {**by_feel, **day}).status_code, 409)
        typed = {**day, 'name': 'Intervals', 'workout_type': 'Tempo', 'notes': '2 × 20 min @ 147–163 bpm\nMeet at 9'}
        self.assertEqual(self.post('/api/workouts/', typed).json()['notes'], typed['notes'])
        # Nor in two halves: steps first, then the summary that goes with them.
        aims = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': '', 'cadence': None, 'ramp': False,
                                         'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}
        half = self.post('/api/workouts/', {**typed, 'notes': '', 'structure': aims}).json()
        path = f"/api/workouts/{half['id']}/"
        second = self.client.patch(path, {'notes': typed['notes'], 'content_version': half['content_version']}, content_type='application/json')
        self.assertEqual((second.status_code, self.client.get(path).json()['notes']), (400, ''))
        self.assertEqual(self.client.patch(path, {'notes': 'Meet at 9', 'content_version': half['content_version']}, content_type='application/json').status_code, 200)
        self.assertEqual(self.post('/api/workouts/', {**typed, 'structure': aims}).status_code, 400)
        own = self.post('/api/workouts/', {**day, 'name': 'Mine', 'workout_type': 'Tempo', 'notes': 'Hold 270 W, 150 bpm'}).json()
        self.assertEqual(own['notes'], 'Hold 270 W, 150 bpm')   # what a rider types stays
        self.post('/api/account/health-consent/', {'consent': True})
        for pk, version in opened.items():   # still older than the withdrawal
            for sent in ({}, {'content_version': version}):
                late = self.client.patch(f'/api/workouts/{pk}/', {'notes': 'Hold 293 watts', **sent}, content_type='application/json')
                self.assertEqual(late.status_code, 409)
        unstamped = {key: value for key, value in draft.items() if key not in ('from_plan', 'consent_stamp')}
        for path in ('/api/workouts/', '/api/workout-library/'):   # nor a copy from before it, whatever it says it is
            reworded = {**draft, 'from_plan': False, 'notes': 'Hold 293 watts', 'structure': None}
            for copied in ({**draft, 'from_plan': True}, {**draft, 'from_plan': False}, unstamped, reworded):
                self.assertEqual(self.post(path, {**copied, **day}).status_code, 409)
        self.assertEqual(self.post('/api/workouts/', typed).status_code, 201)   # typing needs no stamp
        # Reworded and unmarked, a copy with the current stamp is still known as one.
        stamp = self.client.get(f'/api/athletes/{self.athlete.pk}/').json()['consent_stamp']
        for path in ('/api/workouts/', '/api/workout-library/'):
            self.assertTrue(self.post(path, {**reworded, **day, 'consent_stamp': stamp}).json()['from_plan'])
        self.withdraw()
        self.assertFalse(self.athlete.workouts.filter(notes__contains='293').exists() or self.athlete.saved_workouts.filter(notes__contains='293').exists())

    def test_workouts_the_rider_built_keep_everything(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': 'RPE 5–6/10.', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'time', 'seconds': 900}, 'target': {'type': 'power_watts', 'low': 270, 'high': 280}}]}
        fields = {'athlete': self.athlete, 'name': 'Mine', 'workout_type': 'Tempo', 'notes': '2 × 20 min @ 147–163 bpm\nHold 270 W, 150 bpm', 'structure': steps}
        built = [Workout.objects.create(scheduled_date=self.today, **fields), SavedWorkout.objects.create(**fields)]
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)   # as if they were there before it
        self.withdraw()
        for item in built:
            item.refresh_from_db()
            self.assertEqual((item.notes, item.structure), ('2 × 20 min @ 147–163 bpm\nHold 270 W, 150 bpm', steps))

    def test_giving_consent_replies_with_the_profile_as_it_is_now(self):
        stale = Athlete.objects.get(pk=self.athlete.pk)   # read just before a withdrawal in another tab
        self.withdraw()
        with patch('training.views.account.current_athlete', return_value=stale):
            reply = self.post('/api/account/health-consent/', {'consent': True}).json()
        self.assertEqual((reply['athlete']['ftp'], reply['athlete']['weight_kg'], reply['athlete']['performance_data_confirmed']), (250, 75, False))

    def test_a_workout_the_withdrawal_left_unchanged_still_refuses_an_older_form(self):
        own = self.post('/api/workouts/', {'name': 'Mine', 'workout_type': 'Tempo', 'notes': 'Meet at 9', 'scheduled_date': self.today.isoformat()}).json()
        path = f"/api/workouts/{own['id']}/"
        self.withdraw()
        self.post('/api/account/health-consent/', {'consent': True})
        edit = lambda version: self.client.patch(path, {'notes': 'Hold 293 watts', 'content_version': version}, content_type='application/json').status_code
        self.assertEqual(edit(own['content_version']), 409)
        self.assertEqual(self.client.get(path).json()['notes'], 'Meet at 9')
        self.assertEqual(edit(self.client.get(path).json()['content_version']), 200)
        # Consent off, on and off again: the workout reads the same, the version doesn't repeat.
        self.withdraw()
        while_off = self.client.get(path).json()
        self.post('/api/account/health-consent/', {'consent': True})
        self.withdraw()
        self.assertEqual(self.client.get(path).json()['notes'], while_off['notes'])
        late = self.client.patch(path, {'notes': 'Hold 291 watts', 'content_version': while_off['content_version']}, content_type='application/json')
        self.assertEqual(late.status_code, 409)

    def test_a_riders_own_summary_beside_the_same_target_is_kept(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': 'Hold 150', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}
        fields = {'name': 'Mine', 'workout_type': 'Tempo', 'notes': '2 × 20 min @ 147–163 bpm\nMeet at 9', 'structure': steps}
        day = {'scheduled_date': self.today.isoformat()}
        there = [Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, **fields), SavedWorkout.objects.create(athlete=self.athlete, **fields)]
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        added = [self.post(path, {**fields, **day}).json() for path in ('/api/workouts/', '/api/workout-library/')]
        edited = self.post('/api/workouts/', {**fields, **day, 'notes': ''}).json()
        self.client.patch(f"/api/workouts/{edited['id']}/", {'notes': fields['notes']}, content_type='application/json')
        self.withdraw()
        kept = [*there, Workout.objects.get(pk=added[0]['id']), SavedWorkout.objects.get(pk=added[1]['id']), Workout.objects.get(pk=edited['id'])]
        for item in kept:
            item.refresh_from_db()
            self.assertEqual((item.notes, item.structure, item.from_plan), (fields['notes'], steps, False))

    def test_a_riders_own_summary_doesnt_stop_another_edit_while_consent_is_off(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': '', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}
        mine = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Mine', structure=steps,
                                      notes='2 × 20 min @ 147–163 bpm\nMeet at 9')
        without = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Mine', structure=steps, notes='Meet at 9')
        self.withdraw()

        def edit(workout, notes):
            workout.refresh_from_db()
            return self.client.patch(f'/api/workouts/{workout.pk}/', {'notes': notes, 'content_version': _version(workout)},
                                     content_type='application/json').status_code
        self.assertEqual(edit(mine, '2 × 20 min @ 147–163 bpm\nMeet at 10'), 200)
        self.assertEqual(edit(without, '2 × 20 min @ 147–163 bpm\nMeet at 9'), 400)   # new beside the target

    def test_copies_made_before_old_figures_are_cleaned_go_with_them(self):
        event_plan = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Race pacing: Hill', workout_type='Race',
                                            notes=self.PACING + '\nEat early', plan={'race_pacing_event': 5})
        # Consent withdrawn before withdrawals deleted figures.
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertTrue(self.post(f'/api/workouts/{event_plan.pk}/save-to-library/', {}).json()['from_plan'])
        day = self.today + timedelta(days=7)
        span = {'start': self.today.isoformat(), 'end': self.today.isoformat(), 'new_start': day.isoformat(), 'mode': 'copy'}
        token = self.post('/api/workout-blocks/preview/', span).json()['preview_token']
        self.post('/api/workout-blocks/', {**span, 'preview_token': token})
        copy = self.athlete.workouts.get(scheduled_date=day)
        self.assertTrue(copy.from_plan)
        call_command('clean_accounts_without_consent', '--execute', stdout=StringIO())
        copy.refresh_from_db()
        self.assertEqual((copy.notes, self.athlete.saved_workouts.get().notes), ('Eat early', 'Eat early'))
        # Clean now, but figures typed into a copy later would be deleted, so it's still marked.
        self.assertTrue(self.post(f'/api/workouts/{event_plan.pk}/save-to-library/', {}).json()['from_plan'])

    def test_a_renamed_session_keeps_its_name(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        for name in ('Loop with Sam', 'Loop with Alex'):   # at a first withdrawal and at a later one
            Workout.objects.filter(pk=session.pk).update(name=name)
            self.withdraw()
            session.refresh_from_db()
            self.assertEqual((session.name, session.figures_removed), (name, True))
            self.post('/api/account/health-consent/', {'consent': True})

    def test_an_edited_duration_type_and_intensity_stay(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        edited = {'workout_type': 'Group ride', 'duration_minutes': 77, 'target_intensity': .61}
        Workout.objects.filter(pk=session.pk).update(**edited)
        self.withdraw()
        session.refresh_from_db()
        self.assertEqual({field: getattr(session, field) for field in edited}, edited)
        self.assertNotIn('hr_bpm', json.dumps(session.structure))

    def test_an_old_repeats_own_figures_go_with_those_of_its_steps(self):
        heart_rate = {'type': 'hr_bpm', 'low': 147, 'high': 163}
        steps = {'version': 1, 'steps': [{'kind': 'repeat', 'count': 3, 'instruction': 'Hold 293 W', 'target': heart_rate, 'steps': [
            {'kind': 'work', 'label': 'Tempo 155 bpm', 'instruction': 'Smooth', 'target': {'type': 'none'}}, {'kind': 'recovery', 'label': 'Easy 5', 'target': heart_rate}]}]}
        copy = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Copy', structure=steps, from_plan=True)
        self.withdraw()
        copy.refresh_from_db()
        self.assertEqual(copy.structure['steps'], [{'kind': 'repeat', 'count': 3, 'steps': [
            {'kind': 'work', 'label': 'Tempo', 'instruction': 'Smooth', 'target': {'type': 'none'}},
            {'kind': 'recovery', 'label': 'Easy 5', 'instruction': '', 'target': {'type': 'none'}}]}])

    def test_a_steps_name_loses_only_the_figure(self):
        for label, kept in (('Climb 275 W on +4.0% for 0.9 km, about 3 min', 'Climb +4.0% for 0.9 km'), ('Route 101 W', 'Route 101 W'), ('Hwy 9 W climb', 'Hwy 9 W climb'), ('US-50 W', 'US-50 W'), ('Climb 293 w', 'Climb'), ('Climb 281.5 W', 'Climb'), ('Climb 281,5–290,5 w', 'Climb'), ('Tempo 147.5 bpm', 'Tempo'), ('Climb 293 W', 'Climb'), ('Climb 285-300 W', 'Climb'), (f"{'9' * 5000} W", 'W'), ('Tempo 147–163 bpm hard', 'Tempo hard'), ('Hold 95 watts', 'Hold'), ('20 min', '20 min'), *((f'Tempo {low}{to}{high}', 'Tempo') for to in (' to ', ' TO ', ' and ', ' or ', '—', ' — ', '−', '‑', '‒', '/', '~', ' - ')
                              for low, high in (('147', '163 bpm'), ('147 bpm', '163 bpm'), ('285', '300 W'), ('285 W', '300 W'), ('285 watts', '300 watts')))):
            steps = {'version': 1, 'steps': [{'kind': 'work', 'label': label, 'target': {'type': 'power_watts', 'low': 285, 'high': 300}}]}
            self.assertEqual(_without_own_numbers(steps)['steps'][0]['label'], kept)
            steps['steps'][0]['target'] = {'type': 'none'}   # as someone may have changed it since
            self.assertEqual(_without_own_numbers(steps)['steps'][0]['label'], kept)

    def test_a_workout_added_from_todays_recommendation_loses_its_reasons(self):
        reasons = lambda has_load=True: recommendation(SimpleNamespace(readiness=90, form=0), self.athlete, has_load)['reasons']
        for reason in reasons()[:1]:
            self.assertIn(reason, LOAD_REASONS)
        notes = '\n'.join([*reasons(), 'With Sam'])
        self.assertIn('Current FTP is 293 W', notes)
        old = [Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Old', notes=notes),
               Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Old', notes=notes.replace('\n', '\r\n')),
               Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='By feel', notes=notes,
                                      plan={'session_type': 'tempo', 'params': {}, 'guidance': {'summary': '2 × 12 min by feel'}}),
               SavedWorkout.objects.create(athlete=self.athlete, name='Old', notes=notes)]   # from before copies were marked
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        self.withdraw()
        for item in old:
            item.refresh_from_db()
            self.assertEqual(item.notes, 'With Sam')
        # Alone, or with a comment on the same line.
        self.post('/api/account/health-consent/', {'consent': True})
        Workout.objects.filter(athlete=self.athlete).delete()
        for reason in LOAD_REASONS:
            for plan in (None, {'session_type': 'tempo', 'params': {}, 'guidance': {'summary': '2 × 12 min by feel'}}):
                Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Old', notes=f'{reason} With Sam', plan=plan)
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        self.withdraw()
        self.assertEqual({w.notes.strip() for w in self.athlete.workouts.all()}, {'With Sam'})
        # While consent is off they name no FTP, so the copy can still be added.
        body = {'name': 'Today', 'workout_type': 'Endurance', 'scheduled_date': self.today.isoformat(), 'notes': '\n'.join(reasons(has_load=False))}   # the rides are gone
        self.assertNotIn('FTP', body['notes'])
        self.assertEqual(self.post('/api/workouts/', body).status_code, 201)

    def test_nothing_but_what_steps_are_made_of_stays_in_old_ones(self):
        inner = {'kind': 'work', 'label': 'Climb', 'target': {'type': 'power_watts', 'low': 270, 'high': 280}}
        steps = {'version': 1, 'note': '293 W', 'steps': [
            {'kind': 'work', 'label': 'Main', 'ramp': False, 'steps': [{**inner, 'steps': [inner]}], 'power': 293, 'cadence': {'low': 85, 'high': 95, 'hr': 150},
             'duration': {'type': 'time', 'seconds': 1200, 'ftp': 293, 'meters': 'at 293 W'}, 'target': {'type': 'power_zone', 'zone': 3, 'watts': 270}}]}
        plan = {'session_type': 'tempo', 'params': {}, 'guidance': {'summary': 'Tempo'}}
        Workout.objects.create(athlete=self.athlete, scheduled_date=self.today - timedelta(days=3), name='Old', structure=steps, plan=plan)
        self.assertTrue(_workout_holds_figures(self.athlete.workouts.get()))
        self.withdraw()
        self.assertEqual(self.athlete.workouts.get().structure, {'version': 1, 'steps': [
            {'kind': 'work', 'label': 'Main', 'ramp': False, 'instruction': '', 'cadence': {'low': 85, 'high': 95},
             'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'power_zone', 'zone': 3}}]})

    def test_reasons_taken_from_rides_are_found_and_others_are_not(self):
        self.athlete.activities.all().delete()
        Athlete.objects.filter(pk=self.athlete.pk).update(training_zones=None, health_data_consent_at=None)
        self.athlete.refresh_from_db()
        call_command('clean_accounts_without_consent', '--execute', stdout=StringIO())
        self.athlete.refresh_from_db()
        for number, preferences in enumerate(({}, {'ride_days': [0, 1, 2, 3, 4, 5, 6]}, {'rest_days': [0, 4]}, {'ride_days': [1, 3, 5, 6], 'strength_sessions': 2},
                                              {'weekly_hours': 12}), start=1):
            Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences=preferences)
            self.athlete.refresh_from_db()
            generate(self.athlete, self.start + timedelta(days=7 * number))
        self.assertEqual([w.plan['why'] for w in self.athlete.workouts.all() if _reasons_from_rides(w.plan)], [])
        self.assertFalse(holds_performance(self.athlete))
        session = self.athlete.workouts.filter(plan__session_type='endurance').first()
        for left in ({'why': 'Your recent Sunday rides of 90 min+ were hard (2 h 10 min).'}, {'limiter': 'Aimed at your limiter'},
                     {'limiter_how': 'your weakest is 5 min at 91'}, {'original': {'title': 'Ride', 'why': "It follows yesterday's Loop."}}):
            Workout.objects.filter(pk=session.pk).update(plan={**session.plan, **left}, figures_removed=False)
            self.assertTrue(holds_performance(self.athlete), left)
            Athlete.objects.filter(pk=self.athlete.pk).update(figure_deletions=0)   # not cleaned yet
            call_command('clean_accounts_without_consent', '--execute', stdout=StringIO())
            self.assertFalse(holds_performance(Athlete.objects.get(pk=self.athlete.pk)), left)

    def test_steps_saved_before_they_were_checked_stop_nothing(self):
        odd = [{'steps': [1]}, {'steps': 'x'}, {'steps': [None, {'kind': 'repeat'}, {'kind': 'repeat', 'steps': [2]}]}, [1],
               {'steps': [{'target': 5, 'instruction': 6}, {'target': {}}, {'target': {'type': 'hr_bpm', 'low': [1], 'high': '163'}}]}]
        made = [Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Old', notes='2 × 20 min @ 147–163 bpm',
                                       structure=structure, plan=plan) for structure in odd for plan in (None, {'session_type': 'tempo'})]
        saved = [SavedWorkout.objects.create(athlete=self.athlete, name='Old', structure=structure, from_plan=True) for structure in odd]
        import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
        self.withdraw()
        self.assertFalse(holds_performance(Athlete.objects.get(pk=self.athlete.pk)))
        for item in (*made, *saved):
            before = item.structure
            item.refresh_from_db()
            if isinstance(item, Workout) and item.plan is None:
                self.assertEqual(item.structure, before)   # the rider's own
        self.assertEqual([item.structure for item in saved[:2]], [{'steps': []}, {'steps': []}])

    def test_a_summary_beside_its_target_once_figures_were_deleted(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': '', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}
        self.withdraw()
        self.post('/api/account/health-consent/', {'consent': True})
        sent = {'name': 'Mine', 'workout_type': 'Tempo', 'scheduled_date': self.today.isoformat(), 'structure': steps}
        notes = '2 × 20 min @ 147–163 bpm\nEat early'
        for path in ('/api/workouts/', '/api/workout-library/'):   # it may be from an old form
            refused = self.post(path, {**sent, 'notes': notes})
            self.assertEqual(refused.status_code, 409)
            self.assertIn('Take it out of the notes', refused.json()['detail'])
            self.assertEqual(self.post(path, {**sent, 'notes': '147–163 bpm\nEat early'}).status_code, 409)   # an endurance ride's
            stamp = self.client.get('/api/dashboard/').json()['athlete']['consent_stamp']   # as the page sends
            for stale in (None, 'withdrawn-1', 'given-before'):
                self.assertEqual(self.post(path, {**sent, 'notes': notes, 'page_stamp': stale}).status_code, 409)
            fresh = self.post(path, {**sent, 'notes': notes, 'page_stamp': stamp})
            self.assertEqual((fresh.status_code, fresh.json()['from_plan']), (201, False))
            for text in ('HR: 147–163 bpm (from your heart-rate zones)', 'Even pacing. RPE 5–6/10. HR 147–163 bpm.',
                         'Pacing plan for Hill: about 45 min at 266 W average'):
                pasted = self.post(path, {**sent, 'notes': text, 'page_stamp': stamp})
                self.assertEqual((pasted.status_code, pasted.json()['from_plan']), (201, True))
        self.athlete.workouts.all().delete()
        self.athlete.saved_workouts.all().delete()
        own = self.post('/api/workouts/', {**sent, 'notes': 'Eat early'})   # as it tells the rider to
        self.assertEqual((own.status_code, own.json()['from_plan']), (201, False))
        # Added in an edit it's typed since, which the version shows, and the workout stays the rider's own.
        added = self.client.patch(f"/api/workouts/{own.json()['id']}/", {'notes': notes, 'content_version': own.json()['content_version']},
                                   content_type='application/json')
        self.assertEqual(added.status_code, 200)
        self.withdraw()
        item = self.athlete.workouts.get()
        self.assertEqual((item.notes, item.structure['steps'][0]['target']['low'], item.from_plan), (notes, 147, False))

    def test_a_riders_own_library_entry_can_be_added_as_it_is(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Tempo', 'instruction': '', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}
        SavedWorkout.objects.create(athlete=self.athlete, name='Mine', workout_type='Tempo', notes='2 × 20 min @ 147–163 bpm\nMeet at 9', structure=steps)
        entry = lambda: self.client.get('/api/workout-library/').json()[0]
        day = {'scheduled_date': self.today.isoformat()}
        old = entry()
        for consent in (None, True):   # while it's off, and once it's given again
            if consent is None:
                self.withdraw()
            else:
                self.post('/api/account/health-consent/', {'consent': True})
            added = self.post('/api/workouts/', {**entry(), **day})
            self.assertEqual(added.status_code, 201, added.content)
            self.assertEqual((added.status_code, added.json()['notes'], added.json()['from_plan']), (201, old['notes'], False))
            # Only what is in the library: other figures are refused, whatever they say they are.
            other = {**old, 'notes': '2 × 20 min @ 163–179 bpm',
                     'structure': {**steps, 'steps': [{**steps['steps'][0], 'target': {'type': 'hr_bpm', 'low': 163, 'high': 179}}]}}
            for stamp in ({}, {'consent_stamp': f'own:{self.athlete.figure_deletions}'}):
                self.assertIn(self.post('/api/workouts/', {**other, **day, **stamp}).status_code, (400, 409))
        self.withdraw()
        self.assertEqual({w.notes for w in self.athlete.workouts.all()}, {old['notes']})

    def test_what_a_review_adds_to_a_cleared_week_goes_next_time(self):
        generate(self.athlete, self.start + timedelta(days=7))
        self.withdraw()
        self.assertFalse(holds_performance(self.athlete))
        week = self.athlete.training_weeks.get()
        analysis, notes = week.analysis, week.coach_notes
        for change in ({'analysis': {**analysis, 'review_note': 'You rode 412 min'}}, {'analysis': {**analysis, 'observations': ['You rode 412 min.']}},
                       {'coach_notes': {**notes, 'watch': ['You rode 412 min']}}, {'coach_notes': {**notes, 'objective': '10% above last week'}}):
            type(week).objects.filter(pk=week.pk).update(**{'analysis': analysis, 'coach_notes': notes, 'reviewed': True, **change})
            self.assertTrue(holds_performance(self.athlete), change)
            self.post('/api/account/health-consent/', {'consent': True})
            self.withdraw()
            week.refresh_from_db()
            self.assertEqual((week.analysis['review_note'], week.analysis['observations'], week.coach_notes), ('', analysis['observations'], notes), change)
            self.assertFalse(holds_performance(self.athlete), change)

    def test_plans_made_without_the_riders_data_stay_as_they_are(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None, training_zones=None, ftp=250, performance_data_confirmed=False)
        self.athlete.activities.all().delete()
        self.athlete.refresh_from_db()
        generate(self.athlete, self.start + timedelta(days=7))
        week = self.athlete.training_weeks.get()
        session = self.athlete.workouts.exclude(structure=None).first()
        Workout.objects.filter(pk=session.pk).update(notes=f'{session.notes}\nMeet Sam', name='With Sam', duration_minutes=47, target_intensity=0.61)
        read = lambda: (list(self.athlete.workouts.order_by('pk').values('name', 'notes', 'plan', 'structure', 'figures_removed', 'duration_minutes', 'target_intensity', 'workout_type')),
                        list(self.athlete.training_weeks.values('analysis', 'coach_notes')))
        before = read()
        self.assertTrue(week.coach_notes['objective'])
        self.assertEqual(self.athlete.weight_kg, Athlete.objects.get(pk=self.athlete.pk).weight_kg)
        call_command('clean_accounts_without_consent', '--execute', stdout=StringIO())   # only a weight to delete
        self.assertEqual(Athlete.objects.get(pk=self.athlete.pk).weight_kg, 75)
        self.assertEqual(read(), before)

    def test_a_note_with_an_endless_number_is_no_figure(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'instruction': '', 'target': {'type': 'hr_bpm', 'low': 0, 'high': 121}}]}
        for notes in (f"Easy · <{'9' * 5000} bpm", f"2 × 20 min @ {'9' * 5000}–163 bpm"):
            item = Workout.objects.create(athlete=self.athlete, scheduled_date=self.today, name='Mine', notes=notes, structure=steps)
            import_module('training.migrations.0101_workout_from_plan').mark_existing_copies(apps, None)
            self.assertFalse(_summary_beside_its_target(notes, steps))
            item.refresh_from_db()
            self.assertFalse(item.from_plan)

    def test_the_command_cleans_riders_without_consent_only_when_told_to(self):
        def run(*args):
            out = StringIO()
            call_command('clean_accounts_without_consent', *args, stdout=out)
            return out.getvalue()
        WeeklySummary.objects.create(athlete=self.athlete, week_start=self.start, content={'ridden_minutes': 412})
        self.assertIn('0 riders', run('--execute'))   # consent given: nothing to do
        # As an earlier withdrawal left it: the rides and zones gone, the rest still there.
        self.athlete.activities.all().delete()
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None, training_zones=None)
        self.assertIn('1 riders without consent have figures to delete (dry run)', run())
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.ftp, self.athlete.weekly_summaries.count()), (293, 1))
        run('--execute')
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.ftp, self.athlete.weight_kg, self.athlete.settings_history.count(), self.athlete.weekly_summaries.count()),
                         (250, 75, 0, 0))
        self.assertIn('0 riders', run())
        # Figures that are left in one place only.
        generate(self.athlete, self.start + timedelta(days=7))
        uncleaned = lambda: Athlete.objects.filter(pk=self.athlete.pk).update(figure_deletions=0)
        uncleaned()
        self.assertIn('0 riders', run())   # planned without any
        workout = self.athlete.workouts.first()
        week = self.athlete.training_weeks.get()
        planned, notes = week.analysis, week.coach_notes
        # Its guidance says nothing of the figures; its notes or steps still do.
        session = self.athlete.workouts.filter(plan__session_type='endurance').first()
        by_heart_rate = {'version': 1, 'steps': [{'kind': 'work', 'instruction': 'Steady', 'target': {'type': 'hr_bpm', 'low': 121, 'high': 135}}]}
        goal = PastGoal.objects.create(athlete=self.athlete, metric='ftp', target=310, target_date=self.today, set_at=timezone.now(),
                                       closed_at=timezone.now(), closed_on=self.today, closing='removed', outcome='behind')
        for item, change in ((self.athlete, {'ftp_proposal': {'watts': 305}}), (self.athlete, {'power_model_proposal': {'cp_watts': 283}}),
                             (session, {'notes': 'HR: 147–163 bpm (from your heart-rate zones)'}),
                             (session, {'notes': '147–163 bpm'}), (session, {'notes': 'My FTP is 293'}), (session, {'notes': 'Hold 163'}), (session, {'structure': by_heart_rate}), (goal, {'last_value': 293}), (workout, {'interval_result': {'ride_id': 1}}),
                             (workout, {'race_pacing_snapshot': {'sections': [1]}}),
                             (workout, {'assigned_snapshot': {'notes': '2 × 20 min @ 147–163 bpm', 'structure': None}}),
                             (workout, {'assigned_snapshot': {'notes': f'{LOAD_REASONS[0]} With Sam', 'structure': None}}),
                             (workout, {'wahoo_sent_snapshot': {'notes': LOAD_REASONS[1], 'structure': None}}),
                             (workout, {'wahoo_sent_snapshot': {'notes': '', 'structure': {'version': 1, 'steps': [
                                 {'kind': 'work', 'instruction': '', 'target': {'type': 'hr_bpm', 'low': 147, 'high': 163}}]}}}),
                             (self.athlete.training_weeks.get(), {'analysis': {'targets': {'ftp': 293}}}),
                             (week, {'analysis': {**planned, 'zones': {**planned['zones'], 'hr_zones': HR_ZONES}}}),
                             (week, {'analysis': {**planned, 'snapshot': {'last_7_days': [{'label': 'Cycling', 'value': '6 h 52 min'}]}}}),
                             (week, {'analysis': {**planned, 'assessments': [{'area': 'Load', 'detail': '412 min'}]}}),
                             (week, {'analysis': {**planned, 'observations': ['You rode 412 min.']}}),
                             (week, {'analysis': {**planned, 'load_checks': [{**planned['load_checks'][0], 'recent': 'last week 412 min; 8-week avg 390 min'}]}}),
                             (week, {'analysis': {}, 'coach_notes': {'objective': '10% above last week'}}),
                             (week, {'analysis': planned, 'coach_notes': {**notes, 'objective': '10% above last week'}}),
                             (week, {'analysis': planned, 'coach_notes': {**notes, 'watch': ['the target is 121–135 bpm']}}),
                             (week, {'analysis': {**planned, 'objective_reason': 'Load looks balanced (6 h 52 min)'}, 'coach_notes': notes}),
                             (week, {'analysis': {**planned, 'review_note': 'You rode 412 min'}, 'coach_notes': notes}),
                             (week, {'analysis': planned, 'reviewed': True})):
            if item is session:
                change = {**change, 'figures_removed': False}
            elif 'assigned_snapshot' in change or 'wahoo_sent_snapshot' in change:   # never been through a withdrawal
                change = {**change, 'figures_removed': False}
            type(item).objects.filter(pk=item.pk).update(**change)
            uncleaned()
            self.assertIn('1 riders', run(), change)
            run('--execute')
            self.assertFalse(holds_performance(Athlete.objects.get(pk=self.athlete.pk)), change)
            self.assertFalse(self.athlete.workouts.filter(notes__contains='163').exists(), change)

    def test_every_summary_by_heart_rate_is_known_as_the_apps(self):
        ctx = {'mode': 'hr', 'hr_zones': HR_ZONES}
        for session_type in SESSION_TYPES:
            summary = build(session_type, {}, ctx)[3]
            only_a_range = session_type in ('endurance', 'long_controlled')   # as a rider may write it
            self.assertEqual(bool(SUMMARY_FIGURE.search('Bring a jacket\n' + summary)), 'bpm' in summary and not only_a_range, summary)
        self.assertTrue(SUMMARY_FIGURE.search(build('recovery', {'spin_ups': 3}, ctx)[3]))
        for typed in ('Hold 270 W, 150 bpm', 'Stay at 140–150 bpm', '140–150 bpm on climbs', '3 × 10 min easy'):
            self.assertFalse(SUMMARY_FIGURE.search(typed), typed)

    def test_every_step_with_a_figure_is_known_as_the_planners(self):
        migration = import_module('training.migrations.0101_workout_from_plan')
        for ctx in ({'mode': 'power', 'ftp': 293, 'hr_zones': HR_ZONES}, {'mode': 'hr', 'ftp': 293, 'hr_zones': HR_ZONES},
                    {'mode': 'rpe', 'ftp': 293}):
            for session_type in SESSION_TYPES:
                structure = build(session_type, {}, ctx)[0]
                text = json.dumps(structure, ensure_ascii=False)
                holds = bool(re.search(r'\d (?:bpm\.|W \()', text))
                for pattern in (STEP_FIGURES, migration.STEP_WORDING):
                    self.assertEqual(bool(pattern.search(text)), holds, (ctx['mode'], session_type))

    def test_a_riders_own_effort_and_heart_rate_are_kept(self):
        step = lambda text: {'kind': 'work', 'label': 'Tempo', 'instruction': text, 'cadence': None, 'ramp': False,
                             'duration': {'type': 'time', 'seconds': 1200}, 'target': {'type': 'hr_bpm', 'low': 140, 'high': 150}}
        # The second has the planner's warm-up and cool-down sentences, on steps of the rider's own.
        for texts in (['RPE moderate. HR 140–150 bpm.'], ['Build gradually. RPE 2–3/10.', 'Spin easy.']):
            steps = {'version': 1, 'steps': [step(text) for text in texts]}
            own = self.post('/api/workouts/', {'name': 'Mine', 'workout_type': 'Tempo', 'notes': 'Meet at 9', 'structure': steps,
                                               'scheduled_date': self.today.isoformat()}).json()
            self.assertFalse(own['from_plan'])
            self.withdraw()
            kept = self.client.get(f"/api/workouts/{own['id']}/").json()
            self.assertEqual((kept['notes'], kept['structure']), ('Meet at 9', steps))
            self.post('/api/account/health-consent/', {'consent': True})

    def test_what_is_typed_into_a_cleaned_workout_stays_until_the_next_withdrawal(self):
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.filter(notes__contains='bpm (from your heart-rate zones)').first()
        published = {'date': session.scheduled_date.isoformat(), 'notes': 'Sam starts at 9', 'structure': session.structure}
        Workout.objects.filter(pk=session.pk).update(assigned_snapshot=published)
        self.withdraw()
        session.refresh_from_db()
        self.assertEqual(session.assigned_snapshot['notes'], '')
        # Published and sent since, then changed by the rider.
        published = {**session.assigned_snapshot, 'notes': 'Sam starts at 9'}
        Workout.objects.filter(pk=session.pk).update(notes='Sam starts at 10', assigned_snapshot=published, wahoo_sent_snapshot=published)
        self.assertFalse(holds_performance(Athlete.objects.get(pk=self.athlete.pk)))
        self.post('/api/account/health-consent/', {'consent': True})
        self.withdraw()
        session.refresh_from_db()
        self.assertEqual((session.notes, session.assigned_snapshot, session.wahoo_sent_snapshot), ('', {**published, 'notes': ''}, {}))
        # The planner writes figures into it again: all of it is cleaned again.
        self.post('/api/account/health-consent/', {'consent': True})
        stamp = self.client.get(f'/api/athletes/{self.athlete.pk}/').json()['consent_stamp']
        self.client.patch(f'/api/athletes/{self.athlete.pk}/', {'threshold_hr': 165, 'consent_stamp': stamp}, content_type='application/json')
        session.refresh_from_db()
        self.assertFalse(session.figures_removed)
        self.assertRegex(session.notes, r'\d bpm')
        Workout.objects.filter(pk=session.pk).update(assigned_snapshot={**published, 'notes': session.notes, 'structure': session.structure})
        self.withdraw()
        session.refresh_from_db()
        self.assertTrue(session.figures_removed)
        for text in (session.notes, json.dumps(session.structure), json.dumps(session.assigned_snapshot)):
            self.assertNotRegex(text, r'\d bpm|hr_bpm')
        self.assertFalse(holds_performance(self.athlete))

    def test_a_rider_who_never_withdrew_edits_a_plan_without_a_version(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None, performance_data_confirmed=False, training_zones=None)
        self.athlete.refresh_from_db()
        generate(self.athlete, self.start + timedelta(days=7))
        session = self.athlete.workouts.exclude(structure=None).first()
        edited = self.client.patch(f'/api/workouts/{session.pk}/', {'notes': 'Meet at 9'}, content_type='application/json')
        self.assertEqual((edited.status_code, edited.json()['notes']), (200, 'Meet at 9'))

    def test_ftp_and_weight_need_consent_to_be_saved_again(self):
        path = f'/api/athletes/{self.athlete.pk}/'
        before = self.client.get(path).json()['consent_stamp']
        self.assertTrue(before)
        self.withdraw()
        patch_profile = lambda body: self.client.patch(path, body, content_type='application/json')
        for body in ({'ftp': 293}, {'weight_kg': 68.5}, {'performance_data_confirmed': True}):   # a form left open
            self.assertEqual(patch_profile({'name': 'Rider', **body}).status_code, 400, body)
        self.assertEqual(patch_profile({'name': 'New name', 'ftp': 250, 'weight_kg': 75}).status_code, 200)
        start = self.start.isoformat()
        self.assertEqual(self.post('/api/training-week/ftp/', {'start': start, 'ftp': 293}).status_code, 403)
        self.assertEqual(self.post('/api/training-week/generate/', {'start': start, 'ftp': 293}).status_code, 403)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.name, self.athlete.ftp, self.athlete.weight_kg, self.athlete.plan_ftp), ('New name', 250, 75, None))
        self.post('/api/account/health-consent/', {'consent': True})
        # A page opened before the withdrawal still can't, with or without the stamp it was given.
        entered = {'ftp': 280, 'weight_kg': 70, 'performance_data_confirmed': True, 'threshold_hr': 165}
        week_ftp = {'start': start, 'ftp': 293}
        for sent in ({}, {'consent_stamp': before}, {'consent_stamp': None}):
            for field, value in entered.items():
                self.assertEqual(patch_profile({'name': 'Rider', field: value, **sent}).status_code, 409, field)
            for path_ in ('/api/training-week/ftp/', '/api/training-week/generate/'):
                self.assertEqual(self.post(path_, {**week_ftp, **sent}).status_code, 409)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.name, self.athlete.ftp, self.athlete.plan_ftp, self.athlete.training_zones), ('New name', 250, None, None))
        self.assertEqual(patch_profile({'name': 'Newer name', 'ftp': 250, 'threshold_hr': None}).status_code, 200)   # nothing of the kind
        now = self.client.get(path).json()['consent_stamp']
        self.assertEqual(self.client.get(f'/api/training-week/?start={start}').json()['consent_stamp'], now)
        self.assertEqual(self.post('/api/training-week/ftp/', {**week_ftp, 'consent_stamp': now}).status_code, 200)
        self.assertEqual(patch_profile({**entered, 'consent_stamp': now}).status_code, 200)
        # Nor can that page clear what was entered since.
        self.post('/api/training-week/ftp/', {**week_ftp, 'consent_stamp': now})
        for sent in ({}, {'consent_stamp': before}):
            self.assertEqual(patch_profile({'threshold_hr': None, **sent}).status_code, 409)
            self.assertEqual(self.post('/api/training-week/generate/', {'start': start, 'ftp': None, **sent}).status_code, 409)
        self.athlete.refresh_from_db()
        self.assertEqual((self.athlete.plan_ftp, self.athlete.training_zones['threshold_hr']), (293, 165))
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.setting_on('ftp', timezone.now() - timedelta(days=400)), (280, None))
