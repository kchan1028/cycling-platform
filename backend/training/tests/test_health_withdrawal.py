"""Withdrawing training data consent also clears FTP, weight and every saved figure worked out from the rides."""
import json
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, PastGoal, WeeklySummary, Workout
from training.services.challenges import athlete_today
from training.services.coaching.persist import generate, week_start_for
from training.services.coaching.sessions import _instruction
from training.services.health_withdrawal import OWN_NUMBERS_TEXT, _notes_without_figures

HR_ZONES = [[0, 121], [121, 147], [147, 163], [163, 179], [179, None]]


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
            response = self.client.post('/api/account/health-consent/', {'consent': False}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.athlete.refresh_from_db()

    def post(self, path, body):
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
        # One still to ride, with a comment on its own line, one inside the first line and an edited HR line.
        ahead = self.athlete.workouts.filter(training_week__week_start__gt=self.start, notes__contains='Power: ').exclude(structure=None).first()
        ahead.notes = 'Bring a jacket\n' + ahead.notes.replace('\nHR: ', ' (with Sam)\nHR: about ') + ', stay low'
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
            self.assertEqual(workout.plan['why'], '')
        ridden.refresh_from_db()
        self.assertIn('My own note', ridden.notes)
        ahead.refresh_from_db()
        for typed in ('Bring a jacket\n', ' (with Sam)\nHR: about ', ', stay low'):
            self.assertIn(typed, ahead.notes)
        week = self.client.get('/api/training-week/', {'start': old_start.isoformat()})   # the page still opens
        self.assertEqual(week.status_code, 200)

    def test_a_steps_instruction_loses_its_bpm_and_watts_in_every_target_mode(self):
        for mode in ('power', 'hr', 'rpe'):
            text = _instruction('tempo', {'mode': mode, 'hr_zones': HR_ZONES, 'ftp': 293}, 'Even pacing.')
            self.assertRegex(text, 'bpm| W ')
            self.assertEqual(OWN_NUMBERS_TEXT.sub('', text), 'Even pacing. RPE 5–6/10.')

    PACING = ('Pacing plan for Hill: about 45 min at 266 W average, from CP 281 W and W′ 19.4 kJ, '
              'keeping 2.5 kJ of W′ for the finish.')

    def test_edited_pacing_notes_lose_the_figures_and_keep_the_words(self):
        typed = '\nLap 2: hold 240 W average\nPrevious test: CP 250 W and W′ 18 kJ'
        for old, new in (('average, from', 'average, calm, from'), ('CP 281 W and', 'CP 281 W (tested Tuesday) and'),
                         ('at 266 W', '(calm) at 266 W'), (' at 266 W', '\nat 266 W'), ('W average', 'W\naverage'),
                         (', keeping', ',\nkeeping'), ('W′ 19.4 kJ', 'also W′ 19.4 kJ'),
                         ('W average', 'W avg'), ('266 W average', '266W'), (' of W′ for the finish.', ''), ('CP 281 W', 'threshold 281 W')):
            cleaned = _notes_without_figures('CP 244 W last year\n' + self.PACING.replace(old, new) + typed, {'race_pacing_event': 5})
            self.assertNotRegex(cleaned, r'266|281|19\.4|2\.5 kJ', new)
            self.assertTrue(cleaned.startswith('CP 244 W last year\n'), cleaned)
            self.assertTrue(cleaned.endswith(typed), cleaned)

    def test_notes_that_replaced_the_pacing_sentence_stay(self):
        for notes in ('Lap 2: hold 240 W average', 'CP 250 W and W′ 18 kJ last year\nEat early, 900 kJ before lap 3'):
            self.assertEqual(_notes_without_figures(notes, {'race_pacing_event': 5}), notes)
        headless = self.PACING.split(': about ')[1]
        self.assertEqual(_notes_without_figures('Lap 2: hold 240 W\n' + headless, {'race_pacing_event': 5}),
                         'Lap 2: hold 240 W\n45 min at average, from CP and W′, keeping of W′ for the finish.')

    def test_edited_session_notes_lose_only_the_plans_figures(self):
        plan = {'session_type': 'tempo', 'params': {}, 'guidance': {
            'summary': '2 × 20 min · 147–163 bpm', 'hr': '147–163 bpm (from your heart-rate zones)',
            'power': '76–90% FTP (223–264 W) from your Profile FTP of 293 W'}}
        typed = ('RPE: 5–6/10\nCoach · hold 150–180 W seated\nHold 293 W on the climb, 147–163 bpm\n'
                 'Last time I held 1293 W')
        self.assertEqual(_notes_without_figures(
            '2 × 20 min easy start · 147–163 bpm\n'
            'HR: 147–163 bpm seated\n'
            'Power: 76–90% FTP (223–264 W, indoors)\nfrom your Profile FTP of 293 W, stay low\n' + typed, plan),
            '2 × 20 min easy start · \n'
            'HR:  seated\n'
            'Power: 76–90% FTP (, indoors)\nfrom your Profile FTP of , stay low\n' + typed)
        for line in ('Power: sprint at 1293 W', 'Power: 1223–264 W', 'HR: 1147–163 bpm'):
            self.assertEqual(_notes_without_figures(line, plan), line)
        for line in ('HR: 147-163 bpm', 'HR: 147–163bpm', 'HR: 147 - 163', 'HR: 147 to 163 BPM', 'Power: FTP 293W', 'Power: of 293 watts',
                     'Power: 223-264W', 'Power: FTP is 293.'):
            self.assertNotRegex(_notes_without_figures(line, plan), r'147|163|293|223|264', line)
        # Unedited, with the same numbers typed below.
        whole = ('2 × 20 min · 147–163 bpm\nHR: 147–163 bpm (from your heart-rate zones)\n'
                 'Power: 76–90% FTP (223–264 W) from your Profile FTP of 293 W\n')
        cleaned = _notes_without_figures(whole + typed, plan)
        self.assertTrue(cleaned.endswith('\n' + typed), cleaned)
        self.assertNotRegex(cleaned.removesuffix(typed), r'bpm|\d W')

    def test_race_pacing_loses_its_watts_and_a_riders_own_workout_is_left_alone(self):
        steps = {'version': 1, 'steps': [{'kind': 'work', 'label': 'Climb', 'instruction': '', 'cadence': None, 'ramp': False,
                                          'duration': {'type': 'distance', 'meters': 900},
                                          'target': {'type': 'power_watts', 'low': 270, 'high': 280}}]}
        day = self.today + timedelta(days=3)
        pacing = Workout.objects.create(athlete=self.athlete, scheduled_date=day, name='Race pacing: Hill', workout_type='Race',
                                        structure=steps, notes=self.PACING + ' Eat early.\nSam starts at 9.', plan={'race_pacing_event': 5},
                                        race_pacing_snapshot={'sections': [1]}, wahoo_workout_id='9', wahoo_sent_snapshot={'notes': 'CP 281 W'})
        own = Workout.objects.create(athlete=self.athlete, scheduled_date=day, name='Mine', workout_type='Tempo', structure=steps, notes='Hold 270 W')
        self.withdraw()
        pacing.refresh_from_db(); own.refresh_from_db()
        self.assertEqual((pacing.structure['steps'][0]['target'], pacing.notes, pacing.race_pacing_snapshot, pacing.wahoo_sent_snapshot),
                         ({'type': 'none'}, 'Eat early.\nSam starts at 9.', None, {}))
        self.assertEqual((own.structure, own.notes), (steps, 'Hold 270 W'))

    def test_ftp_and_weight_need_consent_to_be_saved_again(self):
        self.withdraw()
        path = f'/api/athletes/{self.athlete.pk}/'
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
        self.assertEqual(patch_profile({'ftp': 280, 'weight_kg': 70, 'performance_data_confirmed': True}).status_code, 200)
        self.athlete.refresh_from_db()
        self.assertEqual(self.athlete.setting_on('ftp', timezone.now() - timedelta(days=400)), (280, None))
