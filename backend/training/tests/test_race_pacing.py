"""Race pacing from the rider's own CP and W′: the physics, the plan, and the endpoint."""
from datetime import date, timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, Event, RaceCourse
from training.services.race_pacing import (
    SEA_LEVEL_AIR, pace_course, sections, speed_for_power,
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
