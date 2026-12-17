"""Previewing changes to the next four weeks: the saved plan and the plan with sessions moved, skipped or
shortened, side by side for planned load, fitness, fatigue and form, from the same recorded rides. Nothing is
saved; each change names the existing edit that applies it."""
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.season_analysis import planned_load, season_load
from training.tests.test_weekly_plan import WEEK, WeekApiTests

TODAY = date(2026, 10, 4)
UTC = dt_timezone.utc
NOW = datetime.combine(TODAY, time(6), UTC)


def at(now):
    return patch('training.views.plan_preview.timezone.now', return_value=now)


class PlanPreviewTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('p@example.com', email='p@example.com', password='x')
        self.athlete = Athlete.objects.create(user=user, name='P', health_data_consent_at=timezone.now())
        for offset in range(1, 43):   # six weeks of load 40 a day
            Activity.objects.create(athlete=self.athlete, name='Ride', sport_type='Ride', duration_seconds=3600,
                                    distance_km=30, training_load=40,
                                    started_at=datetime.combine(TODAY - timedelta(days=offset), time(9), UTC))
        self.client.force_login(user)

    def workout(self, offset, name='Ride', **kw):
        kw.setdefault('workout_type', 'Endurance'); kw.setdefault('duration_minutes', 60); kw.setdefault('target_intensity', 0.7)
        return Workout.objects.create(athlete=self.athlete, scheduled_date=TODAY + timedelta(days=offset), name=name, **kw)

    def preview(self, changes=(), now=NOW):
        with at(now):
            return self.client.post('/api/plan-preview/', {'changes': list(changes)}, content_type='application/json')

    def test_without_changes_both_plans_match_the_saved_projection(self):
        for offset in range(0, 28, 2):
            self.workout(offset)
        self.workout(28, 'After the window')
        body = self.preview().json()
        self.assertTrue(body['history'])
        self.assertEqual(body['start'], TODAY.isoformat())
        self.assertEqual(body['end'], (TODAY + timedelta(days=27)).isoformat())
        self.assertEqual(len(body['sessions']), 14)   # the 29th day is outside the four weeks
        self.assertEqual(body['saved'], body['proposed'])
        self.assertEqual(body['changes'], [])
        self.assertEqual(body['saved']['planned_load'], round(14 * planned_load(60, 0.7, 'Endurance')))
        self.assertEqual([w['planned_load'] for w in body['saved']['weeks']], [round(planned_load(60, 0.7, 'Endurance') * n) for n in (4, 3, 4, 3)])
        # The same model This Week and Training analysis use, over the same dates.
        season = season_load(self.athlete, TODAY, NOW, UTC, until=TODAY + timedelta(days=28), start=TODAY - timedelta(days=1),
                             pending_today=True)
        last = next(p for p in season['days'] if p['date'] == body['end'])
        self.assertEqual(body['saved']['end'], {'fitness': last['fitness'], 'fatigue': last['fatigue'], 'form': last['form']})

    def test_skipping_lowers_load_and_fitness_from_the_same_start_and_saves_nothing(self):
        rides = [self.workout(offset) for offset in range(0, 28)]
        body = self.preview([{'workout_id': w.pk, 'action': 'skip'} for w in rides[7:14]]).json()
        saved, proposed = body['saved'], body['proposed']
        self.assertEqual(saved['start'], proposed['start'])
        self.assertLess(proposed['planned_load'], saved['planned_load'])
        self.assertLess(proposed['end']['fitness'], saved['end']['fitness'])
        self.assertGreater(proposed['weeks'][1]['form'], saved['weeks'][1]['form'])   # fresher after a week off
        self.assertEqual(proposed['weeks'][1]['planned_load'], 0)
        self.assertEqual(saved['weeks'][0], proposed['weeks'][0])
        self.assertEqual({c['apply']['kind'] for c in body['changes']}, {'remove'})
        self.assertEqual(Workout.objects.filter(athlete=self.athlete).count(), 28)

    def test_skipping_everything_still_projects_the_drop(self):
        ride = self.workout(3)
        body = self.preview([{'workout_id': ride.pk, 'action': 'skip'}]).json()
        self.assertEqual(body['proposed']['planned_load'], 0)
        self.assertLess(body['proposed']['end']['fitness'], body['saved']['end']['fitness'])

    def test_a_move_keeps_the_load_and_says_how_to_apply_it_and_any_conflict(self):
        ride = self.workout(2)
        target = TODAY + timedelta(days=20)
        Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences={'date_exceptions': [
            {'id': 'trip', 'start': target.isoformat(), 'end': target.isoformat(), 'hours': None, 'note': ''}]})
        body = self.preview([{'workout_id': ride.pk, 'action': 'move', 'date': target.isoformat()}]).json()
        self.assertEqual(body['proposed']['planned_load'], body['saved']['planned_load'])
        self.assertEqual(body['proposed']['weeks'][0]['planned_load'], 0)
        change = body['changes'][0]
        self.assertEqual((change['action'], change['new_date']), ('move', target.isoformat()))
        self.assertEqual(change['apply'], {'kind': 'workout', 'fields': {'scheduled_date': target.isoformat()}})
        self.assertEqual(change['conflict']['reason'], 'blocked')
        ride.refresh_from_db()
        self.assertEqual(ride.scheduled_date, TODAY + timedelta(days=2))

    def test_shortening_a_workout_without_steps_keeps_three_quarters(self):
        ride = self.workout(1, duration_minutes=80)
        session = self.preview().json()['sessions'][0]
        self.assertEqual(session['shorten'], [{'key': 'shorter', 'minutes': 60, 'load': round(planned_load(60, 0.7, 'Endurance'), 1)}])
        body = self.preview([{'workout_id': ride.pk, 'action': 'shorten', 'option': 'shorter'}]).json()
        change = body['changes'][0]
        self.assertEqual((change['minutes'], change['new_minutes']), (80, 60))
        self.assertEqual(change['apply'], {'kind': 'workout', 'fields': {'duration_minutes': 60}})
        self.assertEqual(body['proposed']['planned_load'], round(planned_load(60, 0.7, 'Endurance')))

    def test_a_workout_with_its_own_steps_or_unknown_option_cannot_be_shortened(self):
        stepped = self.workout(1, structure={'steps': []})
        self.assertEqual(self.preview().json()['sessions'][0]['shorten'], [])
        response = self.preview([{'workout_id': stepped.pk, 'action': 'shorten', 'option': 'shorter'}])
        self.assertEqual(response.status_code, 400)

    def test_sessions_with_no_load_estimate_are_flagged(self):
        self.workout(1, target_intensity=0, name='No target')
        self.workout(2)
        sessions = self.preview().json()['sessions']
        self.assertIsNone(sessions[0]['load'])
        self.assertIsNotNone(sessions[1]['load'])

    def test_only_upcoming_planned_sessions_in_the_window_can_change(self):
        ride = self.workout(1)
        other_user = get_user_model().objects.create_user('o@example.com', email='o@example.com', password='x')
        theirs = Workout.objects.create(athlete=Athlete.objects.create(user=other_user, name='O'), scheduled_date=TODAY,
                                        name='Theirs', workout_type='Endurance')
        draft = self.workout(2, is_draft=True)
        done = self.workout(3, status='completed')
        past = self.workout(-1)
        for workout in (theirs, draft, done, past):
            self.assertEqual(self.preview([{'workout_id': workout.pk, 'action': 'skip'}]).status_code, 400)
        late = (TODAY + timedelta(days=28)).isoformat()
        self.assertEqual(self.preview([{'workout_id': ride.pk, 'action': 'move', 'date': late}]).status_code, 400)
        self.assertEqual(self.preview([{'workout_id': ride.pk, 'action': 'move', 'date': (TODAY - timedelta(days=1)).isoformat()}]).status_code, 400)
        self.assertEqual(self.preview([{'workout_id': ride.pk, 'action': 'skip'}, {'workout_id': ride.pk, 'action': 'skip'}]).status_code, 400)
        self.assertEqual(self.preview([{'workout_id': ride.pk, 'action': 'delete'}]).status_code, 400)
        self.assertEqual(self.client.post('/api/plan-preview/', {'changes': 'x'}, content_type='application/json').status_code, 400)

    def test_no_recorded_rides_compares_planned_load_only(self):
        Activity.objects.filter(athlete=self.athlete).delete()
        ride = self.workout(1)
        body = self.preview([{'workout_id': ride.pk, 'action': 'skip'}]).json()
        self.assertFalse(body['history'])
        self.assertIsNone(body['saved']['end'])
        self.assertEqual(body['proposed']['planned_load'], 0)
        self.assertGreater(body['saved']['planned_load'], 0)

    def save(self, changes, token=None, now=NOW):
        token = token or self.preview(changes, now).json()['plan_token']
        with at(now):
            return self.client.post('/api/plan-preview/save/', {'changes': list(changes), 'plan_token': token},
                                    content_type='application/json')

    def test_the_token_changes_with_the_plan_availability_or_where_a_session_was_sent(self):
        ride = self.workout(1)
        token = self.preview().json()['plan_token']
        self.assertEqual(self.preview().json()['plan_token'], token)
        for update in ({'duration_minutes': 90}, {'garmin_workout_id': 'g-1'}):
            Workout.objects.filter(pk=ride.pk).update(**update)
            changed = self.preview().json()['plan_token']
            self.assertNotEqual(changed, token)
            token = changed
        Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences={'date_exceptions': [
            {'id': 'x', 'start': TODAY.isoformat(), 'end': TODAY.isoformat(), 'hours': 1, 'note': ''}]})
        self.assertNotEqual(self.preview().json()['plan_token'], token)

    def test_saving_makes_every_change_together(self):
        skip, move, shorten = self.workout(1, 'Skip'), self.workout(2, 'Move'), self.workout(3, 'Shorten', duration_minutes=80)
        target = TODAY + timedelta(days=9)
        changes = [{'workout_id': skip.pk, 'action': 'skip'},
                   {'workout_id': move.pk, 'action': 'move', 'date': target.isoformat()},
                   {'workout_id': shorten.pk, 'action': 'shorten', 'option': 'shorter'}]
        proposed = self.preview(changes).json()['proposed']
        response = self.save(changes)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()['saved'], 3)
        self.assertFalse(Workout.objects.filter(pk=skip.pk).exists())
        move.refresh_from_db(); shorten.refresh_from_db()
        self.assertEqual((move.scheduled_date, shorten.duration_minutes), (target, 60))
        self.assertEqual(self.preview().json()['saved'], proposed)   # what was previewed is now the plan

    def test_a_plan_changed_since_the_preview_saves_nothing(self):
        ride, other = self.workout(1), self.workout(2)
        changes = [{'workout_id': ride.pk, 'action': 'skip'}]
        token = self.preview(changes).json()['plan_token']
        Workout.objects.filter(pk=other.pk).update(duration_minutes=30)
        response = self.save(changes, token)
        self.assertEqual(response.status_code, 409)
        self.assertTrue(Workout.objects.filter(pk=ride.pk).exists())
        self.assertEqual(self.save([], self.preview().json()['plan_token']).status_code, 400)
        # A token is good only for the changes it was previewed with, and only while the rides behind it stand.
        self.assertEqual(self.save(changes, self.preview().json()['plan_token']).status_code, 409)
        token = self.preview(changes).json()['plan_token']
        Activity.objects.create(athlete=self.athlete, name='New', sport_type='Ride', duration_seconds=3600, distance_km=30,
                                training_load=90, started_at=NOW - timedelta(hours=2))
        self.assertEqual(self.save(changes, token).status_code, 409)
        self.assertTrue(Workout.objects.filter(pk=ride.pk).exists())
        token = self.preview(changes).json()['plan_token']
        Activity.objects.filter(name='New').update(started_at=NOW - timedelta(days=30))   # same totals, another day
        self.assertEqual(self.save(changes, token).status_code, 409)
        token = self.preview(changes).json()['plan_token']
        Workout.objects.filter(pk=ride.pk).update(garmin_schedule_id='s-9')
        self.assertEqual(self.save(changes, token).status_code, 409)
        with at(NOW):
            missing = self.client.post('/api/plan-preview/save/', {'changes': changes}, content_type='application/json')
        self.assertEqual(missing.status_code, 400)

    def test_a_moved_workout_sent_to_garmin_is_marked_for_a_resend(self):
        ride = self.workout(1, garmin_workout_id='g-1', garmin_schedule_id='s-1')
        changes = [{'workout_id': ride.pk, 'action': 'move', 'date': (TODAY + timedelta(days=4)).isoformat()}]
        with patch('training.services.plan_preview.garmin.sync_change', return_value='updated') as sync:
            body = self.save(changes).json()
        self.assertEqual(body['garmin_sync'], {str(ride.pk): 'updated'})
        self.assertEqual(sync.call_args[0][0].pk, ride.pk)

    def test_needs_consent_and_a_signed_in_rider(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.preview().status_code, 403)
        self.client.logout()
        self.assertIn(self.preview().status_code, (401, 403))


class GeneratedSessionPreviewTests(WeekApiTests):
    """Weekly-plan sessions shorten with the plan's own swaps and move within their week through its session edit."""

    def setUp(self):
        super().setUp()
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=timezone.now())

    def preview(self, changes=()):
        with at(datetime.combine(WEEK, time(6), UTC)):
            return self.client.post('/api/plan-preview/', {'changes': list(changes)}, content_type='application/json')

    def test_a_shortened_session_previews_what_the_session_edit_then_saves(self):
        self.generate()
        body = self.preview().json()
        session = next(s for s in body['sessions'] if s['generated'] and s['shorten'])
        option = session['shorten'][0]
        preview = self.preview([{'workout_id': session['id'], 'action': 'shorten', 'option': option['key']}]).json()
        change = preview['changes'][0]
        self.assertEqual(change['apply']['kind'], 'session')
        self.assertEqual(preview['proposed']['planned_load'],
                         round(body['saved']['planned_load'] - (session['load'] or 0) + (option['load'] or 0)))
        changes = [{'workout_id': session['id'], 'action': 'shorten', 'option': option['key']}]
        with at(datetime.combine(WEEK, time(6), UTC)):
            response = self.client.post('/api/plan-preview/save/', {'changes': changes, 'plan_token': preview['plan_token']},
                                        content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Workout.objects.get(pk=session['id']).duration_minutes, option['minutes'])
        self.assertEqual(self.preview().json()['saved']['planned_load'], preview['proposed']['planned_load'])

    def test_a_move_inside_its_week_uses_the_session_edit_and_outside_it_the_workout_edit(self):
        self.generate()
        session = next(s for s in self.preview().json()['sessions'] if s['generated'] and s['date'] < (WEEK + timedelta(days=6)).isoformat())
        inside, outside = WEEK + timedelta(days=6), WEEK + timedelta(days=10)
        change = self.preview([{'workout_id': session['id'], 'action': 'move', 'date': inside.isoformat()}]).json()['changes'][0]
        self.assertEqual(change['apply'], {'kind': 'session', 'action': 'move', 'value': inside.isoformat()})
        change = self.preview([{'workout_id': session['id'], 'action': 'move', 'date': outside.isoformat()}]).json()['changes'][0]
        self.assertEqual(change['apply'], {'kind': 'workout', 'fields': {'scheduled_date': outside.isoformat()}})
