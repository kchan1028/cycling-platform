from django.test import SimpleTestCase

from training.services.race_course import course_route
from training.services.race_pacing_review import review_pacing


def position(metres):
    return (45 + metres / 111_194.927, 7)


class PacingReviewTests(SimpleTestCase):
    def snapshot(self):
        return {
            'route': course_route([(*position(metres), 500, 0) for metres in (0, 100, 200)]),
            'sections': [{'start_m': start, 'end_m': start + 100, 'target_w': 225, 'time_s': 15}
                         for start in (0, 100)],
        }

    def test_positions_exclude_the_ride_to_the_start_and_split_at_section_boundaries(self):
        samples = [(second, position(second * 10 - 100), 210 if second < 20 else 240)
                   for second in range(31)]
        first, last = review_pacing(self.snapshot(), samples, (), measured_power=True)['sections']
        for row, watts, start in ((first, 210, 10), (last, 240, 20)):
            self.assertEqual((row['time_recorded_s'], row['power_recorded_s'], row['power_recorded_w']),
                             (10, 10, watts))
            self.assertEqual(row['route_coverage_pct'], 100)
            self.assertAlmostEqual(row['timeline_start_s'], start, places=1)

    def test_detour_missing_gps_and_pauses_do_not_fake_course_or_power_coverage(self):
        samples = [(second, position(second * 10), 215) for second in range(21)]
        samples[4] = (4, (46, 7), 600)
        samples[17] = (17, None, 600)
        review = review_pacing(self.snapshot(), samples, [(11, 15)], measured_power=True)
        self.assertTrue(review['off_course'])
        for row in review['sections']:
            self.assertEqual(row['route_coverage_pct'], 80)
        self.assertEqual(review['sections'][1]['power_recorded_s'], 4)
        self.assertEqual(review['sections'][1]['power_recorded_w'], 215)

    def test_power_without_known_provenance_is_not_compared(self):
        samples = [(second, position(second * 10), 215) for second in range(21)]
        review = review_pacing(self.snapshot(), samples, (), measured_power=False)
        self.assertEqual(review['status'], 'matched')
        self.assertEqual(review['sections'][0]['time_recorded_s'], 10)
        self.assertIsNone(review['sections'][0]['power_recorded_w'])

    def test_course_gaps_never_create_a_gps_line_between_gpx_segments(self):
        route = course_route([(*position(0), 400, 0), (*position(25), 400, 0),
                              (*position(1000), 400, 1), (*position(1100), 400, 1)])
        self.assertEqual(len(route), 2)
        self.assertAlmostEqual(route[0][-1][0], 25, places=1)
        self.assertEqual(route[0][-1][0], route[1][0][0])
        self.assertAlmostEqual(route[1][-1][0], 125, places=1)
