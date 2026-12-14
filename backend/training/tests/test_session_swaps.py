"""Swapping a planned session for a shorter, easier or moved version that keeps its purpose, with the
week's load before and after; applying one goes through the ordinary session adjust."""
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.season_analysis import planned_load
from training.tests.test_weekly_plan import WEEK, WeekApiTests, d


class SessionSwapTests(WeekApiTests):
    def at(self, offset):
        return patch('training.views.training_week.timezone.localdate', return_value=d(offset))

    def swaps(self, workout, offset=0):
        with self.at(offset):
            return self.client.get(f'/api/training-week/sessions/{workout.id}/swaps/')

    def week_load(self):
        return round(sum(planned_load(w.duration_minutes, w.target_intensity, w.workout_type)
                         for w in Workout.objects.filter(athlete=self.athlete, is_draft=False,
                                                         scheduled_date__range=(WEEK, d(6)))))

    def generated(self, hard):
        return next(w for w in Workout.objects.filter(training_week__isnull=False).order_by('scheduled_date')
                    if bool((w.plan or {}).get('hard')) == hard and w.plan.get('session_type') not in ('rest', 'strength'))

    def apply(self, workout, swap):
        return self.client.post(f'/api/training-week/sessions/{workout.id}/',
                                {'action': swap['action'], 'value': swap['value']}, content_type='application/json')

    def test_a_hard_session_offers_fewer_intervals_and_a_lower_target_that_apply_as_previewed(self):
        self.generate()
        hard = self.generated(True)
        swaps = {s['kind']: s for s in self.swaps(hard).json()['swaps']}
        self.assertLess(swaps['shorter']['week_load_after'], swaps['shorter']['week_load_before'])
        if 'easier' in swaps:      # only when the week's targets can go lower (power or heart rate)
            self.assertLessEqual(swaps['easier']['week_load_after'], swaps['easier']['week_load_before'])
        self.assertEqual(swaps['shorter']['week_load_before'], self.week_load())
        session_type = hard.plan['session_type']
        self.assertEqual(self.apply(hard, swaps['shorter']).status_code, 200)
        hard.refresh_from_db()
        self.assertEqual(hard.plan['session_type'], session_type)          # the same session, so the same purpose
        self.assertEqual(hard.duration_minutes, swaps['shorter']['minutes'])
        self.assertEqual(self.week_load(), swaps['shorter']['week_load_after'])

    def test_an_easy_ride_gets_shorter_by_a_quarter(self):
        self.generate()
        easy = self.generated(False)
        shorter = next(s for s in self.swaps(easy).json()['swaps'] if s['kind'] == 'shorter')
        self.assertEqual(shorter['action'], 'duration')
        self.assertLessEqual(shorter['value'], easy.duration_minutes * 0.75)

    def test_a_move_goes_to_a_free_later_day_that_suits_it_and_keeps_the_load(self):
        self.generate()
        hard = min((w for w in Workout.objects.filter(training_week__isnull=False) if (w.plan or {}).get('hard')),
                   key=lambda w: w.scheduled_date)
        # The session goes to Monday and every other ride becomes a rest day, so the days after it are free
        # and beside no other hard one.
        Workout.objects.filter(athlete=self.athlete).exclude(pk=hard.pk).update(workout_type='Rest', plan=None)
        Workout.objects.filter(pk=hard.pk).update(scheduled_date=WEEK)
        hard.refresh_from_db()
        free = hard.scheduled_date + timedelta(days=1)
        self.assertLessEqual(free, d(6))
        moved = next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'moved')
        self.assertEqual(moved['value'], free.isoformat())
        self.assertEqual(moved['week_load_after'], moved['week_load_before'])
        kinds = ['easy' if i == free.weekday() else 'either' for i in range(7)]
        Athlete.objects.filter(pk=self.athlete.pk).update(plan_preferences={'day_kinds': kinds})
        again = next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'moved')
        self.assertEqual(again['value'], (free + timedelta(days=1)).isoformat())   # past the rider's easy day
        self.assertEqual(self.client.post(f'/api/training-week/sessions/{hard.id}/', {'action': 'move', 'value': again['value']},
                                          content_type='application/json').status_code, 200)
        hard.refresh_from_db()
        self.assertEqual(hard.scheduled_date.isoformat(), again['value'])

    def free_monday_session(self):
        """The week's first hard session on Monday, every other ride a rest day."""
        self.generate()
        hard = min((w for w in Workout.objects.filter(training_week__isnull=False) if (w.plan or {}).get('hard')),
                   key=lambda w: w.scheduled_date)
        Workout.objects.filter(athlete=self.athlete).exclude(pk=hard.pk).update(workout_type='Rest', plan=None)
        Workout.objects.filter(pk=hard.pk).update(scheduled_date=WEEK)
        hard.refresh_from_db()
        return hard

    def apply_swap(self, workout, swap):
        with self.at(0):
            return self.client.post(f'/api/training-week/sessions/{workout.id}/swaps/',
                                    {'revision': swap['revision']}, content_type='application/json')

    def test_a_swap_that_no_longer_fits_is_refused(self):
        hard = self.free_monday_session()
        moved = next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'moved')
        Workout.objects.create(athlete=self.athlete, scheduled_date=date.fromisoformat(moved['value']), name='Club ride',
                               workout_type='Endurance', duration_minutes=60, target_intensity=0.6)   # added meanwhile
        response = self.apply_swap(hard, moved)
        self.assertEqual(response.status_code, 409)
        self.assertNotIn(moved['value'], [s['value'] for s in response.json()['swaps'] if s['kind'] == 'moved'])
        hard.refresh_from_db()
        self.assertEqual(hard.scheduled_date, WEEK)
        shorter = next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'shorter')
        self.assertEqual(self.apply_swap(hard, shorter).status_code, 200)

    def test_a_retried_swap_is_not_applied_twice(self):
        hard = self.free_monday_session()
        shorter = next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'shorter')
        self.assertEqual(self.apply_swap(hard, shorter).status_code, 200)
        reps = Workout.objects.get(pk=hard.pk).plan['params'].get('reps')
        self.assertEqual(self.apply_swap(hard, shorter).status_code, 409)   # the same request again
        self.assertEqual(Workout.objects.get(pk=hard.pk).plan['params'].get('reps'), reps)

    def test_a_move_keeps_clear_of_a_hard_session_next_week(self):
        hard = self.free_monday_session()
        Workout.objects.filter(pk=hard.pk).update(scheduled_date=d(5))      # Saturday: the only free later day is Sunday
        hard.refresh_from_db()
        self.assertEqual(next(s for s in self.swaps(hard).json()['swaps'] if s['kind'] == 'moved')['value'], d(6).isoformat())
        Workout.objects.create(athlete=self.athlete, scheduled_date=d(7), name='Next week intervals', workout_type='Threshold',
                               duration_minutes=60, target_intensity=0.9)
        self.assertNotIn('moved', {s['kind'] for s in self.swaps(hard).json()['swaps']})

    def test_nothing_to_swap_for_a_ridden_or_past_session_or_someone_elses(self):
        self.generate()
        hard = self.generated(True)
        past = (hard.scheduled_date - WEEK).days + 1
        self.assertEqual(self.swaps(hard, past).json()['swaps'], [])
        ride = Activity.objects.create(athlete=self.athlete, name='Done', sport_type='Ride', duration_seconds=3600,
                                       started_at=timezone.now())
        Workout.objects.filter(pk=hard.pk).update(completed_activity=ride)
        self.assertEqual(self.swaps(hard).json()['swaps'], [])
        other = get_user_model().objects.create_user('swap-other')
        Athlete.objects.create(user=other, name='Other')
        self.client.force_login(other)
        self.assertEqual(self.swaps(hard).status_code, 404)


class EasierSwapTests(WeekApiTests):
    def test_easier_lowers_power_targets_and_the_load(self):
        from training.services.coaching.swaps import swap_options
        self.generate()
        hard = next(w for w in Workout.objects.filter(training_week__isnull=False).order_by('scheduled_date')
                    if (w.plan or {}).get('hard'))
        week = hard.training_week
        week.analysis = {**week.analysis, 'targets': {'mode': 'power', 'ftp': 250}}
        week.save(update_fields=['analysis'])
        hard.refresh_from_db()
        easier = next(s for s in swap_options(hard, WEEK) if s['kind'] == 'easier')
        self.assertLess(easier['week_load_after'], easier['week_load_before'])
        week.analysis = {**week.analysis, 'targets': {'mode': 'rpe'}}
        week.save(update_fields=['analysis'])
        hard.refresh_from_db()
        self.assertNotIn('easier', {s['kind'] for s in swap_options(hard, WEEK)})
