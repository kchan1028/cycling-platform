"""Suggested changes after a missed or changed ride: proposed with a reason,
applied only when the rider chooses, never touching completed sessions or the
rider's own workouts."""
from datetime import datetime, time, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, DailyCheckIn, TrainingWeek, Workout
from training.services.interval_results import save as save_interval_result
from training.tests.test_weekly_plan import WEEK, WeekApiTests, d


class WeekSuggestionTests(WeekApiTests):
    def at(self, offset):
        """Pretend today is WEEK + offset."""
        return patch('training.views.training_week.timezone.localdate', return_value=d(offset))

    def read(self, offset):
        with self.at(offset):
            return self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()

    def apply(self, offset, keys):
        with self.at(offset):
            return self.client.post('/api/training-week/suggestions/apply/', {'start': WEEK.isoformat(), 'keys': keys},
                                    content_type='application/json')

    def generated(self):
        return list(Workout.objects.filter(training_week__isnull=False).order_by('scheduled_date', 'id'))

    def hard_session(self):
        return next(w for w in self.generated() if (w.plan or {}).get('hard'))

    def test_no_suggestions_when_the_week_is_on_track(self):
        self.generate()
        self.assertEqual(self.read(0)['suggestions'], [])

    def test_missed_hard_session_is_offered_on_a_later_easy_day(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1          # the day after it, nothing recorded
        suggestions = self.read(offset)['suggestions']
        self.assertEqual(len(suggestions), 1)
        s = suggestions[0]
        target = Workout.objects.get(pk=s['workout_id'])
        self.assertGreater(target.scheduled_date, hard.scheduled_date)
        self.assertEqual((s['action'], s['value']), ('replace', hard.plan['session_type']))
        self.assertIn('wasn’t recorded', s['reason'])
        self.assertIn(target.plan['session_type'], ('endurance', 'endurance_cadence', 'recovery'))

    def test_a_missed_session_is_not_moved_to_an_easy_day_or_one_too_short(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        target = Workout.objects.get(pk=self.read(offset)['suggestions'][0]['workout_id'])
        weekday = target.scheduled_date.weekday()
        for setting in ({'day_kinds': ['easy' if d == weekday else 'either' for d in range(7)]},
                        {'day_hours': [0.5 if d == weekday else None for d in range(7)]}):
            Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences=setting)
            offered = {s['workout_id'] for s in self.read(offset)['suggestions']}
            self.assertNotIn(target.id, offered, setting)

    def test_nothing_changes_until_applied_and_then_it_is_not_suggested_again(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        s = self.read(offset)['suggestions'][0]
        before = Workout.objects.get(pk=s['workout_id']).plan['session_type']
        self.assertNotEqual(before, s['value'])                  # reading changed nothing
        response = self.apply(offset, [s['key']]).json()
        self.assertEqual((response['applied'], response['skipped']), ([s['key']], []))
        self.assertEqual(Workout.objects.get(pk=s['workout_id']).plan['session_type'], s['value'])
        self.assertEqual(response['suggestions'], [])

    def test_ride_that_ran_long_eases_the_next_days_hard_session(self):
        self.generate()
        hard = self.hard_session()
        before = next(w for w in self.generated() if w.scheduled_date == hard.scheduled_date - timedelta(days=1)
                      and w.workout_type not in ('Rest', 'Strength'))
        ride = Activity.objects.create(athlete=self.athlete, name='Big day', sport_type='Ride',
                                       started_at=timezone.make_aware(datetime.combine(before.scheduled_date, time(9))),
                                       duration_seconds=(before.duration_minutes + 90) * 60)
        Workout.objects.filter(pk=before.pk).update(completed_activity=ride, status='completed')
        offset = (hard.scheduled_date - WEEK).days               # the hard day itself, still to come
        s = next(x for x in self.read(offset)['suggestions'] if x['key'].startswith('ranlong:'))
        self.assertEqual((s['workout_id'], s['value']), (hard.id, 'endurance'))
        self.assertIn('90 min longer', s['reason'])

    def test_completed_and_own_workouts_are_never_changed(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        own = Workout.objects.create(athlete=self.athlete, scheduled_date=d(min(6, offset + 1)), name='Mine',
                                     workout_type='Endurance', duration_minutes=45, target_intensity=0.6)
        ids = {s['workout_id'] for s in self.read(offset)['suggestions']}
        self.assertNotIn(own.id, ids)
        done = {w.id for w in Workout.objects.filter(completed_activity__isnull=False)}
        self.assertFalse(ids & done)

    def test_stale_or_unknown_keys_are_skipped(self):
        self.generate()
        response = self.apply(0, ['missed:1:2:2026-10-08:endurance:vo2']).json()
        self.assertEqual((response['applied'], response['skipped']), ([], ['missed:1:2:2026-10-08:endurance:vo2']))

    def test_apply_needs_a_list_and_an_existing_week(self):
        self.assertEqual(self.apply(0, 'nope').status_code, 400)
        self.assertEqual(self.apply(0, []).status_code, 404)

    def test_a_session_marked_complete_in_calendar_is_never_a_target(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        target = Workout.objects.get(pk=self.read(offset)['suggestions'][0]['workout_id'])
        Workout.objects.filter(pk=target.pk).update(status='completed')
        self.assertNotIn(target.id, {s['workout_id'] for s in self.read(offset)['suggestions']})

    def test_a_changed_suggestion_cant_be_applied_under_the_old_key(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        old = self.read(offset)['suggestions'][0]
        Workout.objects.filter(pk=hard.pk).update(plan={**hard.plan, 'session_type': 'vo2'})
        response = self.apply(offset, [old['key']]).json()
        self.assertEqual(response['skipped'], [old['key']])

    def test_ran_long_uses_the_day_the_ride_happened(self):
        self.generate()
        hard = self.hard_session()
        earlier = next(w for w in self.generated() if w.scheduled_date < hard.scheduled_date - timedelta(days=1)
                       and w.workout_type not in ('Rest', 'Strength'))
        ride = Activity.objects.create(athlete=self.athlete, name='Moved ride', sport_type='Ride',
                                       started_at=timezone.make_aware(datetime.combine(hard.scheduled_date - timedelta(days=1), time(9))),
                                       duration_seconds=(earlier.duration_minutes + 90) * 60)
        Workout.objects.filter(pk=earlier.pk).update(completed_activity=ride, status='completed')
        offset = (hard.scheduled_date - WEEK).days
        s = next(x for x in self.read(offset)['suggestions'] if x['key'].startswith('ranlong:'))
        self.assertEqual(s['workout_id'], hard.id)

    def test_a_target_moved_to_another_day_isnt_changed_under_the_old_approval(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        old = self.read(offset)['suggestions'][0]
        target = Workout.objects.get(pk=old['workout_id'])
        moved_to = d(5) if target.scheduled_date == d(6) else d(6)
        Workout.objects.filter(pk=target.pk).update(scheduled_date=moved_to)
        self.assertEqual(self.apply(offset, [old['key']]).json()['skipped'], [old['key']])

    def test_a_failed_marker_rolls_back_the_replacement_and_garmin_isnt_touched(self):
        from training.services.coaching import adjustments
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        s = self.read(offset)['suggestions'][0]
        before = Workout.objects.get(pk=s['workout_id']).plan['session_type']
        real_save = Workout.save

        def failing_marker(instance, *args, **kwargs):
            if kwargs.get('update_fields') == ['plan'] and instance.pk == hard.id:
                raise RuntimeError('database went away')
            return real_save(instance, *args, **kwargs)

        with patch.object(Workout, 'save', failing_marker), \
             patch('training.services.garmin.sync_change') as sync, self.assertRaises(RuntimeError):
            adjustments.apply(hard.training_week, [s['key']], d(offset))
        self.assertEqual(Workout.objects.get(pk=s['workout_id']).plan['session_type'], before)
        sync.assert_not_called()

    def test_leaving_one_suggestion_out_doesnt_block_another(self):
        from training.services.coaching import adjustments
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        suggestions = self.read(offset)['suggestions']
        for s in suggestions:   # each one applies on its own
            self.assertTrue(adjustments._still_valid(s['key'], hard.training_week, d(offset)))

    def test_a_target_edited_since_the_preview_isnt_changed(self):
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        old = self.read(offset)['suggestions'][0]
        target = Workout.objects.get(pk=old['workout_id'])
        Workout.objects.filter(pk=target.pk).update(plan={**target.plan, 'session_type': 'recovery'
                                                          if target.plan['session_type'] != 'recovery' else 'endurance'})
        self.assertEqual(self.apply(offset, [old['key']]).json()['skipped'], [old['key']])

    def test_no_make_up_on_the_day_after_a_ride_that_ran_long(self):
        from training.services.coaching import adjustments
        self.generate()
        hard = self.hard_session()
        offset = (hard.scheduled_date - WEEK).days + 1
        s = self.read(offset)['suggestions'][0]
        target = Workout.objects.get(pk=s['workout_id'])
        # Any earlier session, ridden long on the day before the target.
        before = next(w for w in self.generated() if w.pk not in (hard.pk, target.pk)
                      and w.workout_type not in ('Rest', 'Strength') and not (w.plan or {}).get('hard'))
        ride = Activity.objects.create(athlete=self.athlete, name='Long one', sport_type='Ride',
                                       started_at=timezone.make_aware(datetime.combine(target.scheduled_date - timedelta(days=1), time(9))),
                                       duration_seconds=(before.duration_minutes + 90) * 60)
        Workout.objects.filter(pk=before.pk).update(completed_activity=ride, status='completed')
        later = offset
        self.assertNotIn(target.id, {x['workout_id'] for x in self.read(later)['suggestions'] if x['key'].startswith('missed:')})


    # Sick or injured: the pause replaces every other suggestion.
    def sick(self, offset, status='sick'):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=timezone.now())
        DailyCheckIn.objects.update_or_create(athlete=self.athlete, date=d(offset), defaults={'status': status})

    def test_while_sick_every_upcoming_hard_session_is_offered_as_recovery(self):
        self.generate()
        hard = [w for w in self.generated() if (w.plan or {}).get('hard')]
        self.sick(0)
        suggestions = self.read(0)['suggestions']
        self.assertEqual(sorted(s['workout_id'] for s in suggestions), sorted(w.id for w in hard))
        self.assertTrue(all(s['value'] == 'recovery' and 'The training pause is still open' in s['reason'] for s in suggestions))
        response = self.apply(0, [suggestions[0]['key']]).json()
        self.assertEqual(response['applied'], [suggestions[0]['key']])
        self.assertEqual(Workout.objects.get(pk=suggestions[0]['workout_id']).plan['session_type'], 'recovery')

    def test_once_well_again_a_stale_pause_suggestion_cannot_apply(self):
        self.generate()
        self.sick(0)
        key = self.read(0)['suggestions'][0]['key']
        self.sick(0, status='well')
        self.assertEqual(self.apply(0, [key]).json()['skipped'], [key])

    def test_the_return_offers_easier_sessions_without_reusing_pause_keys(self):
        self.generate()
        self.sick(-12)
        pause = self.read(0)['suggestions'][0]['key']
        self.sick(0, status='well')
        suggestions = self.read(0)['suggestions']
        self.assertTrue(suggestions)
        self.assertTrue(all(s['key'].startswith('illness_return:') and s['value'] == 'recovery' for s in suggestions))
        self.assertEqual(self.apply(0, [pause]).json()['skipped'], [pause])

    def test_a_missed_session_suggestion_shown_before_the_rider_fell_sick_is_not_applied(self):
        self.generate()
        offset = (self.hard_session().scheduled_date - WEEK).days + 1
        key = self.read(offset)['suggestions'][0]['key']
        self.sick(offset)
        self.assertEqual(self.apply(offset, [key]).json()['skipped'], [key])

    def test_without_consent_check_ins_do_not_pause_the_plan(self):
        self.generate()
        self.sick(0)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.read(0)['suggestions'], [])

class AdaptiveWeekTests(TestCase):
    at = WeekSuggestionTests.at

    def setUp(self):
        user = get_user_model().objects.create_user('adaptive-rider')
        self.athlete = Athlete.objects.create(user=user, name='Rider', health_data_consent_at=timezone.now())
        self.client.force_login(user)
        self.other = get_user_model().objects.create_user('adaptive-coach')

    def sessions_across_weeks(self):
        first = TrainingWeek.objects.create(athlete=self.athlete, week_start=WEEK)
        second = TrainingWeek.objects.create(athlete=self.athlete, week_start=d(7))
        fields = dict(athlete=self.athlete, name='Threshold repeats', workout_type='Threshold',
                      plan={'session_type': 'threshold', 'hard': True}, duration_minutes=15)
        return [Workout.objects.create(training_week=week, scheduled_date=d(day), **fields)
                for week, day in ((first, 5), (second, 7), (second, 10))]

    def next_week(self):
        with self.at(6):
            return self.client.get('/api/training-week/', {'start': d(7).isoformat()}).json()

    def record(self, source, *, below=0, within=0, above=0):
        if not source.completed_activity_id:
            source.completed_activity = Activity.objects.create(
                athlete=self.athlete, name='Track session', sport_type='Ride', duration_seconds=900,
                started_at=timezone.make_aware(datetime.combine(d(5), time(12))),
            )
            source.status = 'completed'
            source.save(update_fields=['completed_activity', 'status'])
        intervals = [{'step': {'kind': 'work', 'duration': {'seconds': 600}}, 'target_bands': {'power': {}},
                      'target_time': {'power': {'below_seconds': below, 'within_seconds': within, 'above_seconds': above}}}]
        now = timezone.now()
        save_interval_result(source, source.completed_activity, intervals, 'fit', 0, self.athlete.health_data_consent_at, now)

    def test_missed_session_in_prior_week_eases_only_first_similar_session(self):
        source, target, later = self.sessions_across_weeks()
        suggestion, = self.next_week()['suggestions']
        self.assertEqual(suggestion['workout_id'], target.id)
        self.assertIn('was missed', suggestion['reason'])
        target.refresh_from_db()
        self.assertEqual(target.plan['session_type'], 'threshold')
        with self.at(6):
            result = self.client.post('/api/training-week/suggestions/apply/',
                                      {'start': d(7).isoformat(), 'keys': [suggestion['key']]},
                                      content_type='application/json').json()
        self.assertEqual(result['applied'], [suggestion['key']])
        self.assertEqual(result['suggestions'], [])
        source.refresh_from_db()
        later.refresh_from_db()
        self.assertEqual(source.plan, {'session_type': 'threshold', 'hard': True})
        self.assertEqual(later.plan['session_type'], 'threshold')

    def test_below_target_requires_coverage_and_only_the_active_coach_can_apply(self):
        source, target, _ = self.sessions_across_weeks()
        self.record(source, below=300)
        self.assertEqual(self.next_week()['suggestions'], [])
        self.record(source, above=600)
        self.assertEqual(self.next_week()['suggestions'], [])
        self.record(source, below=480, within=120)
        coach = Athlete.objects.create(user=self.other, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        suggestion, = self.next_week()['suggestions']
        self.assertEqual(suggestion['ride_id'], source.completed_activity_id)
        self.assertEqual(suggestion['workout_id'], target.id)
        self.assertTrue(suggestion['coach_review'])
        path = f'/api/coach/athletes/{self.athlete.id}'
        with self.at(6):
            rider = self.client.post('/api/training-week/suggestions/apply/',
                                     {'start': d(7).isoformat(), 'keys': [suggestion['key']]},
                                     content_type='application/json').json()
            self.assertEqual(rider['skipped'], [suggestion['key']])
            self.client.force_login(self.other)
            self.assertEqual(self.client.get(f'{path}/workouts/').json()['suggestions'], [suggestion])
            result = self.client.post(f'{path}/suggestions/apply/', {'keys': [suggestion['key']]},
                                      content_type='application/json').json()
        self.assertEqual(result['applied'], [suggestion['key']])
        target.refresh_from_db()
        source.refresh_from_db()
        self.assertEqual(target.plan['session_type'], 'endurance')
        self.assertEqual((source.plan['session_type'], source.status), ('threshold', 'completed'))
