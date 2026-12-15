"""The workout start on a Strava ride is found by lining the planned power targets up with the recorded power,
proposed with a confidence, and replaced by the rider's own start when they give one."""
import random
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, Workout
from training.services.interval_analysis import _timed_steps
from training.services.workout_start import find_workout_start
from training.tests.test_interval_analysis import START, step

FTP = 250
INTERVALS = [step('warmup', 300, type='power_ftp', low=50, high=60)]
for _ in range(4):
    INTERVALS += [step('work', 180, type='power_ftp', low=105, high=115), step('recovery', 120, type='power_ftp', low=45, high=55)]
INTERVALS += [step('cooldown', 300, type='power_ftp', low=45, high=55)]


def ridden(lead_in, steps, tail=300, seed=1):
    """(second, watts) for a ride: easy riding, the workout from `lead_in`, then easy riding again."""
    noise = random.Random(seed)
    watts = [noise.gauss(150, 25) for _ in range(lead_in)]
    for s in steps:
        target = s['target']
        level = (target['low'] + target['high']) / 2 * FTP / 100
        watts += [noise.gauss(level, 15) for _ in range(s['duration']['seconds'])]
    watts += [noise.gauss(150, 25) for _ in range(tail)]
    return [(second, max(0.0, w)) for second, w in enumerate(watts)]


class WorkoutStartTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('start-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', ftp=FTP, health_data_consent_at=timezone.now())
        self.ride = Activity.objects.create(athlete=self.athlete, started_at=START, duration_seconds=4000, strava_id=31)
        self.workout = Workout.objects.create(athlete=self.athlete, completed_activity=self.ride, scheduled_date=START.date(),
                                              name='4 x 3 min', workout_type='VO2',
                                              structure={'version': 1, 'steps': INTERVALS})

    def find(self, samples):
        return find_workout_start(self.ride, _timed_steps(self.workout), samples, samples[-1][0])

    def test_the_start_is_found_where_the_targets_line_up(self):
        found = self.find(ridden(612, INTERVALS))
        self.assertLessEqual(abs(found['start_seconds'] - 612), 5)
        self.assertGreater(found['confidence'], 0.9)

    def test_it_holds_without_the_riders_ftp_and_through_dropouts(self):
        samples = [(second, None if 900 <= second < 960 else watts) for second, watts in ridden(450, INTERVALS, seed=2)]
        with patch('training.services.workout_start.ride_ftp', return_value=(None, None)):
            found = self.find(samples)
        self.assertLessEqual(abs(found['start_seconds'] - 450), 5)

    def test_no_clear_match_proposes_nothing(self):
        steady = [step('work', 1800, type='power_ftp', low=65, high=75)]
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': steady})
        self.workout.refresh_from_db()
        self.assertIsNone(self.find(ridden(300, steady)))           # one target: nothing to line up
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': INTERVALS})
        self.workout.refresh_from_db()
        flat = [(second, 150.0 + (second % 7)) for second in range(3000)]
        self.assertIsNone(self.find(flat))                          # the rider never did the intervals
        self.assertIsNone(self.find([(second, None) for second in range(3000)]))   # no power
        self.assertIsNone(self.find(ridden(0, INTERVALS, tail=0)[:1000]))           # shorter than the workout

    def test_a_workout_ridden_twice_over_is_unclear(self):
        short = [step('work', 60, type='power_watts', low=95, high=105), step('work', 60, type='power_watts', low=295, high=305),
                 step('work', 60, type='power_watts', low=95, high=105)]
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': short})
        self.workout.refresh_from_db()
        once = [100.0] * 60 + [300.0] * 60 + [100.0] * 60
        self.assertIsNone(self.find(list(enumerate(once + once))))
        self.assertEqual(self.find(list(enumerate([150.0] * 60 + once + [150.0] * 60)))['start_seconds'], 60)

    def test_long_steps_and_an_exact_length_recording_still_match(self):
        long = [step('work', 1200, type='power_watts', low=145, high=155), step('work', 1200, type='power_watts', low=295, high=305),
                step('work', 1200, type='power_watts', low=145, high=155)]
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': long})
        self.workout.refresh_from_db()
        body = [150.0] * 1200 + [300.0] * 1200 + [150.0] * 1200
        for lead_in in (60, 61):
            self.assertEqual(self.find(list(enumerate([100.0] * lead_in + body + [100.0] * 60)))['start_seconds'], lead_in)
        self.assertEqual(self.find(list(enumerate(body)))['start_seconds'], 0)   # seconds 0 to 3599, nothing either side

    def test_a_flat_run_of_equal_matches_is_unclear(self):
        two = [step('work', 600, type='power_watts', low=95, high=105), step('work', 600, type='power_watts', low=295, high=305)]
        Workout.objects.filter(pk=self.workout.pk).update(structure={'version': 1, 'steps': two})
        self.workout.refresh_from_db()
        # Five minutes without power between the two levels: every start in those five minutes fits perfectly.
        samples = list(enumerate([100.0] * 600 + [None] * 300 + [300.0] * 600))
        self.assertIsNone(self.find(samples))

    def test_sparse_power_cant_win_over_a_well_recorded_match(self):
        samples = ridden(1200, INTERVALS, seed=3)
        # One reading per 10 seconds early in the ride: buckets look full, real coverage is a tenth.
        sparse = [(second, watts if second >= 1100 or second % 10 == 0 else None) for second, watts in samples]
        found = self.find(sparse)
        self.assertLessEqual(abs(found['start_seconds'] - 1200), 5)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_the_strava_timeline_uses_the_found_start_unless_the_rider_gives_one(self, streams):
        samples = ridden(612, INTERVALS)
        streams.return_value = {'time': {'data': [s for s, _ in samples]}, 'watts': {'data': [round(w) for _, w in samples]}}
        url = f'/api/activities/{self.ride.pk}/timeline/'
        found = self.client.post(url, {'source': 'strava'}).json()
        self.assertEqual(found['workout_start_source'], 'found')
        self.assertLessEqual(abs(found['workout_start_seconds'] - 612), 5)
        self.assertEqual(found['intervals'][0]['start_seconds'], found['workout_start_seconds'])
        self.assertGreater(found['workout_start_found']['confidence'], 0.9)
        manual = self.client.post(url, {'source': 'strava', 'workout_start_seconds': 0}).json()
        self.assertEqual((manual['workout_start_source'], manual['workout_start_seconds'], manual['workout_start_found']),
                         ('manual', 0, None))
        streams.return_value = {'time': {'data': list(range(3000))}, 'watts': {'data': [150 + s % 7 for s in range(3000)]}}
        self.assertEqual(self.client.post(url, {'source': 'strava'}).json()['workout_start_source'], 'not_found')
        self.workout.delete()
        self.assertEqual(self.client.post(url, {'source': 'strava'}).json()['workout_start_source'], 'ride_start')
