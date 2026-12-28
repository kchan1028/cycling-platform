"""Moving or copying a block of workouts: the preview shows new dates, sessions already there, availability
conflicts and skipped sessions; applying it changes the whole block at once, only as previewed."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.views.coach import _snapshot


class WorkoutBlockTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.rider = Athlete.objects.create(user=User.objects.create_user('r', password='pw-12345678'), name='Rider')
        self.coach = Athlete.objects.create(user=User.objects.create_user('c', password='pw-12345678'), name='Coach',
                                            role='coach')
        self.today = timezone.now().date()
        self.day = lambda n: self.today + timedelta(days=n)
        self.client = Client(); self.client.force_login(self.rider.user)

    def workout(self, n, name, **kw):
        kw.setdefault('workout_type', 'Endurance'); kw.setdefault('duration_minutes', 60)
        return Workout.objects.create(athlete=self.rider, scheduled_date=self.day(n), name=name, **kw)

    def body(self, mode='move', start=1, end=7, new_start=15, **kw):
        return {'mode': mode, 'start': self.day(start).isoformat(), 'end': self.day(end).isoformat(),
                'new_start': self.day(new_start).isoformat(), **kw}

    def post(self, path, body, client=None):
        return (client or self.client).post(path, body, content_type='application/json')

    def preview(self, prefix='/api/', **kw):
        return self.post(f'{prefix}workout-blocks/preview/', self.body(**kw))

    def apply(self, prefix='/api/', **kw):
        token = self.preview(prefix, **kw).json()['preview_token']
        return self.post(f'{prefix}workout-blocks/', self.body(preview_token=token, **kw))

    def test_preview_shows_new_dates_existing_sessions_conflicts_and_skips_and_changes_nothing(self):
        tempo = self.workout(1, 'Tempo', structure={'steps': []}, target_intensity=.8)
        long = self.workout(3, 'Long', duration_minutes=180)
        ride = Activity.objects.create(athlete=self.rider, started_at=timezone.now(), duration_seconds=3600)
        linked = self.workout(2, 'Linked', completed_activity=ride)
        done = self.workout(4, 'Done', status='completed')
        there = self.workout(15, 'Club ride')
        self.rider.plan_preferences = {'date_exceptions': [
            {'id': 'trip', 'start': self.day(17).isoformat(), 'end': self.day(17).isoformat(), 'hours': 2, 'note': ''}]}
        self.rider.save()
        data = self.preview().json()
        self.assertEqual(data['shift_days'], 14)
        self.assertEqual([(p['id'], p['new_date']) for p in data['placements']],
                         [(tempo.id, self.day(15).isoformat()), (long.id, self.day(17).isoformat())])
        self.assertEqual([e['id'] for e in data['placements'][0]['existing']], [there.id])
        self.assertIsNone(data['placements'][0]['conflict'])
        self.assertEqual(data['placements'][1]['conflict']['reason'], 'too_long')
        self.assertEqual([(s['id'], s['reason']) for s in data['skipped']],
                         [(linked.id, 'ride_linked'), (done.id, 'completed')])
        self.assertEqual(Workout.objects.get(pk=tempo.pk).scheduled_date, self.day(1))
        self.assertTrue(data['preview_token'])

    def test_move_keeps_spacing_and_leaves_done_sessions(self):
        a, b = self.workout(1, 'A'), self.workout(4, 'B')
        done = self.workout(2, 'Done', status='completed')
        response = self.apply(new_start=8)
        self.assertEqual(response.status_code, 200)
        self.assertEqual({w['id']: w['scheduled_date'] for w in response.json()['workouts']},
                         {a.id: self.day(8).isoformat(), b.id: self.day(11).isoformat()})
        self.assertEqual(Workout.objects.get(pk=done.pk).scheduled_date, self.day(2))
        self.assertEqual([s['id'] for s in response.json()['skipped']], [done.id])

    def test_overlapping_move_counts_sessions_moving_away_as_gone(self):
        a, b = self.workout(1, 'A'), self.workout(2, 'B')
        data = self.preview(start=1, end=2, new_start=2).json()
        # B moves on to day 3, so A arrives on an empty day 2.
        self.assertEqual([p['existing'] for p in data['placements']], [[], []])

    def test_copy_keeps_targets_and_leaves_originals(self):
        source = self.workout(1, 'Tempo', structure={'steps': [{'kind': 'work'}]}, target_intensity=.82, notes='hold it',
                              plan={'session_type': 'tempo', 'made_up_on': '2026-01-01'},
                              garmin_workout_id='55', wahoo_workout_id='9')
        response = self.apply(mode='copy', new_start=10)
        self.assertEqual(response.status_code, 200)
        copy = Workout.objects.exclude(pk=source.pk).get()
        self.assertEqual((copy.scheduled_date, copy.structure, copy.target_intensity, copy.notes),
                         (self.day(10), {'steps': [{'kind': 'work'}]}, .82, 'hold it'))
        self.assertEqual(copy.plan, {'session_type': 'tempo'})
        self.assertEqual((copy.garmin_workout_id, copy.wahoo_workout_id, copy.training_week_id), ('', '', None))
        self.assertEqual(Workout.objects.get(pk=source.pk).scheduled_date, self.day(1))

    def test_changed_calendar_is_refused_and_nothing_moves(self):
        a = self.workout(1, 'A')
        token = self.preview().json()['preview_token']
        self.workout(16, 'New one there')
        response = self.post('/api/workout-blocks/', self.body(preview_token=token))
        self.assertEqual(response.status_code, 409)
        self.assertEqual(Workout.objects.get(pk=a.pk).scheduled_date, self.day(1))

    def test_a_plan_edit_after_the_preview_is_refused(self):
        a = self.workout(1, 'A', plan={'session_type': 'tempo'})
        token = self.preview(mode='copy').json()['preview_token']
        Workout.objects.filter(pk=a.pk).update(plan={'session_type': 'threshold'})
        self.assertEqual(self.post('/api/workout-blocks/', self.body(mode='copy', preview_token=token)).status_code, 409)

    def test_bad_requests(self):
        for body in [self.body(mode='swap'), self.body(new_start=-1), self.body(start=1, end=60), self.body(new_start=1),
                     {'mode': 'move', 'start': '9999-12-30', 'end': '9999-12-31', 'new_start': '9999-12-31'}]:
            self.assertEqual(self.post('/api/workout-blocks/preview/', body).status_code, 400, body)
        self.assertEqual(self.post('/api/workout-blocks/', self.body()).status_code, 400)   # not previewed

    def test_too_many_workouts_is_refused(self):
        Workout.objects.bulk_create([Workout(athlete=self.rider, scheduled_date=self.day(1), name=f'W{n}',
                                             workout_type='Endurance') for n in range(121)])
        response = self.preview()
        self.assertEqual(response.status_code, 400)
        self.assertIn('more than 120 workouts', response.json()['detail'])

    def test_moved_workout_follows_the_single_move_device_path(self):
        sent = self.workout(1, 'Sent', garmin_workout_id='55', garmin_schedule_id='77',
                            wahoo_workout_id='9', wahoo_scheduled_date=self.day(1))
        with patch('training.services.garmin.sync_change', return_value='updated') as sync:
            response = self.apply(new_start=8)
        self.assertEqual(sync.call_count, 1)
        data = response.json()
        self.assertEqual(data['garmin_sync'], {str(sent.id): 'updated'})
        self.assertEqual(data['wahoo_resend'], 1)
        self.assertTrue(Workout.objects.get(pk=sent.pk).garmin_out_of_date)   # sync_change was mocked

    def test_rider_never_sees_or_moves_coach_drafts(self):
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        draft = self.workout(1, 'Draft', is_draft=True, assigned_by=self.coach)
        data = self.preview().json()
        self.assertEqual((data['placements'], data['skipped']), ([], []))
        self.apply()
        self.assertEqual(Workout.objects.get(pk=draft.pk).scheduled_date, self.day(1))

    def test_coach_moves_published_and_own_drafts_but_not_other_coaches_drafts(self):
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        other = Athlete.objects.create(user=get_user_model().objects.create_user('o', password='pw-12345678'),
                                       name='Other', role='coach')
        coach = Client(); coach.force_login(self.coach.user)
        published = Workout(athlete=self.rider, scheduled_date=self.day(1), name='Pub', workout_type='Endurance',
                            assigned_by=self.coach)
        published.assigned_snapshot = _snapshot(published)
        published.save()
        mine = self.workout(2, 'Mine', is_draft=True, assigned_by=self.coach)
        theirs = self.workout(3, 'Theirs', is_draft=True, assigned_by=other)
        prefix = f'/api/coach/athletes/{self.rider.id}/'
        token = self.post(f'{prefix}workout-blocks/preview/', self.body(mode='copy'), coach).json()['preview_token']
        response = self.post(f'{prefix}workout-blocks/', self.body(mode='copy', preview_token=token), coach)
        self.assertEqual(response.status_code, 200)
        copies = {w.name: w for w in Workout.objects.filter(scheduled_date__gte=self.day(15))}
        self.assertEqual(set(copies), {'Pub', 'Mine'})
        self.assertTrue(copies['Mine'].is_draft)
        self.assertEqual(copies['Pub'].assigned_snapshot['date'], self.day(15).isoformat())
        self.assertEqual(Workout.objects.get(pk=theirs.pk).scheduled_date, self.day(3))
        # A coach's own move isn't shown on the roster as an athlete edit.
        token = self.post(f'{prefix}workout-blocks/preview/', self.body(end=1, new_start=5), coach).json()['preview_token']
        self.post(f'{prefix}workout-blocks/', self.body(end=1, new_start=5, preview_token=token), coach)
        published.refresh_from_db()
        self.assertEqual(published.assigned_snapshot['date'], published.scheduled_date.isoformat())
        self.assertEqual(mine.scheduled_date, self.day(2))

    def test_only_an_active_coach_may_change_the_calendar(self):
        CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        coach = Client(); coach.force_login(self.coach.user)
        self.workout(1, 'A')
        prefix = f'/api/coach/athletes/{self.rider.id}/'
        self.assertEqual(self.post(f'{prefix}workout-blocks/preview/', self.body(), coach).status_code, 404)
        self.assertEqual(self.post(f'{prefix}workout-blocks/preview/', self.body()).status_code, 403)   # a rider
