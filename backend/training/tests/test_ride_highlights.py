from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete
from training.services.best_efforts import DENIED, UNAVAILABLE
from training.services.ride_highlights import ride_highlights
from training.services.ride_zones import time_in_zones
from training.tests.test_interval_analysis import START


def effort(value):
    return {'value': value, 'offset_seconds': 12}


class RideHighlightTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user('highlights-rider')
        self.client.force_login(user)
        self.athlete = Athlete.objects.create(user=user, name='Rider', performance_data_confirmed=True,
                                              ftp=200, health_data_consent_at=timezone.now())
        self.ride = self.activity(0, {
            'power': {'5': effort(500), '300': effort(320), '600': effort(285), '1200': effort(230), '3600': effort(200)},
            'cadence': {'5': effort(120)},
        })

    def activity(self, days_ago, efforts=None, athlete=None, **fields):
        return Activity.objects.create(athlete=athlete or self.athlete, started_at=START - timedelta(days=days_ago),
                                       duration_seconds=3600, best_efforts=efforts, **fields)

    def test_detail_ranks_against_prior_records_without_claiming_first_efforts(self):
        self.activity(100, {'power': {'5': effort(495), '300': effort(340), '600': effort(290)}})
        self.activity(5, {
            'power': {'300': effort(315), '600': effort(290), '1200': effort(230)},
            'cadence': {'5': effort(115)},
        })
        self.activity(2, {'power': {'5': effort(999)}}, sport_type='Run')
        self.activity(1, {'power': {'5': effort(999)}}, athlete=Athlete.objects.create(name='Other'))
        self.activity(-1, {'power': {'5': effort(999), '300': effort(999)}})
        self.activity(3, power_bests={'5s': 498})
        response = self.client.get(f'/api/activities/{self.ride.pk}/')
        self.assertEqual(response.status_code, 200)
        results = {(entry['metric'], entry['seconds']): (entry['kind'], entry['scope'], entry['previous_value'])
                   for entry in response.json()['highlights']}
        self.assertEqual(results, {
            ('power', 5): ('best', 'all_time', 498),
            ('power', 300): ('best', 'recent', 315),
            ('power', 600): ('near', 'all_time', 290),
            ('power', 1200): ('tied', 'all_time', 230),
            ('cadence', 5): ('best', 'all_time', 115),
        })
        self.assertNotIn('highlights', self.client.get('/api/activities/').json()[0])
        self.athlete.health_data_consent_at = None
        self.athlete.save(update_fields=['health_data_consent_at'])
        self.assertNotIn('highlights', self.client.get(f'/api/activities/{self.ride.pk}/').json())

    def test_unanalysed_rides_limit_a_best_to_the_unbroken_analysed_run_after_them(self):
        self.activity(600, avg_power=230, power_bests={'5s': 520})                    # before the gap: not compared
        gap = self.activity(400, avg_power=210, source='strava', strava_id=4001)       # never analysed
        self.activity(300, {'cadence': {'5': effort(100)}}, source='strava', strava_id=4002)  # first ride after it
        self.activity(30, {'power': {'5': effort(450)}})
        self.activity(2, source='strava', strava_id=4003, sport_type='Run')            # not a ride

        def highlights():
            return {(h['metric'], h['seconds']): h for h in self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights']}

        power = highlights()[('power', 5)]
        # 500 W beats the 450 W since the gap, though not the 520 W before it, so it is a best since the gap.
        self.assertEqual((power['kind'], power['scope'], power['previous_value']), ('best', 'all_time', 450))
        self.assertEqual((power['unanalysed_rides'], power['partial']), (1, True))
        # Every metric is proven from the rider's day after the gap: all rides from it on were analysed.
        self.assertEqual(power['since'], ((START - timedelta(days=400)).date() + timedelta(days=1)).isoformat())
        self.assertEqual(highlights()[('cadence', 5)]['since'], power['since'])

        # An unanalysed ride inside the last 90 days: the 90-day window isn't whole, and only rides
        # after it count, so with none after it nothing is proven.
        later_gap = self.activity(10, source='strava', strava_id=4004)
        self.assertEqual(self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights'], [])
        self.activity(5, {'power': {'5': effort(490)}}, source='strava', strava_id=4005)
        power = highlights()[('power', 5)]
        self.assertEqual((power['previous_value'], power['unanalysed_rides']), (490, 2))
        self.assertEqual(power['since'], ((START - timedelta(days=10)).date() + timedelta(days=1)).isoformat())

        # Once every earlier ride is analysed, the whole history counts and labels are whole again.
        later_gap.best_efforts = {}
        later_gap.save(update_fields=['best_efforts'])
        gap.best_efforts = {'power': {'5': effort(300)}}
        gap.save(update_fields=['best_efforts'])
        power = highlights()[('power', 5)]
        # 500 W is short of 520 W by more than 3%, so it is a 90-day best over the whole history.
        self.assertEqual((power['kind'], power['scope'], power['previous_value']), ('best', 'recent', 490))
        self.assertEqual(power['unanalysed_rides'], 0)
        self.assertNotIn('partial', power)
        self.assertNotIn('since', power)

    def test_a_ride_strava_refused_is_a_gap_and_the_day_follows_the_riders_time_zone(self):
        self.activity(20, {'power': {'5': effort(480)}})
        refused = self.activity(30, DENIED, source='strava', strava_id=4201)
        self.activity(40, UNAVAILABLE, source='strava', strava_id=4202)  # deleted on Strava: gone for good
        power = {(h['metric'], h['seconds']): h for h in
                 self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights']}[('power', 5)]
        self.assertEqual(power['unanalysed_rides'], 1)
        self.assertEqual(power['since'], ((START - timedelta(days=30)).date() + timedelta(days=1)).isoformat())

        # At 03:00 UTC it is still the previous evening in California, so the label starts a day earlier.
        refused.started_at = (START - timedelta(days=30)).replace(hour=3)
        refused.save(update_fields=['started_at'])
        self.athlete.timezone = 'America/Los_Angeles'
        self.athlete.save(update_fields=['timezone'])
        power = {(h['metric'], h['seconds']): h for h in
                 self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights']}[('power', 5)]
        self.assertEqual(power['since'], (START - timedelta(days=30)).date().isoformat())

    def test_a_strava_ride_with_only_legacy_power_bests_is_a_gap(self):
        # Its cadence was never measured, so it could hold a better cadence effort.
        self.activity(20, {'power': {'5': effort(480)}, 'cadence': {'5': effort(110)}})
        self.activity(30, source='strava', strava_id=4401, power_bests={'5s': 600})
        found = {(h['metric'], h['seconds']): h for h in self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights']}
        self.assertEqual((found[('cadence', 5)]['previous_value'], found[('cadence', 5)]['unanalysed_rides']), (110, 1))
        self.assertEqual(found[('power', 5)]['previous_value'], 480)
        self.assertTrue(found[('power', 5)]['partial'])

    def test_a_gap_on_the_rides_own_day_leaves_no_whole_day_to_claim(self):
        self.activity(20, {'power': {'5': effort(480)}})
        Activity.objects.create(athlete=self.athlete, started_at=self.ride.started_at - timedelta(minutes=1),
                                duration_seconds=60, source='strava', strava_id=4301)
        self.assertEqual(self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights'], [])

    def test_a_gap_older_than_90_days_leaves_a_90_day_best_whole(self):
        self.activity(400, {'power': {'5': effort(600)}})
        self.activity(200, source='strava', strava_id=4101)
        self.activity(20, {'power': {'5': effort(480)}})
        power = {(h['metric'], h['seconds']): h for h in
                 self.client.get(f'/api/activities/{self.ride.pk}/').json()['highlights']}[('power', 5)]
        # 500 W beats everything since the gap, which also covers the last 90 days.
        self.assertEqual((power['scope'], power['previous_value'], power['partial']), ('all_time', 480, True))

    def test_missing_timeline_offset_does_not_point_at_a_different_effort(self):
        self.activity(2, {'power': {'5': effort(450)}})
        self.ride.power_bests = {'5s': 520}
        slower = {'power': {'5': {'value': 510, 'start_seconds': 12}}}
        faster = {'power': {'5': {'value': 530, 'start_seconds': 13}}}
        self.assertEqual(ride_highlights(self.ride, slower)[0]['value'], 520)
        self.assertIsNone(ride_highlights(self.ride, slower)[0]['start_seconds'])
        self.assertEqual(ride_highlights(self.ride, faster)[0]['start_seconds'], 13)

    @patch('training.services.interval_analysis.get_activity_streams')
    def test_timeline_integrates_usable_power_and_heart_rate_by_elapsed_seconds(self, streams):
        self.athlete.training_zones = {'hr_zones': [[100, 119], [120, 139], [140, -1]]}
        self.athlete.save(update_fields=['training_zones'])
        self.ride.strava_id = 42
        self.ride.save(update_fields=['strava_id'])
        self.activity(1, {'power': {'1': effort(240)}})
        streams.return_value = {
            'time': {'data': [0, 2, 3, 5, 12, 13, 15, 16]},
            'watts': {'data': [0, 110, 340, 230, 110, 260, None, 250]},
            'heartrate': {'data': [90, 120, 140, 150, 0, 145, 130, 125]},
            'moving': {'data': [True, True, False, True, True, True, True, True]},
        }
        response = self.client.post(f'/api/activities/{self.ride.pk}/timeline/', {'source': 'strava'})
        self.assertEqual(response.status_code, 200, response.content)
        data = response.json()
        power, hr = [data['time_in_zones'][metric] for metric in ('power', 'heart_rate')]
        self.assertEqual(power['recorded_seconds'], 6)
        self.assertEqual([zone['seconds'] for zone in power['zones']], [2, 2, 0, 0, 0, 2])
        self.assertIsNone(power['zones'][-1]['max'])
        self.assertEqual(hr['recorded_seconds'], 6)
        self.assertEqual([zone['seconds'] for zone in hr['zones']], [0, 2, 2])
        self.assertEqual(hr['outside_seconds'], 2)
        self.assertTrue(any(entry['metric'] == 'power' and entry['kind'] == 'best' for entry in data['highlights']))

    def test_no_default_ftp_and_no_heart_rate_zones_return_coverage_for_fallback(self):
        self.athlete.performance_data_confirmed = False
        summaries = time_in_zones(self.athlete, [(0, (200, 126)), (2, (200, 130)),
                                              (4, (200, None))], [], power_index=0, heart_rate_index=1)
        self.assertEqual(summaries['power']['zones'], [])
        self.assertEqual(summaries['power']['recorded_seconds'], 4)
        self.assertEqual(summaries['heart_rate']['zones'], [])
        self.assertEqual(summaries['heart_rate']['bpm_seconds'], {126: 2, 130: 2})
