"""Bulk plan assignment: the preview lists what a plan adds, replaces and
keeps per athlete; applying it publishes the plan, keeps completed, own and
athlete-edited sessions, and replaces an edited one only when approved."""
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db.models import F
from django.test import Client, TestCase
from django.utils import timezone

from training.models import (Activity, Athlete, CoachAthlete, PendingGarminDeletion, PendingWahooDeletion, Workout,
                             WorkoutTemplateGroup, WorkoutTemplateGroupItem)
from training.views.coach import _snapshot

MONDAY = date(2026, 12, 14)


class PlanAssignmentTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach', password='pw-12345678'), name='Coach', role='coach')
        self.ann = Athlete.objects.create(user=User.objects.create_user('a', password='pw-12345678'), name='Ann')
        self.bo = Athlete.objects.create(user=User.objects.create_user('b', password='pw-12345678'), name='Bo')
        self.pat = Athlete.objects.create(user=User.objects.create_user('p', password='pw-12345678'), name='Pat')
        for athlete, status in [(self.ann, 'active'), (self.bo, 'active'), (self.pat, 'pending')]:
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status=status)
        self.plan = WorkoutTemplateGroup.objects.create(key='base-week', name='Base week', created_by=self.coach)
        WorkoutTemplateGroupItem.objects.create(group=self.plan, day_offset=1, title='Tempo', workout_type='Tempo', duration_minutes=60)
        WorkoutTemplateGroupItem.objects.create(group=self.plan, day_offset=5, title='Long', workout_type='Endurance', duration_minutes=180)
        self.client = Client(); self.client.force_login(self.coach.user)

    def published(self, athlete, offset, **kw):
        """A coach session as published: snapshot taken from its fields."""
        kw.setdefault('name', 'Old'); kw.setdefault('workout_type', 'Endurance'); kw.setdefault('duration_minutes', 60)
        w = Workout(athlete=athlete, scheduled_date=MONDAY + timedelta(days=offset), assigned_by=self.coach, **kw)
        w.assigned_snapshot = _snapshot(w)
        w.save()
        return w

    def body(self, **kw):
        return {'group_key': 'base-week', 'week_start': MONDAY.isoformat(), 'athlete_ids': [self.ann.id, self.bo.id], **kw}

    def post(self, path, **kw):
        return self.client.post(f'/api/coach/plan-assignments/{path}', self.body(**kw), content_type='application/json')

    def publish(self, **kw):
        """Previews, then publishes with that preview's token."""
        token = self.post('preview/').json()['preview_token']
        return self.post('', preview_token=token, **kw)

    def setup_ann_week(self):
        self.unchanged = self.published(self.ann, 2)
        self.edited = self.published(self.ann, 3)
        Workout.objects.filter(pk=self.edited.pk).update(duration_minutes=30)            # athlete shortened it
        ride = Activity.objects.create(athlete=self.ann, started_at='2026-12-15T08:00:00Z', duration_seconds=3600)
        self.done = self.published(self.ann, 1, completed_activity=ride)
        self.own = Workout.objects.create(athlete=self.ann, scheduled_date=MONDAY + timedelta(days=4), name='Club ride',
                                          workout_type='Endurance')
        self.draft = Workout.objects.create(athlete=self.ann, scheduled_date=MONDAY + timedelta(days=5), name='Draft',
                                            workout_type='Endurance', is_draft=True, assigned_by=self.coach)

    def test_preview_sorts_each_athletes_week_and_changes_nothing(self):
        self.setup_ann_week()
        data = self.post('preview/').json()
        self.assertEqual((data['start'], data['end']), ('2026-12-15', '2026-12-19'))
        ann, bo = data['athletes']
        self.assertEqual([s['name'] for s in ann['add']], ['Tempo', 'Long'])
        self.assertEqual({s['id'] for s in ann['replace']}, {self.unchanged.id, self.draft.id})
        self.assertEqual([(s['id'], s['changes']) for s in ann['keep_edited']], [(self.edited.id, ['60 → 30 min'])])
        self.assertEqual([s['id'] for s in ann['keep_completed']], [self.done.id])
        self.assertEqual([s['id'] for s in ann['keep_other']], [self.own.id])
        self.assertEqual((bo['replace'], bo['keep_edited']), ([], []))
        self.assertEqual(Workout.objects.filter(athlete=self.ann).count(), 5)

    def test_apply_publishes_and_keeps_completed_own_and_edited(self):
        self.setup_ann_week()
        response = self.publish()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['athletes'][0],
                         {'athlete': {'id': self.ann.id, 'name': 'Ann', 'label': 'Ann'}, 'added': 2, 'replaced': 2, 'kept_edited': 1, 'kept_completed': 1})
        self.assertEqual(Workout.objects.filter(pk__in=[self.edited.pk, self.done.pk, self.own.pk]).count(), 3)
        self.assertFalse(Workout.objects.filter(pk__in=[self.unchanged.pk, self.draft.pk]).exists())
        new = Workout.objects.filter(athlete=self.bo).order_by('scheduled_date')
        self.assertEqual([(w.name, w.scheduled_date, w.is_draft, w.assigned_by_id) for w in new],
                         [('Tempo', MONDAY + timedelta(days=1), False, self.coach.id),
                          ('Long', MONDAY + timedelta(days=5), False, self.coach.id)])
        self.assertEqual(new[0].assigned_snapshot['duration_minutes'], 60)          # roster can track later edits

    def test_edited_session_is_replaced_only_when_approved(self):
        self.setup_ann_week()
        self.publish(replace_edited_ids=[self.edited.id, self.done.id, self.own.id])
        self.assertFalse(Workout.objects.filter(pk=self.edited.pk).exists())
        self.assertEqual(Workout.objects.filter(pk__in=[self.done.pk, self.own.pk]).count(), 2)   # approval can't reach these

    def test_any_change_after_the_preview_requires_a_new_one(self):
        self.setup_ann_week()
        token = self.post('preview/').json()['preview_token']
        for change in [lambda: Workout.objects.filter(pk=self.unchanged.pk).update(name='Moved by Ann'),
                       lambda: Workout.objects.filter(pk=self.edited.pk).update(duration_minutes=20),
                       lambda: Workout.objects.create(athlete=self.bo, scheduled_date=MONDAY + timedelta(days=2), name='New',
                                                      workout_type='Endurance', assigned_by=self.coach)]:
            change()
            response = self.post('', preview_token=token, replace_edited_ids=[self.edited.id])
            self.assertEqual(response.status_code, 409)
            token = self.post('preview/').json()['preview_token']
        # A changed publish snapshot changes whether a session counts as edited.
        Workout.objects.filter(pk=self.edited.pk).update(assigned_snapshot={**self.edited.assigned_snapshot, 'duration_minutes': 20})
        self.assertEqual(self.post('', preview_token=token).status_code, 409)
        self.assertTrue(Workout.objects.filter(pk__in=[self.unchanged.pk, self.edited.pk]).count() == 2)
        self.assertEqual(self.post('', preview_token='').status_code, 400)

    def test_token_is_bound_to_plan_dates_and_athletes(self):
        token = self.post('preview/').json()['preview_token']                       # both calendars empty
        WorkoutTemplateGroupItem.objects.filter(group=self.plan, title='Long').update(duration_minutes=240)
        self.assertEqual(self.post('', preview_token=token).status_code, 409)       # plan edited
        token = self.post('preview/').json()['preview_token']
        self.assertEqual(self.post('', preview_token=token, week_start='2026-12-21').status_code, 409)
        self.assertEqual(self.post('', preview_token=token, athlete_ids=[self.ann.id]).status_code, 409)
        # Same resulting dates from a week earlier with every offset a week later: still a different preview.
        WorkoutTemplateGroupItem.objects.filter(group=self.plan).update(day_offset=F('day_offset') + 7)
        self.assertEqual(self.post('', preview_token=token, week_start='2026-12-07').status_code, 409)
        WorkoutTemplateGroupItem.objects.filter(group=self.plan).update(day_offset=F('day_offset') - 7)
        # Plan read inside the publish: changed between parsing and locking still refuses.
        from training.views import coach_plans
        real = coach_plans.plan_workout_fields
        def edited_meanwhile(group, week_start):
            WorkoutTemplateGroupItem.objects.filter(group=group, title='Tempo').update(duration_minutes=45)
            return real(group, week_start)
        with patch('training.views.coach_plans.plan_workout_fields', side_effect=edited_meanwhile):
            self.assertEqual(self.post('', preview_token=token).status_code, 409)
        token = self.post('preview/').json()['preview_token']
        twin = WorkoutTemplateGroup.objects.create(key='twin-week', name='Twin', created_by=self.coach)
        for item in self.plan.items.all():
            item.pk = None; item.group = twin; item.save()
        self.assertEqual(self.post('', preview_token=token, group_key='twin-week').status_code, 409)   # same workouts, other plan
        self.assertFalse(Workout.objects.exists())
        self.assertEqual(self.post('', preview_token=token).status_code, 201)

    def test_plan_changing_hands_or_dates_during_publish_is_refused(self):
        from training.views import coach_plans
        token = self.post('preview/').json()['preview_token']
        real_parse = coach_plans._parse
        other = Athlete.objects.create(user=get_user_model().objects.create_user('c3', password='pw-12345678'), name='C3', role='coach')
        def given_away_after_parse(request, coach):
            parsed = real_parse(request, coach)
            WorkoutTemplateGroup.objects.filter(pk=self.plan.pk).update(created_by=other)
            return parsed
        with patch('training.views.coach_plans._parse', side_effect=given_away_after_parse):
            self.assertEqual(self.post('', preview_token=token).status_code, 409)    # the locked read no longer finds it
        WorkoutTemplateGroup.objects.filter(pk=self.plan.pk).update(created_by=self.coach)
        with patch('training.views.coach_plans.plan_workout_fields', side_effect=OverflowError):
            self.assertEqual(self.post('', preview_token=token).status_code, 409)
        self.assertFalse(Workout.objects.exists())

    def test_another_coachs_drafts_stay_private_and_untouched(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('c4', password='pw-12345678'), name='C4', role='coach')
        CoachAthlete.objects.create(coach=other, athlete=self.ann, status='active')
        theirs = Workout.objects.create(athlete=self.ann, scheduled_date=MONDAY + timedelta(days=2), name='Secret',
                                        workout_type='Endurance', is_draft=True, assigned_by=other)
        ann = self.post('preview/').json()['athletes'][0]
        self.assertNotIn(theirs.id, [s['id'] for key in ('replace', 'keep_edited', 'keep_completed', 'keep_other') for s in ann[key]])
        self.assertEqual(self.publish().status_code, 201)
        self.assertTrue(Workout.objects.filter(pk=theirs.pk, is_draft=True).exists())

    def test_replaced_device_copies_are_removed(self):
        Athlete.objects.filter(pk=self.ann.pk).update(wahoo_user_id='wu-1', wahoo_access_token='access')
        sent = self.published(self.ann, 2, garmin_workout_id='g-1', garmin_schedule_id='s-1', wahoo_workout_id='w-1')
        # Wahoo can't be reached: the copy stays queued for a retry and the coach is told.
        with patch('training.views.coach_plans.garmin_service.flush_removals') as flush, \
             patch('training.views.coach_plans.wahoo_service.flush_removals', return_value='failed') as wahoo_flush:
            self.assertEqual(self.publish().json()['wahoo_removals_failed'], 1)
        self.assertFalse(Workout.objects.filter(pk=sent.pk).exists())
        self.assertEqual(list(PendingGarminDeletion.objects.values_list('garmin_workout_id', flat=True)), ['g-1'])
        flush.assert_called_once()
        wahoo_flush.assert_called_once()
        self.assertEqual(wahoo_flush.call_args.args[0].pk, self.ann.pk)
        self.assertEqual(list(PendingWahooDeletion.objects.values_list('wahoo_user_id', 'wahoo_plan_id', 'wahoo_workout_id')),
                         [('wu-1', '', 'w-1')])

    def test_one_wahoo_time_budget_covers_the_whole_publish(self):
        for athlete in (self.ann, self.bo):
            Athlete.objects.filter(pk=athlete.pk).update(wahoo_user_id=f'wu-{athlete.pk}', wahoo_access_token='access')
        self.published(self.ann, 2, wahoo_workout_id='w-1')
        self.published(self.bo, 2, wahoo_workout_id='w-2')
        clock = [timezone.now()]
        deadlines = []

        def slow_flush(athlete, deadline=None, **kwargs):
            deadlines.append(deadline)
            clock[0] = deadline   # this drain uses up the whole budget
            return 'failed'
        with patch('training.views.coach_plans.wahoo_service.flush_removals', side_effect=slow_flush), \
             patch('training.views.coach_plans.timezone.now', side_effect=lambda: clock[0]):
            response = self.publish()
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(len(deadlines), 1)   # the other athlete's copy waits for their own status check
        self.assertEqual(response.json()['wahoo_removals_failed'], 2)

    def test_only_active_athletes_known_plans_and_valid_input(self):
        self.assertEqual(self.post('', athlete_ids=[self.ann.id, self.pat.id]).status_code, 404)
        self.assertEqual(self.post('', group_key='nope').status_code, 404)
        for bad in ['base\x00week', 'base\ud800week']:
            self.assertEqual(self.post('preview/', group_key=bad).status_code, 404)
        self.assertEqual(self.post('', week_start='9999-12-31').status_code, 400)
        self.assertEqual(self.post('', week_start='soon').status_code, 400)
        self.assertEqual(self.post('preview/', week_start='2026-12-15').status_code, 400)   # a Tuesday
        self.assertEqual(self.post('', athlete_ids=[]).status_code, 400)
        self.assertEqual(self.post('', athlete_ids=[True]).status_code, 400)
        self.assertEqual(self.post('preview/', athlete_ids=[2**64]).status_code, 400)
        self.assertEqual(self.post('', replace_edited_ids=[2**64]).status_code, 400)
        self.assertEqual(self.post('', replace_edited_ids='all').status_code, 400)
        other = Athlete.objects.create(user=get_user_model().objects.create_user('c2', password='pw-12345678'), name='C2', role='coach')
        WorkoutTemplateGroup.objects.filter(pk=self.plan.pk).update(created_by=other)
        self.assertEqual(self.post('').status_code, 404)                          # another coach's plan
        athlete_client = Client(); athlete_client.force_login(self.ann.user)
        self.assertEqual(athlete_client.post('/api/coach/plan-assignments/', self.body(), content_type='application/json').status_code, 403)
        self.assertFalse(Workout.objects.exists())
