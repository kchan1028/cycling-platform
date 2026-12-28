"""The out-and-back drag test, checked on simulated rides whose drag area and wind are known."""
from math import cos, hypot, pi, radians, sin
from random import Random
from time import perf_counter
from unittest import TestCase
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase as DatabaseTestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services import analysis_rules as rules
from training.services.drag_results import analysis_id
from training.services.drag_test import drag_area, drag_runs, run_density
from training.services.race_pacing import DRIVETRAIN_EFFICIENCY, GRAVITY, air_density
from training.services.sensor_corrections import CACHE_KEYS

MASS, CRR = 80, 0.005
LAT, LNG = 37.0, -122.0


def ride(cda=0.30, wind=0.0, grade=0.0, passes=2, road=2500, watts=220, noise=0.0, temperature=15.0, start=0,
         turn_stop=0, slow_at=None, coast=0.0, climb_drift=0.0, positions=True, slow=()):
    """Samples, one a second, of `passes` of one straight road, starting and ending each at walking pace. `wind` (m/s) blows
    against the outward passes; `grade` is the road's slope outward, and `slow` numbers the passes ridden easily."""
    random = Random(1)
    density = air_density(100) * 288.15 / (273.15 + temperature)
    samples, second, metres = [], start, 0.0
    for number in range(passes):
        way = 1 if number % 2 == 0 else -1
        along, speed = 0.0, 3.0
        while along < road:
            power = 0 if coast and along % 500 > 500 * (1 - coast) else (90 if number in slow else watts) + 20 * random.uniform(-1, 1) * bool(noise)
            braking = slow_at is not None and number == 0 and slow_at < along < slow_at + 40
            air = speed + way * wind
            force = (power * DRIVETRAIN_EFFICIENCY / speed - 0.5 * density * cda * air * abs(air)
                     - MASS * GRAVITY * (CRR + way * grade))
            place = along if way == 1 else road - along
            shift = [random.gauss(0, noise), random.gauss(0, noise)] if noise else [0, 0]
            side = 3 * way   # each direction keeps to its own side of the road
            samples.append((second, metres, power, speed, 100 + place * grade + climb_drift * second / 3600,
                            [LAT + (place + shift[0]) / 111_320, LNG + (side + shift[1]) / (111_320 * cos(radians(LAT)))]
                            if positions else None, temperature))
            along += speed
            metres += speed
            # The last 60 m brake for the turn.
            speed = max(3.0, speed - 1.5) if road - along < 60 or braking else speed + force / MASS
            second += 1
        second += turn_stop
    return samples


def along(*turns):
    """A steady ride at 10 m/s along one straight road, turning at each of `turns` (metres)."""
    place, second, metres, samples = 0, 0, 0, []
    for turn in turns:
        way = 1 if turn > place else -1
        while place != turn:
            samples.append((second, metres, 220, 10.0, 100, [LAT + place / 111_320, LNG], 15))
            place, second, metres = place + 10 * way, second + 1, metres + 10
    return samples


def solve(samples, pauses=()):
    runs = drag_runs(samples, pauses)
    return runs, [drag_area(run, MASS, CRR) for run in runs if run['problem'] is None]


class DragTestTests(TestCase):
    def assert_cda(self, samples, cda, wind, within=0.005):
        runs, answers = solve(samples)
        self.assertEqual([run['problem'] for run in runs], [None])
        self.assertAlmostEqual(answers[0]['cda'], cda, delta=within)
        self.assertAlmostEqual(answers[0]['wind_ms'], wind, delta=0.15)

    def test_finds_the_drag_area_and_the_wind(self):
        for cda, wind in ((0.30, 0), (0.24, 0), (0.36, 2), (0.30, -2), (0.28, 3.5)):
            with self.subTest(cda=cda, wind=wind):
                self.assert_cda(ride(cda=cda, wind=wind), cda, wind)

    def test_a_slope_and_a_drifting_altimeter_cancel(self):
        self.assert_cda(ride(grade=0.008, wind=1), 0.30, 1)
        self.assert_cda(ride(grade=0.004, climb_drift=20), 0.30, 0, within=0.008)

    def test_gps_error_and_uneven_power_barely_move_it(self):
        self.assert_cda(ride(wind=1.5, noise=3), 0.30, 1.5, within=0.008)

    def test_warm_air_is_thinner_and_is_allowed_for(self):
        self.assert_cda(ride(temperature=35), 0.30, 0)
        warm, = drag_runs(ride(temperature=35))
        cold, = drag_runs(ride(temperature=5))
        self.assertLess(run_density(warm), run_density(cold))
        for item in ('out', 'back'):
            warm[item]['temperature'] = None
        self.assertAlmostEqual(run_density(warm), air_density(100), places=3)

    def test_each_pass_counts_in_one_pair_only(self):
        runs, answers = solve(ride(passes=6))
        self.assertEqual(len(runs), 3)
        for before, after in zip(runs, runs[1:]):
            self.assertGreaterEqual(after['start_seconds'], before['end_seconds'])
        self.assertTrue(all(abs(answer['cda'] - 0.30) < 0.005 for answer in answers))

    def test_says_why_a_pair_cannot_be_used(self):
        stopped = ride(turn_stop=rules.DRAG_MAX_TURN_SECONDS + 60)
        gap = [row for row in ride() if not 60 <= row[0] < 75]
        no_power = [(*row[:2], None if row[0] == 80 else row[2], *row[3:]) for row in ride()]
        flat_less = [(*row[:4], None, *row[5:]) for row in ride()]
        for name, samples, problem in (
                ('slow', ride(watts=90), 'slow'), ('traffic', ride(slow_at=1200), 'uneven'),
                ('coasting', ride(coast=0.2), 'uneven'), ('hilly', ride(grade=0.025, watts=420), 'hilly'),
                ('long stop', stopped, 'long_stop'), ('gap', gap, 'gaps'), ('power dropout', no_power, 'gaps'),
                ('no altitude', flat_less, 'no_altitude')):
            with self.subTest(name):
                run, = drag_runs(samples)
                self.assertEqual(run['problem'], problem)
                self.assertNotIn('out', run)
        run, = drag_runs(ride(), [(60, 62)])
        self.assertEqual(run['problem'], 'gaps')

    def test_only_standing_still_counts_toward_the_longest_stop(self):
        limit = rules.DRAG_MAX_TURN_SECONDS
        for stop, problem in ((limit - 2, None), (limit + 2, 'long_stop')):
            with self.subTest(stop=stop):
                run, = drag_runs(ride(turn_stop=stop))
                self.assertEqual(run['problem'], problem)

    def test_altitude_is_needed_at_both_ends_of_each_pass(self):
        samples = ride(grade=0.025, watts=420)
        only = lambda keep: [(*row[:4], row[4] if keep(row[0]) else None, *row[5:]) for row in samples]
        for name, keep in (('one reading', lambda second: second == 100), ('the first half only', lambda second: second < 100)):
            with self.subTest(name):
                run, = drag_runs(only(keep))
                self.assertEqual(run['problem'], 'no_altitude')

    def test_a_gap_across_either_end_of_a_pass_is_seen(self):
        samples = ride()
        run, = drag_runs(samples)
        seconds = [row[0] for row in samples]
        turned = next(row[0] for row, after in zip(samples, samples[1:]) if row[5][1] > LNG > after[5][1])
        # Both ends of both passes: the ride's own ends, and either side of the turn.
        for edge in (run['start_seconds'], turned - 20, turned + 20, run['end_seconds']):
            with self.subTest(edge=edge):
                self.assertIn(edge, seconds)
                broken = [row for row in samples if not edge - 12 <= row[0] <= edge + 12]
                self.assertEqual([run['problem'] for run in drag_runs(broken)], ['gaps'])

    def test_both_ways_must_be_long_enough_and_alike(self):
        samples = ride(road=1300)   # 1,000 m each way once the ends are left out
        turned = next(index for index, (row, after) in enumerate(zip(samples, samples[1:])) if row[5][1] > LNG > after[5][1])
        middle = samples[turned][1]

        def way_back(scale):
            """The same ride with the way back recorded `scale` times as long as the way out."""
            return [(second, metres if metres <= middle else middle + (metres - middle) * scale, watts,
                     speed if metres <= middle else speed * scale, *rest) for second, metres, watts, speed, *rest in samples]
        self.assertEqual([run['problem'] for run in drag_runs(way_back(1))], [None])
        self.assertEqual([run['problem'] for run in drag_runs(way_back(1.1))], ['lengths'])
        self.assertEqual(drag_runs(way_back(0.75)), [])   # under 800 m on the way back only
        longest, = drag_runs(ride(road=7000))
        for item in ('out', 'back'):
            self.assertLessEqual(longest[item]['metres'], rules.DRAG_MAX_PASS_METRES + 50)

    def test_the_rest_of_a_long_way_back_is_not_the_next_way_out(self):
        runs = drag_runs(ride(road=7000, passes=4))
        self.assertEqual([run['problem'] for run in runs], [None, None])
        self.assertAlmostEqual(runs[1]['start_seconds'] - runs[0]['start_seconds'], runs[1]['end_seconds'] - runs[0]['end_seconds'],
                               delta=2)   # the same part of the road both times

    def test_a_pair_that_cannot_be_used_does_not_shift_the_later_ones(self):
        samples = ride(passes=6)
        whole = drag_runs(samples)
        # A power dropout in the first pass, then in the way back of the second pair.
        for second, problems in ((100, ['gaps', None, None]), (whole[1]['end_seconds'] - 50, [None, 'gaps', None])):
            with self.subTest(second=second):
                runs = drag_runs([(*row[:2], None if row[0] == second else row[2], *row[3:]) for row in samples])
                self.assertEqual([run['problem'] for run in runs], problems)
                self.assertEqual([run['start_seconds'] for run in runs], [run['start_seconds'] for run in whole])

    def test_rolling_slowly_to_the_start_does_not_pair_with_the_first_pass(self):
        easy, test = ride(passes=1, watts=70), ride(passes=4)
        # Down the road to the start, turning round there: the test's own passes then run the other way.
        flipped = [(*row[:5], [2 * LAT + 2500 / 111_320 - row[5][0], row[5][1]], row[6]) for row in test]
        last = easy[-1]
        runs = drag_runs(easy + [(row[0] + last[0] + 1, row[1] + last[1] + 3, *row[2:]) for row in flipped])
        self.assertEqual([run['problem'] for run in runs], ['slow', None, None])
        self.assertGreater(runs[1]['start_seconds'], last[0])

    def test_a_steady_climb_is_measured_over_the_whole_pass(self):
        # A hair over the steepest slope allowed: averaging only inside the pass would measure it short and let it through.
        steep, allowed = rules.DRAG_MAX_GRADE_PCT * 1.01 / 100, rules.DRAG_MAX_GRADE_PCT * 0.99 / 100
        for every in (1, 5):
            with self.subTest(every=every):
                def recorded(grade):
                    return [row for row in ride(road=1300, grade=grade, watts=420) if row[0] % every == 0]
                self.assertEqual([run['problem'] for run in drag_runs(recorded(steep))], ['hilly'])
                self.assertEqual([run['problem'] for run in drag_runs(recorded(allowed))], [None])

    def test_a_speed_sensor_wrong_by_the_same_share_both_ways_is_refused(self):
        for share in (0.9, 1.1):
            speed_only = [(*row[:3], row[3] * share, *row[4:]) for row in ride()]
            wheel_size = [(row[0], row[1] * share, row[2], row[3] * share, *row[4:]) for row in ride()]
            both = [(row[0], row[1] * share, row[2], row[3] * (1 + share) / 2, *row[4:]) for row in ride()]
            distance_only = [(row[0], row[1] * share, *row[2:]) for row in ride()]
            for name, samples in (('speed', speed_only), ('speed and distance', wheel_size), ('distance', distance_only),
                                  ('both, by different shares', both)):
                with self.subTest(share=share, wrong=name):
                    self.assertEqual([run['problem'] for run in drag_runs(samples)], ['lengths'])

    def test_a_turn_missed_by_the_gps_does_not_shift_the_pairs_after_it(self):
        for lost in (120, 250, 600):   # metres each side of the first turn
            for frozen in (False, True):
                samples, held = [], None
                for row in ride(passes=4):
                    missing = abs(row[1] - 2500) < lost
                    held = held if missing else row[5]
                    samples.append((*row[:5], (held if frozen else None) if missing else row[5], row[6]))
                with self.subTest(lost=lost, frozen=frozen):
                    # Inside the road left out at a turn, the dropout does no harm.
                    self.assertEqual([run['problem'] for run in drag_runs(samples)], [None if lost < 150 else 'gaps', None])

    def test_a_false_altitude_in_a_slow_recording_is_ignored(self):
        samples = [row for row in ride() if row[0] % 5 == 0]
        for index in range(1, len(samples) - 1):
            for false in (0, 900):
                spiked = [*samples]
                spiked[index] = (*samples[index][:4], false, *samples[index][5:])
                with self.subTest(index=index, false=false):
                    self.assert_cda(spiked, 0.30, 0, within=0.01)

    def test_a_long_road_is_cut_to_the_longest_pass_not_refused(self):
        for share in (0.98, 1.02):   # speeds that add up to a little less or more than the recorded distance
            samples = [(*row[:3], row[3] * share, *row[4:]) for row in ride(road=7000)]
            with self.subTest(share=share):
                run, = drag_runs(samples)
                self.assertIsNone(run['problem'])
                self.assertAlmostEqual(run['out']['metres'], rules.DRAG_MAX_PASS_METRES * share, delta=40)

    def test_a_false_peak_in_speed_or_power_is_ignored(self):
        for every in (1, 5):
            samples = [row for row in ride(road=1300) if row[0] % every == 0]
            for column, false in ((3, 35), (2, 2400)):
                for index in range(1, len(samples) - 1):
                    row = samples[index]
                    peaked = [*samples[:index], (*row[:column], false, *row[column + 1:]), *samples[index + 1:]]
                    with self.subTest(every=every, column=column, index=index):
                        self.assert_cda(peaked, 0.30, 0, within=0.01)

    def test_riding_past_the_start_does_not_give_passes_to_two_pairs(self):
        runs = drag_runs(along(1500, -1500, 1500, -1500))
        self.assertEqual(len(runs), 2)
        self.assertGreaterEqual(runs[1]['start_seconds'], 450)   # the third pass, not what was left of the second

    def test_a_second_road_is_a_test_of_its_own(self):
        west = 2010 / (111_320 * cos(radians(LAT)))
        side = [(row[0], row[1], *row[2:5], [LAT, LNG - (10 + 20 * number) / (111_320 * cos(radians(LAT)))], row[6])
                for number, row in enumerate(ride(passes=1)[:100])]
        for second_test, expected in (
                (ride(passes=4), [None, None]),                       # its first pass counts
                (ride(passes=5, slow=(0,)), ['slow', None, None]),    # unless it was the ride to its start
                (ride(passes=4, slow=(0,)), ['slow', None])):         # or a failed first pass
            samples = []
            for part, shift in ((ride(passes=2), 0), (side, 0), (second_test, west)):
                second, metres = (samples[-1][0] + 1, samples[-1][1] + 10) if samples else (0, 0)
                samples += [(second + row[0], metres + row[1], *row[2:5], [row[5][0], row[5][1] - shift], row[6]) for row in part]
            with self.subTest(expected=expected):
                self.assertEqual([run['problem'] for run in drag_runs(samples)], [None, *expected])

    def test_a_frozen_place_during_a_pass_is_a_gap_even_when_the_distance_freezes_too(self):
        for columns in ((5,), (1, 5)):
            for lasting in (4, 10, 40):
                samples, held = [], None
                for row in ride():
                    held = row if row[0] <= 80 or held is None else held
                    frozen = 80 < row[0] < 80 + lasting
                    samples.append(tuple(held[index] if frozen and index in columns else value for index, value in enumerate(row)))
                with self.subTest(columns=columns, lasting=lasting):
                    run, = drag_runs(samples)
                    self.assertEqual(run['problem'], None if lasting == 4 else 'gaps')

    def test_a_freeze_of_place_and_distance_does_not_shift_the_pairs_after_it(self):
        whole = ride(passes=4)
        turn = next(row[0] for row in whole if row[1] >= 2500)
        for start in (turn - 60, turn - 30, turn - 10, turn + 5, turn + 40):
            held = next(row for row in whole if row[0] == start)
            samples = [(row[0], held[1], *row[2:5], held[5], row[6]) if start < row[0] < start + 30 else row for row in whole]
            with self.subTest(start=start - turn):
                runs = drag_runs(samples)
                self.assertEqual(len(runs), 2)
                self.assertIsNone(runs[1]['problem'])

    def test_a_turn_is_found_wherever_it_falls_and_however_wide_the_road(self):
        for wide in (6, 18, 28):   # metres between the two directions
            for extra in range(0, 26, 3):
                samples = []
                for row in ride(road=1500 + extra):
                    side = (wide / 2 - 3) * (1 if row[5][1] > LNG else -1) / (111_320 * cos(radians(LAT)))
                    samples.append((*row[:5], [row[5][0], row[5][1] + side], row[6]))
                with self.subTest(wide=wide, extra=extra):
                    self.assert_cda(samples, 0.30, 0)

    def test_a_pass_that_turned_back_early_does_not_shift_the_pairs_after_it(self):
        # Legs of 1200, 1200, 1000, 1200, 1200 and 1200 m at 10 m/s: the third turns too soon.
        runs = drag_runs(along(1200, 0, 1000, -200, 1000, -200))
        self.assertEqual([run['problem'] for run in runs], [None, 'short', None])
        self.assertGreaterEqual(runs[2]['start_seconds'], 460)
        # However early it turned, even by a few metres past the start.
        for short in range(20, 1100, 20):
            with self.subTest(short=short):
                runs = [run for run in drag_runs(along(1200, 0, short, short - 1200, short, short - 1200)) if not run['problem']]
                self.assertEqual(len(runs), 2)
                self.assertGreaterEqual(runs[1]['start_seconds'], 240 + short / 10 + 120)
        # As a failed first pass, and as a short ride to the start.
        self.assertEqual([run['problem'] for run in drag_runs(along(1000, -200, 1000, -200))], ['short', None])
        found = drag_runs(along(600, -900, 600, -900, 600))
        self.assertEqual([run['problem'] for run in found], ['short', None, None])

    def test_a_road_just_long_enough_is_never_lost(self):
        needed = rules.DRAG_MIN_PASS_METRES + 2 * rules.DRAG_TURN_METRES
        for road in range(needed - 60, needed + 200, 10):
            samples = along(road, 0)
            last = samples[-1]
            samples.append((last[0] + 1, last[1] + 10, *last[2:5], [LAT, LNG], 15))
            with self.subTest(road=road):
                self.assertEqual([run['problem'] for run in drag_runs(samples)], [None] if road >= needed else [])

    def test_the_longest_stop_allowed_is_allowed_exactly(self):
        for every in (1, 5):
            for extra, problem in ((0, None), (every + 1, 'long_stop')):
                samples = ride(turn_stop=rules.DRAG_MAX_TURN_SECONDS + extra)
                turned = next(index for index, (before, row) in enumerate(zip(samples, samples[1:])) if row[0] - before[0] > 5)
                kept = samples[turned::-every][::-1] + samples[turned + 1::every]
                with self.subTest(every=every, extra=extra):
                    self.assertEqual([run['problem'] for run in drag_runs(kept)], [problem])

    def test_a_long_pause_with_the_recording_running_is_a_long_stop(self):
        whole = ride()
        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
        for seconds, problem in ((200, None), (400, 'long_stop')):
            at = whole[turned]
            still = [(at[0] + second, *at[1:]) for second in range(seconds)]   # the last speed is held, as some devices do
            samples = whole[:turned] + still + [(row[0] + seconds, *row[1:]) for row in whole[turned:]]
            with self.subTest(seconds=seconds):
                run, = drag_runs(samples, [(at[0], at[0] + seconds)])
                self.assertEqual(run['problem'], problem)

    def test_a_stop_is_measured_by_what_moved_not_only_by_the_speed(self):
        whole = ride()
        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
        at = whole[turned]
        for seconds, problem in ((200, None), (400, 'long_stop')):
            # Standing with the last speed held, and no pause recorded.
            still = [(at[0] + second, *at[1:]) for second in range(seconds)]
            samples = whole[:turned] + still + [(row[0] + seconds, *row[1:]) for row in whole[turned:]]
            with self.subTest(seconds=seconds):
                self.assertEqual([run['problem'] for run in drag_runs(samples)], [problem])

    def test_a_gap_without_moving_is_all_standing(self):
        whole = [row for row in ride() if row[0] % 5 == 0]
        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
        at = whole[turned]
        for seconds, problem in ((300, None), (304, 'long_stop')):
            samples = whole[:turned + 1] + [(row[0] + seconds, *row[1:]) for row in whole[turned:]]
            with self.subTest(seconds=seconds, at=at[0]):
                self.assertEqual([run['problem'] for run in drag_runs(samples)], [problem])

    def test_a_recorded_pause_counts_in_full_across_a_gap(self):
        for every in (1, 5):
            for seconds, problem in ((300, None), (305, 'long_stop')):
                whole = [row for row in ride() if row[0] % every == 0]
                turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
                stop = whole[turned][0]
                samples = whole[:turned + 1] + [(row[0] + seconds, *row[1:]) for row in whole[turned + 1:]]
                with self.subTest(every=every, seconds=seconds):
                    run, = drag_runs(samples, [(stop, stop + seconds)])
                    self.assertEqual(run['problem'], problem)

    def test_a_road_that_bends_too_much_is_refused_as_the_wind_changes_along_it(self):
        # Degrees turned over 2.5 km, of which the pass leaves out 150 m at each end.
        for sweep, problem in ((0, None), (30, None), (60, None), (120, None), (160, 'bends'), (180, 'bends')):
            samples = []
            for row in along(2500, 0):
                place = round((row[5][0] - LAT) * 111_320)
                turn = radians(sweep) * place / 2500
                x, y = (2500 / radians(sweep) * sin(turn), 2500 / radians(sweep) * (1 - cos(turn))) if sweep else (place, 0)
                samples.append((*row[:5], [LAT + x / 111_320, LNG + y / (111_320 * cos(radians(LAT)))], row[6]))
            with self.subTest(sweep=sweep):
                self.assertEqual([run['problem'] for run in drag_runs(samples)], [problem])

    def test_each_way_off_in_the_opposite_direction_is_refused(self):
        whole = ride()
        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
        for column, name in ((1, 'distance'), (3, 'speed')):
            for share, problem in ((0.04, 'lengths'), (0.01, None)):
                samples, metres = [], 0
                for index, row in enumerate(whole):
                    scale = 1 + share if index < turned else 1 - share
                    metres += (row[1] - whole[index - 1][1]) * scale if index else 0
                    samples.append((row[0], metres, *row[2:]) if column == 1 else (*row[:3], row[3] * scale, *row[4:]))
                with self.subTest(wrong=name, share=share):
                    self.assertEqual([run['problem'] for run in drag_runs(samples)], [problem])

    def test_a_road_that_swings_from_side_to_side_too_much_is_refused(self):
        def zigzag(advance, swing_every):
            """A road that gains `advance` of each metre ridden, swinging from side to side."""
            samples, side = [], (1 - advance ** 2) ** 0.5
            for row in along(2500, 0):
                place = round((row[5][0] - LAT) * 111_320)
                across = side * abs((place + swing_every / 2) % swing_every - swing_every / 2)
                samples.append((*row[:5], [LAT + advance * place / 111_320, LNG + across / (111_320 * cos(radians(LAT)))], row[6]))
            return samples
        # Tight swings cut across by the GPS hops show up as lengths that disagree; wide ones as a road that bends.
        for swing_every, advance, problem in (
                (100, 0.99, None), (200, 0.99, None), (400, 0.99, None), (100, 0.96, None), (200, 0.96, None), (400, 0.96, None),
                (100, 0.92, 'lengths'), (200, 0.92, 'lengths'), (400, 0.92, None), (1000, 0.82, None), (1000, 0.78, 'bends')):
            with self.subTest(swing_every=swing_every, advance=advance):
                self.assertEqual([run['problem'] for run in drag_runs(zigzag(advance, swing_every))], [problem])

    def test_what_the_most_a_road_may_bend_adds_to_the_error_of_a_wind(self):
        cda, mass, crr, hop = 0.28, 80, 0.005, 90
        air = {'altitude': 0, 'temperature': 15}
        density = run_density({'out': air, 'back': air})

        def ridden(headings, wind_ms, wind_from, steady_speed):
            """A pass at 36 km/h or at 240 W, with the wind from the side and along the road at each hop's heading."""
            seconds = joules = square = cube = 0
            for heading in headings:
                along_road, across = wind_ms * cos(heading - wind_from), wind_ms * sin(heading - wind_from)

                def watts(speed):
                    push = density * cda * (speed + along_road) * hypot(speed + along_road, across) / 2
                    return speed * (push + crr * mass * GRAVITY) / DRIVETRAIN_EFFICIENCY
                low, high = (10, 10) if steady_speed else (1, 30)
                for _ in range(0 if steady_speed else 40):
                    middle = (low + high) / 2
                    low, high = (middle, high) if watts(middle) < 240 else (low, middle)
                seconds, joules = seconds + hop / low, joules + watts(low) * hop / low
                square, cube = square + low * hop, cube + low ** 2 * hop
            return {'seconds': seconds, 'metres': hop * len(headings), 'joules': joules, 'square': square,
                    'cube': cube, 'speed_change': 0, 'rise': 0, **air}

        def worst(out, wind_ms, steady_speed):
            """The largest error (percent) over winds from every direction."""
            back = [heading + pi for heading in reversed(out)]
            return max(abs(drag_area({'out': ridden(out, wind_ms, radians(degrees), steady_speed),
                                      'back': ridden(back, wind_ms, radians(degrees), steady_speed)}, mass, crr)['cda'] / cda - 1) * 100
                       for degrees in range(0, 360, 30))
        # Both about 80% as straight as they are long: a steady arc, and a road that swings to and fro.
        roads = {'arc': [radians(130) * (step / 49 - 0.5) for step in range(50)],
                 'swings': [radians(37) * (1 if step // 5 % 2 else -1) for step in range(50)]}
        for steady_speed in (True, False):
            straight = worst([0] * 50, rules.DRAG_MAX_WIND_MS, steady_speed)
            self.assertLess(straight, 8)
            for name, road in roads.items():
                with self.subTest(road=name, steady_speed=steady_speed):
                    self.assertLess(worst(road, rules.DRAG_MAX_WIND_MS, steady_speed), straight + 3.2)
                    self.assertLess(worst(road, 1, steady_speed), 1)

    def test_a_distance_a_little_high_does_not_make_a_straight_road_bend(self):
        samples = [(row[0], row[1] * 1.03, *row[2:]) for row in ride()]
        self.assertEqual([run['problem'] for run in drag_runs(samples)], [None])

    def test_exactly_the_slowest_speed_allowed_is_fast_enough(self):
        speed = rules.DRAG_MIN_SPEED_KMH / 3.6
        for road in (1500, 2000, 2500):
            for share, problem in ((1, None), (0.99, 'slow')):
                samples, metres = [], 0.0
                while metres <= 2 * road:
                    place = metres if metres < road else 2 * road - metres
                    samples.append((len(samples), metres, 120, speed * share, 100, [LAT + place / 111_320, LNG], 15))
                    metres += speed * share
                with self.subTest(road=road, share=share):
                    self.assertEqual([run['problem'] for run in drag_runs(samples)], [problem])

    def test_thousands_of_pauses_are_read_quickly(self):
        whole = ride()
        turned = next(index for index, row in enumerate(whole) if row[1] >= 2500)
        at, long = whole[turned], 20_000
        samples = (whole[:turned] + [(at[0] + second, *at[1:]) for second in range(long)]
                   + [(row[0] + long, *row[1:]) for row in whole[turned:]])
        started = perf_counter()
        run, = drag_runs(samples, [(at[0] + second, at[0] + second + 1) for second in range(0, long, 2)])
        self.assertEqual(run['problem'], 'long_stop')
        self.assertLess(perf_counter() - started, 5)

    def test_thousands_of_turns_are_read_quickly(self):
        samples = along(*[300 * (number % 2 == 0) for number in range(2000)])
        started = perf_counter()
        self.assertEqual(drag_runs(samples), [])
        self.assertLess(perf_counter() - started, 10)

    def test_the_shared_road_is_measured_exactly_wherever_each_way_ends(self):
        needed = rules.DRAG_MIN_PASS_METRES + 2 * rules.DRAG_TURN_METRES
        for turn in range(needed - 20, needed + 90, 10):
            for finish in range(-80, 100, 10):   # past the start, or short of it
                shared = turn - max(0, finish + 10)   # the last sample is 10 m before the finish
                with self.subTest(turn=turn, finish=finish):
                    found = [run['problem'] for run in drag_runs(along(turn, finish))]
                    self.assertEqual(found, [None] if shared >= needed else [])

    def test_a_short_out_and_back_on_its_own_is_not_a_test(self):
        self.assertEqual(drag_runs(along(700, 0, 700, 0)), [])

    def test_a_distance_that_freezes_while_moving_is_a_gap(self):
        samples = [(row[0], 800, *row[2:]) if 80 <= row[0] < 140 else row for row in along(2500, 0)]
        run, = drag_runs(samples)
        self.assertEqual(run['problem'], 'gaps')

    def test_two_samples_in_the_same_second_do_not_crash(self):
        samples = ride()
        first = drag_runs(samples)[0]['start_seconds']
        for index in range(first - 8, first + 8):
            copy = [*samples]
            copy[index] = (copy[index - 1][0], *copy[index][1:])
            self.assertEqual(len(drag_runs(copy)), 1)

    def test_one_false_altitude_at_the_end_of_a_pass_is_ignored(self):
        samples = ride()
        whole, = drag_runs(samples)
        first = whole['start_seconds']
        for second in range(first - 4, first + 5):
            with self.subTest(second=second):
                self.assert_cda([(*row[:4], 0, *row[5:]) if row[0] == second else row for row in samples], 0.30, 0)

    def test_slow_passes_never_shift_the_pairs_of_a_test(self):
        # (passes, the slow ones, the passes each usable pair should be made of), counting passes from 0.
        for passes, slow, expected in (
                (6, (2,), [(0, 1), (4, 5)]),            # a slow one in the middle
                (4, (0,), [(2, 3)]),                    # a failed first pass: 1 isn't joined to 2
                (6, (0,), [(2, 3), (4, 5)]),
                (5, (0,), [(1, 2), (3, 4)]),            # the ride to the start
                (6, (0, 5), [(1, 2), (3, 4)]),          # and the ride home
                (4, (0, 1), [(2, 3)]),
                (5, (0, 1, 2), [(3, 4)])):
            with self.subTest(passes=passes, slow=slow):
                samples = ride(passes=passes, slow=slow)
                starts = [row[0] for before, row in zip([(0, -1)] + samples, samples) if row[1] // 2500 > before[1] // 2500]
                found = [tuple(sum(start <= second for start in starts) - 1 for second in (run['start_seconds'], run['end_seconds']))
                         for run in drag_runs(samples) if run['problem'] is None]
                self.assertEqual(found, expected)

    def test_a_slower_recording_gives_the_same_answer(self):
        for every in (2, 3, 5):
            for offset in range(every):
                for road in (1300, 2500):
                    with self.subTest(every=every, offset=offset, road=road):
                        runs, answers = solve(ride(road=road, wind=1)[offset::every])
                        self.assertEqual([run['problem'] for run in runs], [None])
                        self.assertAlmostEqual(answers[0]['cda'], 0.30, delta=0.01)
                        self.assertAlmostEqual(runs[0]['out']['metres'], runs[0]['back']['metres'],
                                               delta=0.02 * runs[0]['out']['metres'])

    def test_a_dropout_across_the_end_of_a_pass_is_measured_whole(self):
        samples = ride()
        run, = drag_runs(samples)
        start = run['start_seconds']
        broken = [(*row[:5], None if start - 8 <= row[0] <= start + 3 else row[5], row[6]) for row in samples]
        self.assertEqual([item['problem'] for item in drag_runs(broken)], ['gaps'])

    def test_the_road_must_be_recorded_all_the_way(self):
        samples = ride()
        turned = next(row[0] for row, after in zip(samples, samples[1:]) if row[5][1] > LNG > after[5][1])

        def placed(keep, column):
            return [tuple(None if index == column and not keep(row[0]) else value for index, value in enumerate(row))
                    for row in samples]
        for name, column in (('position', 5), ('distance', 1)):
            for part, keep, problems in (
                    ('dropout', lambda second: not 100 <= second < 115, ['gaps']),
                    ('short dropout', lambda second: not 100 <= second < 103, [None]),
                    ('start, turn and finish only',
                     lambda second: second < 3 or abs(second - turned) < 30 or second > samples[-1][0] - 3, ['gaps'])):
                with self.subTest(name, part=part):
                    self.assertEqual([run['problem'] for run in drag_runs(placed(keep, column))], problems)

    def test_damaged_recordings_never_fail(self):
        """Opening the ride page works this out, so no recording may raise: readings missing, repeated, late or absurd."""
        random = Random(7)
        clean = ride(road=1300)
        for attempt in range(150):
            samples = [list(row) for row in clean[::random.choice((1, 1, 3, 5))]]
            for _ in range(random.choice((1, 3, 40))):
                row = random.choice(samples)
                row[random.randrange(1, 7)] = None
            if attempt % 3 == 0:
                random.choice(samples)[random.choice((1, 2, 3, 4, 6))] = random.choice((0, 1e9, -5))
            if attempt % 4 == 0:
                samples[random.randrange(1, len(samples))][0] -= random.choice((1, 5, 60))
            if attempt % 5 == 0:
                samples[-1][3] = None
            with self.subTest(attempt=attempt):
                for run in drag_runs([tuple(row) for row in samples], [(80, 90)] if attempt % 7 == 0 else ()):
                    if run['problem'] is None:
                        self.assertIn('cda', drag_area(run, MASS, CRR))

    def test_a_corrupt_distance_neither_exhausts_memory_nor_hides_the_test(self):
        clean = drag_runs(ride())
        for name, jump in (('spike', 1e12), ('reset', -1500)):
            with self.subTest(name):
                # The distance jumps at the turn and stays off by that much.
                broken = [(row[0], max(0, row[1] + jump) if row[1] > 2500 else row[1], *row[2:]) for row in ride()]
                self.assertEqual([run['problem'] for run in drag_runs(broken)], [run['problem'] for run in clean])
        steady = [(second, second * 39.0, 200, 39.0, 0, [LAT, LNG], 15) for second in range(0, 200_000, 100)]
        self.assertEqual(drag_runs(steady), [])   # 7,800 km: read only as far as a ride could go

    def test_no_answer_in_a_strong_wind_or_with_impossible_numbers(self):
        run, = drag_runs(ride(wind=5, watts=300))
        answer = drag_area(run, MASS, CRR)
        self.assertEqual((answer['cda'], answer['problem']), (None, 'windy'))
        self.assertAlmostEqual(answer['wind_ms'], 5, delta=0.2)
        run, = drag_runs(ride())
        self.assertEqual(drag_area(run, MASS, 0.05), {'cda': None, 'wind_ms': None, 'problem': 'impossible'})

    def test_other_rides_have_no_pairs(self):
        self.assertEqual(drag_runs([]), [])
        self.assertEqual(drag_runs(ride(passes=1)), [])
        self.assertEqual(drag_runs(ride(road=900)), [])   # under 800 m once the turn is left out
        self.assertEqual(drag_runs(ride(positions=False)), [])

    def test_nothing_saved_says_where_the_ride_was(self):
        run, = drag_runs(ride())
        self.assertEqual(set(run), {'start_seconds', 'end_seconds', 'problem', 'out', 'back'})
        self.assertEqual(set(run['out']), {'seconds', 'metres', 'joules', 'square', 'cube', 'speed_change', 'rise', 'altitude',
                                           'temperature'})


@patch('training.services.interval_analysis.get_activity_streams')
class SavedWithTheRideTests(DatabaseTestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('tester')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Tester', health_data_consent_at=timezone.now())

    def open_ride(self, fetch, samples, efforts=None, **fields):
        """Opens the ride page on a Strava ride with these samples and returns what was saved, and the reply."""
        activity = Activity.objects.create(**{
            'athlete': self.athlete, 'source': 'strava', 'strava_id': Activity.objects.count() + 1, 'sport_type': 'Ride',
            'started_at': timezone.now(), 'duration_seconds': 700, 'best_efforts': efforts or {'power': {}}, **fields})
        names = ('time', 'distance', 'watts', 'velocity_smooth', 'altitude', 'latlng', 'temp')
        fetch.return_value = {name: {'data': list(values)} for name, values in zip(names, zip(*samples))}
        reply = self.client.post(f'/api/activities/{activity.pk}/timeline/', {'source': 'strava'})
        self.assertEqual(reply.status_code, 200, reply.content)
        activity.refresh_from_db()
        return activity.best_efforts, reply.json()

    def test_opening_the_ride_saves_its_passes(self, fetch):
        saved, reply = self.open_ride(fetch, ride(cda=0.27, wind=1))
        run, = saved['drag_runs']
        self.assertAlmostEqual(drag_area(run, MASS, CRR)['cda'], 0.27, delta=0.005)
        self.assertNotIn('_drag_runs', reply)
        # The drag test read next is known to come from this analysis.
        result = self.client.get(f'/api/activities/{Activity.objects.get().pk}/drag-test/').json()
        self.assertEqual(len(result['pairs']), 1)
        self.assertEqual(reply['drag_analysis'], result['analysis'])

    def test_the_timeline_names_its_analysis_only_when_it_was_saved(self, fetch):
        _, reply = self.open_ride(fetch, ride(passes=1))   # no passes is an answer too
        activity = Activity.objects.get()
        self.assertFalse(reply['drag_waiting'])
        self.assertEqual(reply['drag_analysis'], self.client.get(f'/api/activities/{activity.pk}/drag-test/').json()['analysis'])
        Activity.objects.filter(pk=activity.pk).update(best_efforts=None)   # not analysed yet, so nothing is saved
        reply = self.client.post(f'/api/activities/{activity.pk}/timeline/', {'source': 'strava'}).json()
        self.assertIsNone(reply['drag_analysis'])
        self.assertFalse(reply['drag_waiting'])   # nothing to wait for

    def test_passes_found_before_the_ride_is_analysed_are_said_to_be_waiting(self, fetch):
        _, reply = self.open_ride(fetch, ride())
        self.assertFalse(reply['drag_waiting'])
        activity = Activity.objects.get()
        Activity.objects.filter(pk=activity.pk).update(best_efforts=None)
        reply = self.client.post(f'/api/activities/{activity.pk}/timeline/', {'source': 'strava'}).json()
        self.assertEqual((reply['drag_analysis'], reply['drag_waiting']), (None, True))

    @patch('training.views.save_timeline_records', return_value=False)
    def test_the_timeline_names_no_analysis_when_saving_it_was_refused(self, _, fetch):
        _, reply = self.open_ride(fetch, ride())
        self.assertIsNone(reply['drag_analysis'])

    def test_excluding_power_is_another_analysis_though_the_pair_keeps_its_times(self, fetch):
        _, before = self.open_ride(fetch, ride())
        activity = Activity.objects.get()
        correction, named = before['sensor_correction'], before['drag_analysis']
        times = [(run['start_seconds'], run['end_seconds']) for run in activity.best_efforts['drag_runs']]
        for sensor, problem in (('cadence', None), ('power', 'gaps')):   # without power the pair is found, but can't be used
            with self.subTest(sensor):
                reply = self.client.post(f'/api/activities/{activity.pk}/sensor-corrections/', {
                    'recording_key': correction['recording_key'], 'recording_token': correction['recording_token'],
                    'sensor': sensor, 'start': 0, 'end': None, 'revision': correction['revision']}, content_type='application/json')
                self.assertLess(reply.status_code, 300, reply.content)
                after = self.client.post(f'/api/activities/{activity.pk}/timeline/', {'source': 'strava'}).json()
                correction = after['sensor_correction']
                result = self.client.get(f'/api/activities/{activity.pk}/drag-test/').json()
                self.assertEqual(after['drag_analysis'], result['analysis'])
                self.assertEqual([(pair['start_seconds'], pair['end_seconds']) for pair in result['pairs']], times)
                self.assertEqual([pair['problem'] for pair in result['pairs']], [problem])
                self.assertEqual(result['analysis'] == named, sensor == 'cadence')   # cadence says nothing about drag

    def test_an_analysis_keeps_its_name_however_the_database_writes_numbers(self, _):
        self.assertEqual(analysis_id([{'rise': -0.0, 'ends': (5, 2.0)}]), analysis_id([{'ends': [5.0, 2], 'rise': 0}]))
        self.assertNotEqual(analysis_id([{'rise': 1}]), analysis_id([{'rise': 1.5}]))

    def test_rides_whose_power_says_nothing_about_drag_and_rides_without_pairs_save_none(self, fetch):
        for name, samples, fields in (('indoor', ride(), {'is_indoor': True}), ('virtual', ride(), {'sport_type': 'VirtualRide'}),
                                      ('estimated', ride(), {'avg_power_source': 'estimated'}),
                                      ('e-bike', ride(), {'sport_type': 'EBikeRide'}), ('one way', ride(passes=1), {})):
            with self.subTest(name):
                saved, _ = self.open_ride(fetch, samples, {'power': {}, 'drag_runs': [{'problem': 'slow'}]}, **fields)
                self.assertNotIn('drag_runs', saved)

    def test_excluding_power_drops_the_passes(self, fetch):
        self.assertEqual([sensor for sensor, keys in CACHE_KEYS.items() if 'drag_runs' in keys], ['power'])
