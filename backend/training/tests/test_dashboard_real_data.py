from datetime import date, datetime, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connection
from django.db.models import QuerySet
from django.test import TestCase

from training.models import Activity, Athlete, DailyState, Workout
from training.services.training import compute_pmc_for_athlete

EVENING = datetime(2026, 12, 27, 0, 54, tzinfo=dt_timezone.utc)   # 4:54 pm on Dec 26 in Los Angeles


class DashboardRealDataTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('rider', password='password')
        self.athlete = Athlete.objects.create(user=user, name='Rider', timezone='America/Los_Angeles')
        self.client.force_login(user)

    def dashboard(self):
        return self.client.get('/api/dashboard/').json()

    def ride(self, started_at, load=100):
        return Activity.objects.create(athlete=self.athlete, name='Ride', started_at=started_at, duration_seconds=3600,
                                       training_load=load)

    def test_a_new_rider_gets_no_invented_load_or_workouts(self):
        data = self.dashboard()
        state = data['state']
        self.assertEqual((state['has_load'], state['acute_load'], state['chronic_load'], state['form']), (False, 0, 0, 0))
        self.assertEqual((data['upcoming'], Workout.objects.count()), ([], 0))
        # Zero form is no sign of being rested, so the first suggestion isn't a hard session.
        self.assertEqual(data['recommendation']['workout']['workout_type'], 'Endurance')
        self.assertIn('no training load from your rides yet', data['recommendation']['reasons'][0])

    def test_a_ride_dated_after_today_is_no_ride_yet(self):
        self.ride(datetime(2026, 12, 28, 18, tzinfo=dt_timezone.utc))
        with patch('django.utils.timezone.now', return_value=EVENING):
            data = self.dashboard()
            self.assertFalse(data['state']['has_load'])
            self.assertIn('no training load from your rides yet', data['recommendation']['reasons'][0])
            self.ride(datetime(2026, 12, 27, 0, 10, tzinfo=dt_timezone.utc))
            self.assertTrue(self.dashboard()['state']['has_load'])

    def test_a_ride_imported_after_the_numbers_were_worked_out_waits_for_the_next_visit(self):
        def import_after(*args, **kwargs):
            metrics = compute_pmc_for_athlete(*args, **kwargs)
            self.ride(datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc))
            return metrics
        with patch('training.views.compute_pmc_for_athlete', side_effect=import_after):
            self.assertFalse(self.dashboard()['state']['has_load'])

    def test_rides_without_a_load_are_nothing_to_judge_from(self):
        when = datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc)
        self.ride(when, load=0)
        data = self.dashboard()
        self.assertFalse(data['state']['has_load'])
        self.assertEqual(data['recommendation']['workout']['workout_type'], 'Endurance')
        self.ride(when.replace(day=21), load=40)
        self.assertTrue(self.dashboard()['state']['has_load'])

    def test_deleting_every_workout_leaves_the_calendar_empty(self):
        workout = Workout.objects.create(athlete=self.athlete, scheduled_date='2026-12-26', name='Mine', workout_type='Endurance')
        self.dashboard()
        self.client.delete(f'/api/workouts/{workout.pk}/')
        self.dashboard()
        self.assertFalse(Workout.objects.exists())

    def test_the_day_is_the_riders_not_utc(self):
        self.ride(datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc))
        self.ride(datetime(2026, 12, 27, 0, 10, tzinfo=dt_timezone.utc))      # 4:10 pm on the 26th for the rider
        with patch('django.utils.timezone.now', return_value=EVENING):
            state = self.dashboard()['state']
            metrics = compute_pmc_for_athlete(self.athlete)
        self.assertEqual(state['date'], '2026-12-26')
        self.assertEqual(state['form'], metrics['form'])
        # Today's ride counts today, with nothing worn off yet: 100/42 and 100/7 on top of the earlier ride.
        self.assertEqual(state['acute_load'], round(100 / 7 * (6 / 7) ** 6 + 100 / 7, 1))

    def test_nothing_is_saved_until_the_riders_time_zone_is_known(self):
        Athlete.objects.filter(pk=self.athlete.pk).update(timezone='')
        self.ride(datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc))
        with patch('django.utils.timezone.now', return_value=EVENING):
            state = self.dashboard()['state']
            self.assertTrue(state['has_load'])
            self.assertGreater(state['acute_load'], 0)
            self.assertFalse(DailyState.objects.exists())
            self.client.post('/api/account/timezone/default/', {'timezone': 'America/Los_Angeles'}, content_type='application/json')
            self.dashboard()
        self.assertEqual([day.isoformat() for day in DailyState.objects.values_list('date', flat=True)], ['2026-12-26'])

    def test_the_numbers_are_worked_out_after_the_athlete_is_locked(self):
        steps = []
        outside = len(connection.savepoint_ids)   # the test's own transaction
        def note(name, result):
            def step(*args, **kwargs):
                steps.append((name, len(connection.savepoint_ids) > outside))
                return result(*args, **kwargs)
            return step
        with patch.object(QuerySet, 'select_for_update', autospec=True, side_effect=note('lock', QuerySet.select_for_update)), \
                patch('training.views.compute_pmc_for_athlete', side_effect=note('work out', compute_pmc_for_athlete)):
            self.dashboard()
        self.assertEqual(steps[:2], [('lock', True), ('work out', True)])

    def test_a_time_zone_saved_while_waiting_for_the_lock_is_used(self):
        real = QuerySet.select_for_update
        def zone_changes_then_lock(queryset, *args, **kwargs):
            Athlete.objects.filter(pk=self.athlete.pk).update(timezone='Asia/Tokyo')
            return real(queryset, *args, **kwargs)
        with patch('django.utils.timezone.now', return_value=EVENING), \
                patch.object(QuerySet, 'select_for_update', autospec=True, side_effect=zone_changes_then_lock):
            data = self.dashboard()
        self.assertEqual((data['state']['date'], data['athlete']['timezone']), ('2026-12-27', 'Asia/Tokyo'))
        self.assertEqual(DailyState.objects.get().date, date(2026, 12, 27))

    def test_a_request_over_midnight_saves_one_day(self):
        self.ride(datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc))
        days = [date(2026, 12, 26), date(2026, 12, 27)]
        with patch('training.views.athlete_today', side_effect=days):
            self.dashboard()
        state = DailyState.objects.get(athlete=self.athlete)
        self.assertEqual(state.date, days[0])
        self.assertEqual(state.form, compute_pmc_for_athlete(self.athlete, end_date=days[0])['form'])

    def test_a_row_saved_with_invented_numbers_is_replaced(self):
        with patch('django.utils.timezone.now', return_value=EVENING):
            DailyState.objects.create(athlete=self.athlete, date='2026-12-26', acute_load=78, chronic_load=68, form=-10)
            self.assertEqual(self.dashboard()['state']['chronic_load'], 0)

    def test_a_completion_number_nobody_measured_changes_nothing(self):
        self.ride(datetime(2026, 12, 20, 18, tzinfo=dt_timezone.utc))
        with patch('django.utils.timezone.now', return_value=EVENING):
            before = self.dashboard()
            for invented in (0.92, 0.1):
                DailyState.objects.update(workout_completion=invented)
                data = self.dashboard()
                self.assertEqual(data['recommendation'], before['recommendation'])
                self.assertNotIn('workout_completion', data['state'])
