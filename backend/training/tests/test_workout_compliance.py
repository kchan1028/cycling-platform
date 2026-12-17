"""Each planned workout says how closely the ride followed it: time and training load against the plan, with the
reason; missed and marked-done workouts get their own states, and rest days and future workouts none."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Activity, Athlete, CoachAthlete, Workout
from training.services.workout_compliance import compliance
from training.tests.test_interval_analysis import step

DAY = date(2026, 12, 1)
TODAY = date(2026, 12, 10)


class WorkoutComplianceTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('compliance-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')

    def workout(self, minutes=60, intensity=0.7, kind='Endurance', ride=None, **fields):
        return Workout.objects.create(athlete=self.athlete, name='Ride', workout_type=kind, scheduled_date=fields.pop('day', DAY),
                                      duration_minutes=minutes, target_intensity=intensity, completed_activity=ride, **fields)

    def ride(self, minutes, load):
        return Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc),
                                       duration_seconds=minutes * 60, training_load=load)

    def test_time_and_load_set_the_state_and_the_worse_one_wins(self):
        # 60 min at 0.7 plans 49 load.
        self.assertEqual(compliance(self.workout(ride=self.ride(62, 50)), TODAY)['state'], 'on_plan')
        partly = compliance(self.workout(ride=self.ride(40, 47)), TODAY)
        self.assertEqual(partly, {'state': 'partly',
                                  'reason': '40 of 60 planned minutes (67%); training load 47 of 49 planned (96%).'})
        # Graded on the exact time: 47 min 31 s of 60 is under 80%, though it reads as 48 minutes.
        edge = Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc),
                                       duration_seconds=47 * 60 + 31, training_load=49)
        self.assertEqual(compliance(self.workout(ride=edge), TODAY)['state'], 'partly')
        # The right time at twice the load is off plan, and the reason says so.
        hard = compliance(self.workout(ride=self.ride(60, 110)), TODAY)
        self.assertEqual(hard['state'], 'off_plan')
        self.assertIn('training load 110 of 49 planned (224%)', hard['reason'])

    def test_missed_done_rest_and_future_workouts(self):
        self.assertEqual(compliance(self.workout(), TODAY)['state'], 'missed')
        self.assertEqual(compliance(self.workout(status='completed'), TODAY)['state'], 'done')
        self.assertIsNone(compliance(self.workout(kind='Rest'), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY), TODAY))            # today, not done yet
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2)), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2), status='completed'), TODAY))
        self.assertIsNone(compliance(self.workout(day=TODAY + timedelta(days=2), ride=self.ride(60, 49)), TODAY))
        self.assertEqual(compliance(self.workout(day=TODAY, ride=self.ride(60, 49)), TODAY)['state'], 'on_plan')
        # Strength is judged on time only: its recorded load isn't comparable with the planned one.
        strength = compliance(self.workout(minutes=45, kind='Strength', ride=self.ride(44, 300)), TODAY)
        self.assertEqual(strength['state'], 'on_plan')
        self.assertNotIn('load', strength['reason'])

    def test_the_calendar_and_the_coach_see_the_same_colour(self):
        self.workout(ride=self.ride(40, 47))
        self.client.force_login(self.user)
        [mine] = self.client.get('/api/workouts/').json()
        self.assertEqual(mine['compliance']['state'], 'partly')
        coach_user = get_user_model().objects.create_user('compliance-coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach_user)
        [theirs] = self.client.get(f'/api/coach/athletes/{self.athlete.id}/workouts/').json()['workouts']
        self.assertEqual(theirs['compliance'], mine['compliance'])


class SavedIntervalResultTests(TestCase):
    """The ride page's interval analysis is kept on the workout and adds time in target to its compliance."""
    def setUp(self):
        from django.utils import timezone as django_timezone
        self.user = get_user_model().objects.create_user('held-rider')
        self.client.force_login(self.user)
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', ftp=250, health_data_consent_at=django_timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc),
                                            duration_seconds=600, training_load=3, strava_id=41, source='strava')   # ~plan: 10 min at 0.4
        self.workout = Workout.objects.create(
            athlete=self.athlete, name='Efforts', workout_type='Threshold', scheduled_date=DAY, duration_minutes=10,
            target_intensity=0.4, completed_activity=self.ride,
            structure={'version': 1, 'steps': [step('work', 300, type='power_watts', low=190, high=210),
                                               step('recovery', 300, type='power_watts', low=90, high=110)]})

    def timeline(self, watts):
        with patch('training.services.interval_analysis.get_activity_streams',
                   return_value={'time': {'data': list(range(600))}, 'watts': {'data': watts}}):
            response = self.client.post(f'/api/activities/{self.ride.id}/timeline/',
                                        {'source': 'strava', 'workout_start_seconds': 0})
        self.assertEqual(response.status_code, 200, response.content)
        self.workout.refresh_from_db()
        return self.workout.interval_result

    def test_the_timeline_keeps_time_in_target_and_compliance_uses_it(self):
        self.assertNotIn('target', compliance(self.workout, TODAY)['reason'])   # nothing saved yet
        held = self.timeline([200] * 300 + [100] * 300)
        self.assertEqual((held['metric'], held['ride_id'], held['source'], held['intervals']), ('power', self.ride.id, 'strava', 2))
        self.assertGreaterEqual(held['within_seconds'] / held['targeted_seconds'], 0.95)
        work = held['work_targets']['power']
        self.assertEqual(work['planned_seconds'], 300)
        self.assertAlmostEqual(work['within_seconds'], 300, delta=1)
        result = compliance(self.workout, TODAY)
        self.assertIn('of interval time in the power target (10 min across 2 intervals)', result['reason'])
        # Riding the work interval well under target lowers the state, whatever the time and load say.
        self.timeline([150] * 300 + [100] * 300)
        self.assertEqual(compliance(self.workout, TODAY)['state'], 'partly')
        self.timeline([150] * 300 + [150] * 300)
        self.assertEqual(compliance(self.workout, TODAY)['state'], 'off_plan')

    def test_a_result_for_another_ride_or_recording_is_not_used(self):
        self.timeline([200] * 300 + [100] * 300)
        other = Activity.objects.create(athlete=self.athlete, started_at=datetime(2026, 12, 1, 18, tzinfo=dt_timezone.utc),
                                        duration_seconds=600, training_load=10)
        # Changed steps make the saved result stale until the ride page analyses the ride again.
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': [step('work', 600, type='power_watts', low=140, high=160)]})
        self.workout.refresh_from_db()
        self.assertNotIn('target', compliance(self.workout, TODAY)['reason'])
        self.timeline([150] * 600)
        self.assertIn('target', compliance(self.workout, TODAY)['reason'])
        # A sensor exclusion changes the recording's revision: stale again.
        Activity.objects.filter(pk=self.ride.pk).update(sensor_corrections={'strava:41': {'revision': 3, 'exclusions': []}})
        self.workout.refresh_from_db()
        self.assertNotIn('target', compliance(self.workout, TODAY)['reason'])
        Workout.objects.filter(pk=self.workout.pk).update(completed_activity=other)
        self.workout.refresh_from_db()
        self.assertNotIn('target', compliance(self.workout, TODAY)['reason'])

    def test_no_save_after_consent_is_withdrawn_or_over_a_later_analysis(self):
        from datetime import timedelta as td

        from django.utils import timezone as django_timezone

        from training.services import interval_results
        intervals = [{'target_time': {'power': {'status': 'recorded', 'below_seconds': 0, 'within_seconds': 300, 'above_seconds': 0}}}]
        consent = self.athlete.health_data_consent_at
        later = django_timezone.now()
        interval_results.save(self.workout, self.ride, intervals, 'strava', 120, consent, later)
        self.workout.refresh_from_db()
        self.assertEqual(self.workout.interval_result['start_seconds'], 120)
        # An analysis that began earlier but finished later doesn't replace it.
        interval_results.save(self.workout, self.ride, intervals, 'strava', 0, consent, later - td(seconds=5))
        self.workout.refresh_from_db()
        self.assertEqual(self.workout.interval_result['start_seconds'], 120)
        # A later analysis with no targeted time clears the result but keeps its time, so an older one can't return.
        interval_results.save(self.workout, self.ride, [], 'strava', 60, consent, later + td(seconds=10))
        interval_results.save(self.workout, self.ride, intervals, 'strava', 0, consent, later + td(seconds=1))
        self.workout.refresh_from_db()
        self.assertIsNone(interval_results.current(self.workout))
        self.assertNotIn('target', compliance(self.workout, TODAY)['reason'])
        # Consent withdrawn (or renewed) since the samples were read: nothing is saved.
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        interval_results.save(self.workout, self.ride, intervals, 'strava', 300, consent, later + td(seconds=20))
        self.workout.refresh_from_db()
        self.assertNotIn('targeted_seconds', self.workout.interval_result)
        self.assertEqual(self.workout.interval_result['start_seconds'], 60)
