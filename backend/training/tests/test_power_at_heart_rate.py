"""Average watts at the same heart rate: which minutes of a ride count, and the monthly chart built from them."""
from datetime import datetime, timedelta, timezone as dt_timezone
from io import StringIO
from unittest.mock import patch
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase

from training.models import Activity, Athlete, CoachAthlete
from training.services.best_efforts import DENIED, UNAVAILABLE, calculate_efforts, merge_efforts, strava_efforts
from training.services.effort_backfill import (
    POWER_AT_HEART_RATE_UNAVAILABLE, refresh_zone_records, rides_lacking_power_at_heart_rate,
)
from training.services.power_at_heart_rate import band_of, first_day, power_at_heart_rate, power_at_heart_rate_months
from training.services.strava import StravaStreamError

UTC = ZoneInfo('UTC')
NOW = datetime(2026, 12, 25, 12, tzinfo=dt_timezone.utc)


def recording(minutes, watts=lambda second: 200, bpm=lambda second: 140, step=1):
    return [(second, watts(second), bpm(second)) for second in range(0, minutes * 60 + 1, step)]


class CountedMinutesTests(SimpleTestCase):
    def test_minutes_after_the_warm_up_count(self):
        self.assertEqual(power_at_heart_rate(recording(30)), {'140': [20, 200.0]})
        self.assertEqual(power_at_heart_rate(recording(30, step=4)), {'140': [20, 200.0]})   # sparse recordings too
        self.assertEqual(power_at_heart_rate(recording(9)), {})

    def test_heart_rate_is_paired_with_the_power_leading_up_to_it(self):
        # Power steps up at 20 minutes and heart rate follows a minute later.
        found = power_at_heart_rate(recording(21, watts=lambda s: 260 if s >= 1200 else 200))
        self.assertEqual(found['140'][0], 11)
        self.assertAlmostEqual(found['140'][1], (10 * 200 + 220) / 11)

    def test_minutes_after_much_coasting_do_not_count(self):
        def coasting(seconds):
            return power_at_heart_rate(recording(30, watts=lambda s: 0 if 1200 <= s < 1200 + seconds else 200))
        self.assertEqual(coasting(15)['140'][0], 20)
        self.assertEqual(coasting(16)['140'][0], 17)   # that minute and the two after it

    def test_minutes_after_a_short_surge_do_not_count_and_a_steady_climb_does(self):
        def with_power(watts, start, end, step=1):
            return power_at_heart_rate(recording(30, watts=lambda s: watts if start <= s < end else 200, step=step))
        self.assertEqual(with_power(1000, 1230, 1240), {'140': [17, 200.0]})             # that minute and the two after it
        self.assertEqual(with_power(1000, 1230, 1240, step=2), {'140': [17, 200.0]})
        self.assertEqual(with_power(1000, 1257, 1263)['140'], [16, 200.0])               # across two minutes: four windows
        self.assertEqual(with_power(420, 1230, 1235)['140'][0], 17)                      # 5 s just over twice the average (206 W with it)
        self.assertEqual(with_power(400, 1230, 1235)['140'][0], 20)                      # 5 s just under it
        self.assertEqual(with_power(1000, 1230, 1231)['140'][0], 20)                     # one second, 360 W over five
        self.assertEqual(with_power(300, 1200, 1800)['140'][0], 20)                      # a sustained effort, not a surge

    def test_a_heart_rate_dropout_does_not_hide_a_surge_or_coasting(self):
        def dropout(watts, seconds):
            during = range(1230, 1230 + seconds)
            return power_at_heart_rate(recording(30, watts=lambda s: watts if s in during else 200,
                                                 bpm=lambda s: None if s in during else 140))['140']
        self.assertEqual(dropout(1000, 5), [17, 200.0])
        self.assertEqual(dropout(0, 16)[0], 17)
        self.assertEqual(dropout(200, 5), [20, 200.0])

    def test_pauses_gaps_and_missing_or_impossible_readings_break_the_minutes(self):
        samples = recording(30)
        self.assertEqual(power_at_heart_rate(samples, [(1200, 1230)])['140'][0], 17)
        self.assertEqual(power_at_heart_rate([row for row in samples if not 1200 < row[0] < 1230])['140'][0], 17)
        self.assertEqual(power_at_heart_rate(recording(30, watts=lambda s: None if 1200 <= s < 1230 else 200))['140'][0], 17)
        # Heart rate is only needed in the minute itself, power in the ones before it too.
        self.assertEqual(power_at_heart_rate(recording(30, bpm=lambda s: None if 1200 <= s < 1230 else 140))['140'][0], 19)
        self.assertEqual(power_at_heart_rate(recording(30, bpm=lambda s: 250 if 1200 <= s < 1230 else 140))['140'][0], 19)
        self.assertIsNone(power_at_heart_rate(recording(30, bpm=lambda s: None)))
        self.assertIsNone(power_at_heart_rate(recording(30, watts=lambda s: None)))
        self.assertIsNone(power_at_heart_rate([]))

    def test_it_is_saved_with_a_rides_efforts(self):
        rows = [(second, watts, 90, None, bpm) for second, watts, bpm in recording(30)]
        self.assertEqual(calculate_efforts(rows)['power_at_heart_rate'], {'140': [20, 200.0]})
        self.assertNotIn('power_at_heart_rate', calculate_efforts([row[:4] for row in rows]))
        # Rows without the heart-rate column read as no heart rate, not as an error.
        mixed = [row[:4] if 1200 <= row[0] < 1230 else row for row in rows]
        self.assertEqual(calculate_efforts(mixed)['power_at_heart_rate'], {'140': [19, 200.0]})
        streams = {'time': {'data': [row[0] for row in rows]}, 'watts': {'data': [200] * len(rows)},
                   'heartrate': {'data': [140] * len(rows)}, 'moving': {'data': [not 1200 <= row[0] < 1230 for row in rows]}}
        self.assertEqual(strava_efforts(streams)['power_at_heart_rate'], {'140': [17, 200.0]})
        self.assertEqual(merge_efforts({'power': {}, 'power_at_heart_rate': {}}, {'power_at_heart_rate': {'140': [1, 2]}})
                         ['power_at_heart_rate'], {'140': [1, 2]})

    def test_bands_and_months(self):
        self.assertEqual([band_of(bpm) for bpm in (134, 135, 144, 145)], [130, 140, 140, 150])
        self.assertEqual([str(first_day(day)) for day in (NOW.date(), datetime(2027, 1, 1).date(), datetime(2027, 11, 30).date())],
                         ['2026-01-01', '2026-02-01', '2026-12-01'])


class MonthsTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('heart-rider', email='rider@example.com')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider', health_data_consent_at=NOW, timezone='UTC',
                                              ftp=250, performance_data_confirmed=True, strava_refresh_token='refresh')
        self.number = 0

    def ride(self, day, record=None, hour=12, efforts=None, **fields):
        self.number += 1
        fields = {'sport_type': 'Ride', 'avg_power': 180, 'avg_hr': 140, 'avg_power_source': 'measured', 'source': 'strava',
                  'strava_id': self.number, **fields}
        saved = {'power': {'5': {'value': 300, 'offset_seconds': 0}}, **(efforts or {})}
        if record is not None:
            saved['power_at_heart_rate'] = record
        return Activity.objects.create(athlete=self.athlete, started_at=datetime.fromisoformat(f'{day}T{hour:02d}:00:00+00:00'),
                                       duration_seconds=3600, best_efforts=saved, climbs_checked=True, **fields)

    def months(self, ride_type='all'):
        return power_at_heart_rate_months(self.athlete, NOW, UTC, ride_type)

    def one(self, data, setting='outdoor', bpm=140):
        return next(item for item in data['series'] if (item['setting'], item['bpm']) == (setting, bpm))

    def test_each_month_averages_its_minutes_and_the_first_and_latest_are_compared(self):
        self.ride('2026-01-05', {'135': [10, 190.0], '144': [10, 200.0]})
        self.ride('2026-01-20', {'140': [20, 195.0], '145': [40, 230.0]})
        self.ride('2026-12-01', {'140': [15, 210.0]})
        self.ride('2026-12-10', {'140': [30, 222.0]})
        data = self.months()
        self.assertEqual((data['months'][0], data['months'][-1], len(data['months'])), ('2026-01', '2026-12', 12))
        band = self.one(data)
        self.assertEqual((band['low'], band['high']), (135, 144))
        self.assertEqual(band['months'][0], {'month': '2026-01', 'watts': 195, 'minutes': 40, 'rides': 2})
        self.assertEqual(band['months'][-1]['watts'], 218)
        self.assertEqual(band['change'], {'status': 'up', 'first': '2026-01', 'latest': '2026-12', 'pct': 11.8})
        self.assertEqual(data['rides'], 4)
        self.assertEqual([item['bpm'] for item in data['series']], [140])   # one ride isn't enough for 150

    def test_a_month_with_too_few_minutes_or_rides_is_a_gap(self):
        self.ride('2026-01-05', {'140': [60, 195.0]})                       # one ride
        self.ride('2026-02-05', {'140': [9, 195.0]})
        self.ride('2026-02-06', {'140': [10, 195.0]})                       # 19 minutes
        self.ride('2026-03-05', {'140': [10, 195.0]})
        self.ride('2026-03-06', {'140': [10, 195.0]})
        band = self.one(self.months())
        self.assertEqual([month['watts'] for month in band['months'][:4]], [None, None, 195, None])
        self.assertEqual(band['months'][0]['minutes'], 60)
        self.assertEqual(band['change'], {'status': 'too_few', 'first': '2026-03', 'latest': None, 'pct': None})

    def test_a_small_change_is_flat_and_a_fall_is_down(self):
        for watts, status in ((209.0, 'flat'), (210.0, 'up'), (190.0, 'down')):
            Activity.objects.all().delete()
            for day, value in (('2026-03-01', 200.0), ('2026-03-02', 200.0), ('2026-04-01', watts), ('2026-04-02', watts)):
                self.ride(day, {'140': [10, value]})
            self.assertEqual(self.one(self.months())['change']['status'], status, watts)

    def test_a_change_just_under_the_threshold_is_not_rounded_up_to_it(self):
        for day, value in (('2026-03-01', 201.0), ('2026-03-02', 201.0), ('2026-04-01', 211.0), ('2026-04-02', 211.0)):
            self.ride(day, {'140': [10, value]})
        self.assertEqual(self.one(self.months())['change'], {'status': 'flat', 'first': '2026-03', 'latest': '2026-04', 'pct': 5.0})

    def test_the_change_is_worked_out_before_the_watts_are_rounded(self):
        for day, value in (('2026-03-01', 200.4), ('2026-03-02', 200.4), ('2026-04-01', 210.0), ('2026-04-02', 210.0)):
            self.ride(day, {'140': [10, value]})
        band = self.one(self.months())
        self.assertEqual([month['watts'] for month in band['months'][2:4]], [200, 210])
        self.assertEqual((band['change']['status'], band['change']['pct']), ('flat', 4.8))

    def test_no_rounding_from_the_recording_to_the_change_it_is_named_by(self):
        for day, watts in (('2026-03-01', 200), ('2026-03-02', 200), ('2026-04-01', 209.96), ('2026-04-02', 209.96)):
            self.ride(day, power_at_heart_rate(recording(30, watts=lambda second: watts)))
        band = self.one(self.months())
        self.assertEqual([month['watts'] for month in band['months'][2:4]], [200, 210])
        self.assertEqual(band['change']['status'], 'flat')                   # 4.98%

    def test_the_more_useful_copy_of_a_ride_imported_twice_counts(self):
        usable, empty, estimated = {'140': [30, 200.0]}, {}, {'140': [90, 150.0]}
        short = {'140': [1, 180.0]}   # a recording cut short
        for first, second in ((empty, usable), (usable, empty), (None, usable), (usable, None), (short, usable), (usable, short)):
            Activity.objects.all().delete()
            self.ride('2026-03-01', first)
            self.ride('2026-03-01', second, source='fit', strava_id=None)
            self.ride('2026-03-02', usable)
            data = self.months()
            self.assertEqual((data['rides'], self.one(data)['months'][2]['watts'], sum(data['left_out'].values())), (2, 200, 0))
        for sources in (('estimated', 'measured'), ('measured', 'estimated')):
            Activity.objects.all().delete()
            for source in sources:
                self.ride('2026-03-01', estimated if source == 'estimated' else usable, avg_power_source=source)
            self.ride('2026-03-02', usable)
            self.assertEqual(self.one(self.months())['months'][2]['watts'], 200)

    def test_indoor_and_outdoor_are_apart_and_the_ride_type_filters(self):
        for day in ('2026-03-01', '2026-03-02'):
            self.ride(day, {'140': [20, 200.0]})
            self.ride(day, {'140': [20, 180.0]}, hour=18, sport_type='VirtualRide')
        data = self.months()
        self.assertEqual([(item['setting'], item['months'][2]['watts']) for item in data['series']], [('outdoor', 200), ('indoor', 180)])
        self.assertEqual([item['setting'] for item in self.months('indoor')['series']], ['indoor'])

    def test_rides_left_out_are_counted_by_reason_and_duplicates_count_once(self):
        self.ride('2026-03-01', {'140': [30, 200.0]})
        self.ride('2026-03-01', source='fit', strava_id=None)                # the same ride, imported again
        self.ride('2026-03-02')                                             # not worked out yet
        self.ride('2026-03-03', {})
        self.ride('2026-03-04', avg_hr=None)
        self.ride('2026-03-05', {'140': [30, 200.0]}, avg_power_source='estimated')
        self.ride('2026-03-06', efforts={POWER_AT_HEART_RATE_UNAVAILABLE: True})
        self.ride('2026-03-07', efforts={'corrected_sensors': ['heart_rate']})
        self.ride('2025-12-31', {'140': [30, 200.0]})                       # before the first month
        self.ride('2026-03-08', efforts={'power_at_heart_rate': None}, avg_hr=None)   # opened: no heart rate recorded
        for hour, efforts in enumerate(({'zones_refresh_denied': True}, {'power_at_heart_rate_unavailable': True, 'zones_refresh_denied': True})):
            self.ride('2026-03-09', efforts=efforts, hour=hour)              # refused until Strava is reconnected
        self.ride('2026-03-10', source='fit', strava_id=None)               # its file wasn't kept, so opening it can't help
        refused, gone = self.ride('2026-03-11'), self.ride('2026-03-12')
        Activity.objects.filter(pk=refused.pk).update(best_efforts=DENIED)
        Activity.objects.filter(pk=gone.pk).update(best_efforts=UNAVAILABLE)
        fresh = self.ride('2026-03-13')
        Activity.objects.filter(pk=fresh.pk).update(best_efforts=None)      # never analysed: opening it adds it
        data = self.months()
        self.assertEqual(data['rides'], 1)
        self.assertEqual(data['left_out'], {'no_power_or_heart_rate': 3, 'waiting': 2, 'denied': 3, 'unavailable': 4, 'no_minutes': 1})

    def test_a_ride_analysed_without_a_power_recording_isnt_waiting(self):
        # The import gave it an average power, but its recording had none, so opening it again can't add it.
        for day, efforts in (('2026-03-01', {'distance': {}}), ('2026-03-02', {'zones_refreshed': True}),
                             ('2026-03-03', {'distance': {}, 'sensor_refresh_pending': True})):
            Activity.objects.filter(pk=self.ride(day).pk).update(best_efforts=efforts)
        left_out = self.months()['left_out']
        self.assertEqual((left_out['no_power_or_heart_rate'], left_out['waiting']), (2, 1))   # a pending refresh still can

    def test_copies_starting_a_little_apart_or_confirmed_by_the_rider_are_one_ride(self):
        def copy(seconds, record, **fields):
            ride = self.ride('2026-03-01', record, source='fit', strava_id=None, **fields)
            Activity.objects.filter(pk=ride.pk).update(started_at=ride.started_at + timedelta(seconds=seconds))
            return ride
        for seconds in (-120, -1, 1, 120):
            Activity.objects.all().delete()
            self.ride('2026-03-01', {'140': [30, 200.0]})
            copy(seconds, {'140': [25, 200.0]})
            data = self.months()
            self.assertEqual((data['rides'], data['series']), (1, []), seconds)      # one workout isn't two rides
        for seconds in (-600, 600):
            Activity.objects.all().delete()
            original = self.ride('2026-03-01', {'140': [30, 200.0]})
            other = copy(seconds, {'140': [25, 200.0]})
            self.assertEqual(self.months()['rides'], 2)                              # another ride, until the rider says so
            Activity.objects.filter(pk=other.pk).update(duplicate_of=original)
            self.assertEqual(self.months()['rides'], 1)

    def test_copies_linked_through_another_copy_are_one_ride(self):
        original = self.ride('2026-03-01', {'140': [30, 200.0]}, hour=10)
        def later(minutes, **fields):
            ride = self.ride('2026-03-01', {'140': [25, 200.0]}, hour=10, source='fit', strava_id=None, **fields)
            Activity.objects.filter(pk=ride.pk).update(started_at=ride.started_at + timedelta(minutes=minutes))
            return ride
        confirmed = later(10)
        later(10)                                                              # imported once more, matched to it by time
        Activity.objects.filter(pk=confirmed.pk).update(duplicate_of=original)
        self.assertEqual(self.months()['rides'], 1)
        # The same with the confirmed copy starting before its original.
        Activity.objects.filter(pk=confirmed.pk).update(duplicate_of=None)
        Activity.objects.filter(pk=original.pk).update(duplicate_of=confirmed)
        self.assertEqual(self.months()['rides'], 1)
        later(20)
        self.assertEqual(self.months()['rides'], 2)                            # a ride of its own

    def test_a_copy_that_can_still_be_worked_out_speaks_for_the_ride(self):
        fit = {'source': 'fit', 'strava_id': None}                             # its file was never kept
        for first, second in ((fit, {}), ({}, fit)):
            Activity.objects.all().delete()
            self.ride('2026-03-01', **first)
            self.ride('2026-03-01', **second)
            data = self.months()
            self.assertEqual((data['left_out']['waiting'], data['left_out']['unavailable']), (1, 0))

    def test_copies_that_disagree_on_indoor_count_under_one_setting(self):
        self.ride('2026-03-01', {'140': [30, 200.0]}, is_indoor=True)
        self.ride('2026-03-01', {'140': [25, 200.0]}, is_indoor=False, source='fit', strava_id=None)
        self.assertEqual([self.months(kind)['rides'] for kind in ('all', 'indoor', 'outdoor')], [1, 1, 0])

    def test_excluding_cadence_alone_leaves_a_ride_usable(self):
        done = {'aerobic_decoupling': None, 'repeatability': {}, 'ride_conditions': {}, 'zones_refreshed': True}
        cadence = self.ride('2026-03-01', efforts={**done, 'corrected_sensors': ['cadence']})
        self.ride('2026-03-02', efforts={**done, 'corrected_sensors': ['cadence', 'heart_rate']})
        self.ride('2026-03-03', efforts={**done, 'corrected_sensors': ['cadence'], 'sensor_refresh_pending': True})
        self.assertEqual([ride.pk for ride in rides_lacking_power_at_heart_rate(self.athlete, NOW)], [cadence.pk])
        self.assertEqual((self.months()['left_out']['waiting'], self.months()['left_out']['unavailable']), (2, 1))
        streams = {'time': {'data': list(range(1801))}, 'watts': {'data': [200] * 1801}, 'heartrate': {'data': [140] * 1801}}
        with patch('training.services.effort_backfill.get_activity_streams', return_value=streams):
            self.assertEqual(refresh_zone_records(cadence), 'refreshed')
        cadence.refresh_from_db()
        self.assertEqual(cadence.best_efforts['power_at_heart_rate'], {'140': [20, 200.0]})
        self.assertEqual(cadence.best_efforts['corrected_sensors'], ['cadence'])
        self.assertFalse(rides_lacking_power_at_heart_rate(self.athlete, NOW).exists())

    def test_months_follow_the_riders_time_zone(self):
        for hour in (2, 3):
            self.ride('2026-04-01', {'140': [20, 200.0]}, hour=hour)
        data = power_at_heart_rate_months(self.athlete, NOW, ZoneInfo('America/Los_Angeles'))
        self.assertEqual(self.one(data)['months'][2]['watts'], 200)          # still 31 March there

    def test_the_rider_and_their_consented_coach_see_it(self):
        coach_user = get_user_model().objects.create_user('heart-coach', email='coach@example.com')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        path = f'/api/coach/athletes/{self.athlete.pk}/power-at-heart-rate/'
        self.client.force_login(self.user)
        own = self.client.get('/api/performance/power-at-heart-rate/')
        self.assertEqual(own.status_code, 200)
        self.assertEqual(self.client.get('/api/performance/power-at-heart-rate/?ride_type=run').status_code, 400)
        self.assertEqual(self.client.get(path).status_code, 403)
        self.client.force_login(coach_user)
        self.assertEqual(self.client.get(path).status_code, 404)
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.assertEqual(self.client.get(path).json(), own.json())
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual(self.client.get(path).status_code, 403)

    def test_the_backfill_works_it_out_once_for_older_rides(self):
        # Everything else is already saved, so only the watts at each heart rate can be missing.
        done = {'aerobic_decoupling': None, 'repeatability': {}, 'ride_conditions': {}, 'zones_refreshed': True}
        ride = self.ride('2026-03-01', efforts=done)
        gone = self.ride('2026-02-01', efforts=done)
        self.ride('2025-12-31', efforts=done)
        self.ride('2026-03-02', {}, efforts=done)
        self.ride('2026-03-03', efforts=done, avg_hr=None)
        self.ride('2026-03-04', efforts=done, avg_power_source='estimated')
        self.ride('2026-03-05', efforts={**done, 'corrected_sensors': ['power']})
        self.ride('2026-03-06', efforts={**done, 'zones_refresh_denied': True})
        self.assertEqual([item.pk for item in rides_lacking_power_at_heart_rate(self.athlete, NOW)], [ride.pk, gone.pk])
        self.assertEqual([item.pk for item in rides_lacking_power_at_heart_rate(
            self.athlete, NOW, datetime(2026, 2, 15, tzinfo=dt_timezone.utc))], [gone.pk])
        seconds = list(range(1801))
        streams = {'time': {'data': seconds}, 'watts': {'data': [200] * 1801}, 'heartrate': {'data': [140] * 1801}}
        with patch('training.services.effort_backfill.get_activity_streams',
                   side_effect=[streams, StravaStreamError('gone', 422, unavailable=True)]) as fetch, \
                patch('training.management.commands.backfill_best_efforts.time.sleep'), \
                patch('django.utils.timezone.now', return_value=NOW):
            out = StringIO()
            call_command('backfill_best_efforts', email='rider@example.com', stdout=out)
            self.assertIn('1 refreshed, 1 unavailable', out.getvalue())
            self.assertIn('0 rides left to refresh', out.getvalue())
            call_command('backfill_best_efforts', email='rider@example.com', stdout=out)
        self.assertEqual(fetch.call_count, 2)
        ride.refresh_from_db()
        gone.refresh_from_db()
        self.assertEqual(ride.best_efforts['power_at_heart_rate'], {'140': [20, 200.0]})
        self.assertEqual(ride.best_efforts['power']['5']['value'], 300)      # saved efforts untouched
        self.assertNotIn('power_at_heart_rate', gone.best_efforts)
        self.assertTrue(gone.best_efforts[POWER_AT_HEART_RATE_UNAVAILABLE])
