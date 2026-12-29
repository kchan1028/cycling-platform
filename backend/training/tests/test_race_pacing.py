"""Race pacing from the rider's own CP and W′: the physics, the plan, and the endpoint."""
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, CoachAthlete, Event, RaceCourse, Workout
from training.services.health_withdrawal import PACING_SENTENCE
from training.services.race_pacing import (
    SEA_LEVEL_AIR, pace_course, pacing_structure, sections, speed_for_power,
)

CP, W_PRIME = 280.0, 20_000.0


def profile(*legs):
    """[[distance, elevation], ...] every 50 m from (length_m, grade) legs."""
    points, distance, elevation = [[0, 100.0]], 0, 100.0
    for length, grade in legs:
        for _ in range(int(length // 50)):
            distance += 50
            elevation += 50 * grade
            points.append([distance, round(elevation, 2)])
    return points


class PhysicsTests(TestCase):
    def test_250_w_on_the_flat_is_about_36_kmh(self):
        speed = speed_for_power(250, 0, 84, 0.32, 0.005, SEA_LEVEL_AIR) * 3.6
        self.assertGreater(speed, 35)
        self.assertLess(speed, 38)

    def test_climbs_are_slower_and_descents_are_capped(self):
        self.assertLess(speed_for_power(250, 0.08, 84, 0.32, 0.005, SEA_LEVEL_AIR) * 3.6, 15)
        self.assertEqual(round(speed_for_power(400, -0.12, 84, 0.32, 0.005, SEA_LEVEL_AIR) * 3.6), 70)


class PlanTests(TestCase):
    def setUp(self):
        self.course = profile((10_000, 0), (5_000, 0.06), (5_000, -0.06), (10_000, 0))

    def test_sections_follow_the_gradient(self):
        grades = [round(grade * 100) for _, _, grade, _ in sections(self.course)]
        self.assertEqual(grades, [0, 6, -6, 0])

    def test_climbs_get_more_power_than_flats_and_descents_less(self):
        plan = pace_course(self.course, CP, W_PRIME, 75, 9, 0.32, 0.005)
        flat, climb, descent, _ = [part['target_w'] for part in plan['sections']]
        self.assertGreater(climb, flat)
        self.assertLess(descent, flat)
        self.assertGreaterEqual(plan['lowest_w_prime_kj'], plan['reserve_kj'] - 0.1)
        self.assertLessEqual(plan['average_w'], CP)

    def test_a_long_easy_section_never_recovers_past_full_w_prime(self):
        from training.services.race_pacing import simulate
        parts = [(0, 3_000, 0.08, 100), (3_000, 60_000, 0.0, 100)]   # a hard climb, then a long flat
        plan, _, _, _ = simulate(parts, 300, 280, 20_000, 84, 0.32, 0.005)
        self.assertLessEqual(plan[-1]['w_prime_kj'], 20.0)

    def test_a_dense_profile_is_sectioned_quickly(self):
        import time
        start = time.monotonic()
        sections(profile((400_000, 0.0)))    # 8,000 samples in one steady band
        self.assertLess(time.monotonic() - start, 2)

    def test_rolling_climbs_and_descents_stay_apart(self):
        rolling = profile(*[(400, 0.08), (400, -0.08)] * 25)
        grades = {round(grade * 100) for _, _, grade, _ in sections(rolling)}
        self.assertEqual(grades, {8, -8})

    def test_the_reserve_holds_at_the_whole_watt_targets_returned(self):
        plan = pace_course(profile((5_000, 0.08), (10_000, -0.07)), CP, W_PRIME, 75, 9, 0.32, 0.005)
        self.assertTrue(all(isinstance(section['target_w'], int) for section in plan['sections']))
        self.assertGreaterEqual(plan['lowest_w_prime_kj'], plan['reserve_kj'])

    def test_a_long_descent_is_not_held_back_by_the_search_ceiling(self):
        plan = pace_course(profile((10_000, -0.035)), CP, W_PRIME, 75, 9, 0.32, 0.005)
        self.assertGreater(plan['sections'][0]['target_w'], 200)

    def test_a_lower_drag_area_is_faster(self):
        upright = pace_course(self.course, CP, W_PRIME, 75, 9, 0.36, 0.005)
        tucked = pace_course(self.course, CP, W_PRIME, 75, 9, 0.26, 0.005)
        self.assertLess(tucked['time_s'], upright['time_s'])


class PacingApiTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('pacer')
        self.rider = Athlete.objects.create(user=self.user, name='Rider', ftp=280, weight_kg=72,
                                            performance_data_confirmed=True)
        self.race = Event.objects.create(created_by=self.rider, athlete=self.rider, event_type='race', priority='A',
                                         title='Hill race', event_date=date.today() + timedelta(days=30))
        self.url = f'/api/events/{self.race.pk}/course/pacing/'
        self.client.force_login(self.user)

    def test_says_what_is_missing(self):
        self.assertEqual(self.client.get(self.url).json(), {'status': 'no_course'})
        RaceCourse.objects.create(event=self.race, profile=profile((5_000, 0.03)), distance_m=5_000, climbing_m=150)
        with patch('training.services.season_analysis.fit_power_model', return_value={'status': 'insufficient_efforts'}):
            self.assertEqual(self.client.get(self.url).json(), {'status': 'no_cp_fit'})

    def test_a_plan_with_its_inputs(self):
        RaceCourse.objects.create(event=self.race, profile=profile((5_000, 0.03)), distance_m=5_000, climbing_m=150)
        fit = {'status': 'estimated', 'cp_watts': CP, 'w_prime_joules': W_PRIME}
        with patch('training.services.season_analysis.fit_power_model', return_value=fit):
            data = self.client.get(self.url).json()
        self.assertEqual(data['status'], 'paced')
        self.assertEqual(data['inputs'], {'cp_w': CP, 'w_prime_kj': 20.0, 'rider_kg': 72.0, 'bike_kg': 9.0,
                                          'cda': 0.32, 'crr': 0.005})
        self.assertEqual(data['sections'][0]['start_m'], 0)
        self.assertEqual(data['sections'][-1]['end_m'], 5_000)


class PacingWorkoutTests(TestCase):
    FIT = {'status': 'estimated', 'cp_watts': CP, 'w_prime_joules': W_PRIME}

    def setUp(self):
        self.user = get_user_model().objects.create_user('racer')
        self.rider = Athlete.objects.create(user=self.user, name='Rider', ftp=280, weight_kg=72,
                                            performance_data_confirmed=True)
        self.race = Event.objects.create(created_by=self.rider, athlete=self.rider, event_type='race', priority='A',
                                         title='Hill race', event_date=date.today() + timedelta(days=30))
        RaceCourse.objects.create(event=self.race, distance_m=12_000, climbing_m=150,
                                  profile=profile((4_000, 0), (4_000, 0.05), (4_000, -0.04)))
        self.url = f'/api/events/{self.race.pk}/course/pacing/workout/'
        self.client.force_login(self.user)

    def post(self):
        with patch('training.services.season_analysis.fit_power_model', return_value=self.FIT):
            return self.client.post(self.url)

    def test_the_plan_becomes_distance_steps_at_power_targets(self):
        plan = pace_course(profile((4_000, 0), (4_000, 0.05), (4_000, -0.04)), CP, W_PRIME, 72, 9, 0.32, 0.005)
        steps = pacing_structure(plan)['steps']
        self.assertEqual(sum(step['duration']['meters'] for step in steps), 12_000)
        self.assertEqual(len(steps), len({s['target_w'] for s in plan['sections']}))   # one step per target here
        climb = max(steps, key=lambda step: step['target']['high'])
        self.assertEqual(climb['duration']['type'], 'distance')
        self.assertEqual(climb['target']['type'], 'power_watts')
        self.assertLess(climb['target']['low'], climb['target']['high'])
        self.assertIn('+5.0%', climb['instruction'])

    def test_equal_neighbouring_targets_merge_into_one_step(self):
        plan = {'sections': [
            {'start_m': 0, 'end_m': 1_000, 'grade_pct': 1.0, 'target_w': 250, 'time_s': 100},
            {'start_m': 1_000, 'end_m': 3_000, 'grade_pct': 2.5, 'target_w': 250, 'time_s': 240},
            {'start_m': 3_000, 'end_m': 4_000, 'grade_pct': 6.0, 'target_w': 300, 'time_s': 200}]}
        steps = pacing_structure(plan)['steps']
        self.assertEqual([s['duration']['meters'] for s in steps], [3_000, 1_000])
        self.assertEqual(steps[0]['label'], 'km 0.0–3.0')
        self.assertEqual(steps[0]['target'], {'type': 'power_watts', 'low': 242, 'high': 258})
        self.assertIn('+2.0%', steps[0]['instruction'])   # the distance-weighted grade

    def test_adds_the_plan_to_the_calendar_on_race_day_ready_for_devices(self):
        from training.services import garmin, wahoo
        from training.services.exporters import EXPORTERS, blocking
        response = self.post()
        self.assertEqual(response.status_code, 201)
        workout = Workout.objects.get(pk=response.json()['workout_id'])
        self.assertEqual((workout.athlete, workout.scheduled_date), (self.rider, self.race.event_date))
        self.assertEqual(workout.name, 'Race pacing: Hill race')
        self.assertEqual(sum(s['duration']['meters'] for s in workout.structure['steps']), 12_000)
        for check in (EXPORTERS['fit'].check, garmin.check, wahoo.check):
            self.assertEqual(blocking(check(workout.structure, self.rider)), [])
        with patch('training.services.season_analysis.fit_power_model', return_value=self.FIT):
            data = self.client.get(f'/api/events/{self.race.pk}/course/pacing/').json()
        self.assertEqual((data['workout_id'], data['can_add_workout']), (workout.id, True))

    def test_adding_again_updates_the_same_workout_and_its_garmin_copy(self):
        first = self.post().json()['workout_id']
        Workout.objects.filter(pk=first).update(name='renamed', garmin_workout_id='g1')
        with patch('training.services.garmin.sync_change') as sync:
            response = self.post()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'workout_id': first, 'created': False})
        self.assertEqual(Workout.objects.filter(athlete=self.rider).count(), 1)
        workout = Workout.objects.get(pk=first)
        self.assertEqual(workout.name, 'Race pacing: Hill race')
        self.assertTrue(workout.garmin_out_of_date)
        sync.assert_called_once()

    def test_race_day_targets_survive_later_edits_and_stay_out_of_workout_payloads(self):
        course_route = [[[0, 45, 7], [50, 45.00045, 7]]]
        RaceCourse.objects.filter(event=self.race).update(route=course_route)
        workout_id = self.post().json()['workout_id']
        snapshot = Workout.objects.get(pk=workout_id).race_pacing_snapshot
        self.assertEqual(snapshot['route'], course_route)
        self.assertEqual(len(snapshot['sections']), 3)
        self.assertNotIn('race_pacing_snapshot', self.client.get(f'/api/workouts/{workout_id}/').json())
        upcoming = self.client.get('/api/dashboard/').json()['upcoming']
        self.assertNotIn('race_pacing_snapshot', next(item for item in upcoming if item['id'] == workout_id))

        Event.objects.filter(pk=self.race.pk).update(event_date=date.today() - timedelta(days=1))
        RaceCourse.objects.filter(event=self.race).update(route=[], cda=0.6)
        with patch('training.services.garmin.sync_change'):
            self.assertEqual(self.post().status_code, 200)
        self.assertEqual(Workout.objects.get(pk=workout_id).race_pacing_snapshot, snapshot)

    def test_the_text_as_written_is_kept_beside_the_notes(self):
        workout_id = self.post().json()['workout_id']
        written = Workout.objects.get(pk=workout_id).notes
        self.assertRegex(written, PACING_SENTENCE)
        for plan in ({'race_pacing_event': self.race.pk, 'written': written}, {'race_pacing_event': self.race.pk}):   # new, and from before it was kept
            Workout.objects.filter(pk=workout_id).update(notes='Mine', plan=plan)
            with patch('training.services.garmin.sync_change'):
                self.assertEqual(self.post().status_code, 200)
            workout = Workout.objects.get(pk=workout_id)
            self.assertEqual((workout.notes, workout.plan), (written, {'race_pacing_event': self.race.pk, 'written': written}))

    def test_only_the_rider_adds_it(self):
        coach_user = get_user_model().objects.create_user('coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.client.force_login(coach_user)
        self.assertEqual(self.post().status_code, 403)
        with patch('training.services.season_analysis.fit_power_model', return_value=self.FIT):
            data = self.client.get(f'/api/events/{self.race.pk}/course/pacing/').json()
        self.assertFalse(data['can_add_workout'])
        self.client.force_login(get_user_model().objects.create_user('stranger'))
        Athlete.objects.create(user=get_user_model().objects.get(username='stranger'), name='Stranger')
        self.assertEqual(self.post().status_code, 404)
        self.assertFalse(Workout.objects.exists())

    def test_no_plan_no_workout(self):
        RaceCourse.objects.filter(event=self.race).delete()
        response = self.post()
        self.assertEqual((response.status_code, response.json()['status']), (409, 'no_course'))
        self.assertFalse(Workout.objects.exists())

    def test_a_moved_race_moves_its_workout(self):
        first = self.post().json()['workout_id']
        Event.objects.filter(pk=self.race.pk).update(event_date=self.race.event_date + timedelta(days=7))
        with patch('training.services.garmin.sync_change'):
            self.post()
        self.assertEqual(Workout.objects.get(pk=first).scheduled_date, self.race.event_date + timedelta(days=7))
