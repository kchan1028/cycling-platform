"""Hard efforts per ride, their fade, and time to exhaustion at threshold: worked out when a ride is analysed, filled in
for older rides by the backfill's refresh, and shown to the rider and an active coach with consent."""
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete
from training.services import analysis_rules as rules
from training.services.best_efforts import calculate_efforts, merge_efforts
from training.services.effort_backfill import (
    REPEATABILITY_UNAVAILABLE, refresh_zone_records, rides_lacking_repeatability,
)
from training.services.repeatability import hard_efforts, longest_stretch, repeatability_record, repeatability_season

NOW = timezone.now()
CP, W_PRIME = 250, 20000
MODEL = {'status': 'tested', 'cp_watts': CP, 'w_prime_joules': W_PRIME}


def spans(*blocks):
    """(start, end, watts) one-second spans from (seconds, watts) blocks ridden back to back."""
    result, second = [], 0
    for seconds, watts in blocks:
        for _ in range(seconds):
            result.append((second, second + 1, watts))
            second += 1
    return result


def surges(count, watts=450, seconds=30, rest=120, fade=0):
    """`count` surges above CP, each `fade` watts weaker than the last, with easy riding between them."""
    blocks = [(300, 150)]
    for index in range(count):
        blocks += [(seconds, watts - index * fade), (rest, 150)]
    return spans(*blocks)


class HardEffortTests(TestCase):
    def test_each_surge_that_drains_w_prime_is_a_hard_effort_and_the_fifth_is_compared_with_the_first(self):
        # 30 s at 450 W drains 6 kJ of a 20 kJ W′: 30%, above the 20% rule.
        efforts = hard_efforts(surges(6, fade=10), CP, W_PRIME)
        self.assertEqual([round(watts) for watts in efforts], [450, 440, 430, 420, 410, 400])
        record = repeatability_record(surges(6, fade=10), ftp=None, model=MODEL)
        self.assertEqual(record['hard_efforts'], 6)
        self.assertEqual(record['effort_watts'], [450, 440, 430, 420, 410])
        self.assertEqual(record['fade_pct'], round(100 * 40 / 450, 1))

    def test_a_small_surge_is_not_a_hard_effort_unless_its_power_is_well_above_cp(self):
        # 20 s at 300 W drains 1 kJ (5%): not hard. 10 s at 400 W (1.6 × CP) drains 1.5 kJ but counts by power.
        self.assertEqual(hard_efforts(spans((60, 150), (20, 300), (60, 150)), CP, W_PRIME), [])
        self.assertEqual(len(hard_efforts(spans((60, 150), (10, 400), (60, 150)), CP, W_PRIME)), 1)
        # A spike shorter than MATCH_MIN_SECONDS isn't one.
        self.assertEqual(hard_efforts(spans((60, 150), (9, 600), (60, 150)), CP, W_PRIME), [])

    def test_easing_off_briefly_keeps_one_effort_and_a_recording_gap_counts_toward_the_rest(self):
        brief = spans((60, 150), (20, 450), (10, 200), (20, 450), (60, 150))
        self.assertEqual(len(hard_efforts(brief, CP, W_PRIME)), 1)
        # The same two surges split by a 40-second gap in the recording are two efforts.
        first = spans((60, 150), (20, 450))
        second = [(start + 120, end + 120, watts) for start, end, watts in spans((20, 450), (60, 150))]
        self.assertEqual(len(hard_efforts(first + second, CP, W_PRIME)), 2)

    def test_fewer_than_five_efforts_have_no_fade(self):
        record = repeatability_record(surges(3), ftp=None, model=MODEL)
        self.assertEqual(record['hard_efforts'], 3)
        self.assertIsNone(record['fade_pct'])


class TimeToExhaustionTests(TestCase):
    def test_short_dips_stay_in_the_stretch_and_longer_dips_or_gaps_end_it(self):
        threshold = 285
        ride = spans((60, 150), (600, 290), (8, 200), (300, 290), (60, 150))
        self.assertEqual(longest_stretch(ride, threshold), 908)
        ride = spans((60, 150), (600, 290), (20, 200), (300, 290))
        self.assertEqual(longest_stretch(ride, threshold), 600)
        gap = spans((600, 290)) + [(start + 700, end + 700, watts) for start, end, watts in spans((300, 290))]
        self.assertEqual(longest_stretch(gap, threshold), 600)
        # A stretch ends at its last second at or above the threshold, not after the dip.
        self.assertEqual(longest_stretch(spans((100, 290), (8, 100)), threshold), 100)

    def test_the_cutoff_is_whole_watts_rounded_up(self):
        # 95% of 259 W is 246.05 W: the cutoff is 247 W, the same number the ride table shows.
        record = repeatability_record(spans((300, 247)), ftp=259)
        self.assertEqual((record['threshold_watts'], record['tte_seconds']), (247, 300))
        self.assertEqual(repeatability_record(spans((300, 246)), ftp=259)['tte_seconds'], 0)

    def test_uses_the_ftp_in_force_and_falls_back_to_cp(self):
        ride = spans((600, 290))
        record = repeatability_record(ride, ftp=300, model=MODEL)
        self.assertEqual((record['threshold_basis'], record['threshold_watts'], record['tte_seconds']), ('ftp', 285, 600))
        record = repeatability_record(ride, ftp=None, model=MODEL)
        self.assertEqual((record['threshold_basis'], record['threshold_watts']), ('cp', 238))
        record = repeatability_record(ride, ftp=None, model=None)
        self.assertEqual((record['hard_efforts'], record['tte_seconds'], record['threshold_basis']), (None, None, None))
        self.assertIsNone(repeatability_record([], ftp=300, model=MODEL))


class SavedWithEffortsTests(TestCase):
    def test_calculate_efforts_saves_it_and_a_merge_keeps_the_new_one(self):
        samples = [(second, 450 if 300 <= second < 330 else 150, 90, second * 8, None) for second in range(600)]
        efforts = calculate_efforts(samples, zone_ftp=300, power_model=MODEL)
        self.assertEqual(efforts['repeatability']['hard_efforts'], 1)
        self.assertEqual(efforts['repeatability']['cp_watts'], CP)
        merged = merge_efforts({'power': {}, 'repeatability': {'hard_efforts': 9}}, efforts)
        self.assertEqual(merged['repeatability']['hard_efforts'], 1)
        # No power: nothing to save.
        self.assertNotIn('repeatability', calculate_efforts([(0, None, 90, 0), (1, None, 90, 10)]))


STREAMS = {'time': {'data': list(range(0, 600))},
           'watts': {'data': [450 if 300 <= second < 330 else 150 for second in range(600)]}}


@override_settings(CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}})
class BackfillAndViewTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.rider = Athlete.objects.create(user=User.objects.create_user('rider'), name='Rider',
                                            health_data_consent_at=NOW, strava_refresh_token='token',
                                            tested_power_model={'cp_watts': CP, 'w_prime_joules': W_PRIME,
                                                                'tested_at': (NOW - timedelta(days=30)).isoformat(),
                                                                'tested_on': (NOW - timedelta(days=30)).date().isoformat()})
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Coach', role='coach')

    def ride(self, days_ago, strava_id, **efforts):
        return Activity.objects.create(athlete=self.rider, started_at=NOW - timedelta(days=days_ago), duration_seconds=3600,
                                       source='strava', strava_id=strava_id, name=f'Ride {strava_id}',
                                       best_efforts={'power': {'5': {'value': 400}}, **efforts})

    def test_lists_analysed_rides_from_the_last_year_without_a_result(self):
        lacking = self.ride(10, 1)
        self.ride(20, 2, repeatability={'hard_efforts': 1})
        self.ride(30, 3, **{REPEATABILITY_UNAVAILABLE: True})
        self.ride(40, 4, corrected_sensors=['power'])
        self.ride(400, 5)
        older = self.ride(50, 6)
        self.assertEqual(list(rides_lacking_repeatability(self.rider, NOW)), [lacking, older])
        self.assertEqual(list(rides_lacking_repeatability(self.rider, NOW, before=NOW - timedelta(days=20))), [older])

    def test_refresh_saves_it_once_and_marks_a_ride_without_a_recording(self):
        ride = self.ride(10, 1)
        with patch('training.services.effort_backfill.get_activity_streams', return_value=STREAMS):
            self.assertEqual(refresh_zone_records(ride), 'refreshed')
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['repeatability']['hard_efforts'], 1)
        self.assertEqual(ride.best_efforts['power'], {'5': {'value': 400}})   # saved efforts kept
        self.assertEqual(list(rides_lacking_repeatability(self.rider, NOW)), [])

        gone = self.ride(12, 2)
        from training.services.strava import StravaStreamError
        with patch('training.services.effort_backfill.get_activity_streams',
                   side_effect=StravaStreamError('gone', status_code=404, unavailable=True)):
            self.assertEqual(refresh_zone_records(gone), 'unavailable')
        gone.refresh_from_db()
        self.assertTrue(gone.best_efforts[REPEATABILITY_UNAVAILABLE])
        self.assertNotIn('repeatability', gone.best_efforts)

    def test_season_view_lists_each_ride_and_leaves_out_short_threshold_stretches(self):
        self.ride(5, 1, repeatability={'hard_efforts': 6, 'effort_watts': [450, 440, 430, 420, 410], 'fade_pct': 8.9,
                                       'cp_watts': CP, 'threshold_basis': 'ftp', 'threshold_watts': 285,
                                       'tte_seconds': 1500})
        self.ride(3, 2, repeatability={'hard_efforts': None, 'effort_watts': [], 'fade_pct': None, 'cp_watts': None,
                                       'threshold_basis': 'ftp', 'threshold_watts': 285, 'tte_seconds': 120})
        self.ride(2, 3)
        self.ride(1, 4, **{REPEATABILITY_UNAVAILABLE: True})
        data = repeatability_season(self.rider, NOW)
        self.assertEqual([ride['id'] for ride in data['rides']], list(
            Activity.objects.filter(strava_id__in=[1, 2]).order_by('started_at').values_list('pk', flat=True)))
        self.assertEqual(data['rides'][0]['tte_seconds'], 1500)
        self.assertIsNone(data['rides'][1]['tte_seconds'])   # under TTE_MIN_MINUTES
        self.assertEqual(data['left_out'], {'not_worked_out': 1, 'no_recording': 1, 'no_cp': 1, 'no_threshold': 0})
        self.assertEqual(data['rules']['tte_share_pct'], round(100 * rules.TTE_SHARE))
        self.assertFalse(data['rules']['confirmed'])

    def test_rider_sees_their_own_and_a_coach_needs_an_active_link_and_consent(self):
        self.ride(5, 1, repeatability={'hard_efforts': 2, 'tte_seconds': 900})
        self.client.force_login(self.rider.user)
        response = self.client.get('/api/performance/repeatability/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['rides']), 1)
        path = f'/api/coach/athletes/{self.rider.pk}/repeatability/'
        self.assertEqual(self.client.get(path).status_code, 403)   # a rider isn't a coach
        self.client.force_login(self.coach.user)
        link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='pending')
        self.assertEqual(self.client.get(path).status_code, 404)
        link.status = 'active'
        link.save(update_fields=['status'])
        self.assertEqual(self.client.get(path).json()['rides'][0]['hard_efforts'], 2)
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.client.get(path).status_code, 403)

    def test_a_fresh_result_without_critical_power_never_replaces_one_with_it(self):
        from training.views import timeline_response
        saved = {'cp_watts': CP, 'hard_efforts': 4, 'tte_seconds': 600}
        ride = self.ride(5, 1, repeatability=saved)
        with patch('training.views.build_timeline', return_value={
                'time_in_zones': {'power': {'record': None}}, 'w_prime_balance': None,
                '_repeatability': {'cp_watts': None, 'hard_efforts': None, 'tte_seconds': 650}}):
            timeline_response(ride)
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['repeatability'], saved)
        merged = merge_efforts({'power': {}, 'repeatability': saved}, {'repeatability': {'cp_watts': None, 'hard_efforts': None}})
        self.assertEqual(merged['repeatability'], saved)

    def test_opening_the_ride_page_saves_the_result_from_the_rides_own_recording(self):
        from training.views import timeline_response
        ride = self.ride(5, 1)
        record = {'hard_efforts': 3, 'effort_watts': [400, 390, 380], 'fade_pct': None, 'tte_seconds': 700}
        with patch('training.views.build_timeline', return_value={
                'time_in_zones': {'power': {'record': None}}, 'w_prime_balance': None, '_repeatability': dict(record)}):
            data = timeline_response(ride).data
        self.assertNotIn('_repeatability', data)
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['repeatability'], record)

    def test_a_result_worked_out_without_critical_power_is_redone_once_there_is_one(self):
        ride = self.ride(10, 1, repeatability={'cp_watts': None, 'hard_efforts': None, 'tte_seconds': None})
        self.assertEqual(rides_lacking_repeatability(self.rider, NOW), [ride])   # the CP test now covers its date
        with patch('training.services.effort_backfill.get_activity_streams', return_value=STREAMS):
            self.assertEqual(refresh_zone_records(ride), 'refreshed')
        ride.refresh_from_db()
        self.assertEqual(ride.best_efforts['repeatability']['hard_efforts'], 1)
        self.assertEqual(rides_lacking_repeatability(self.rider, NOW), [])

        # A ride whose recording is gone keeps its result and isn't fetched again.
        from training.services.strava import StravaStreamError
        gone = self.ride(11, 3, repeatability={'cp_watts': None, 'hard_efforts': None})
        with patch('training.services.effort_backfill.get_activity_streams',
                   side_effect=StravaStreamError('gone', status_code=404, unavailable=True)):
            refresh_zone_records(gone)
        gone.refresh_from_db()
        self.assertTrue(gone.best_efforts[REPEATABILITY_UNAVAILABLE])
        self.assertEqual(gone.best_efforts['repeatability'], {'cp_watts': None, 'hard_efforts': None})
        self.assertEqual(rides_lacking_repeatability(self.rider, NOW), [])

        # Without critical power for its date it isn't fetched again and again.
        self.rider.tested_power_model = None
        self.rider.save(update_fields=['tested_power_model'])
        other = self.ride(12, 2, repeatability={'cp_watts': None, 'hard_efforts': None})
        self.assertEqual(rides_lacking_repeatability(self.rider, NOW), [])
        # A zone refresh then keeps its result unmarked, so it is redone once critical power covers its date.
        with patch('training.services.effort_backfill.get_activity_streams', return_value=STREAMS):
            refresh_zone_records(other)
        other.refresh_from_db()
        self.assertNotIn(REPEATABILITY_UNAVAILABLE, other.best_efforts)
        self.assertEqual(other.best_efforts['repeatability'], {'cp_watts': None, 'hard_efforts': None})
