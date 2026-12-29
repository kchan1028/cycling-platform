"""A ride's drag test as the rider sees it: naming the position on each pair, the averages, and whether they differ."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from training.models import Activity, Athlete, CoachAthlete, DragTest
from training.services import analysis_rules as rules
from training.services.drag_results import _compare, _positions
from training.services.drag_test import drag_runs
from training.tests import test_drag_test as simulated
from training.tests.consent import withdrawal

NOW = timezone.now()


def compared(**positions):
    """The comparisons of named positions from their pairs' drag areas."""
    return _compare(_positions([{'setup': name, 'cda': value} for name, values in positions.items() for value in values]))


class CompareTests(TestCase):
    def test_a_difference_is_named_only_when_the_pairs_agree_well_enough(self):
        clear, = compared(hoods=[0.330, 0.334, 0.332], aero=[0.300, 0.303, 0.298])
        self.assertEqual((clear['lower'], clear['higher'], clear['status']), ('aero', 'hoods', 'lower'))
        self.assertEqual((clear['cda'], clear['pct']), (0.032, 9.5))
        uneven, = compared(hoods=[0.300, 0.360, 0.332], aero=[0.270, 0.330, 0.301])
        self.assertEqual(uneven['status'], 'unclear')

    def test_separate_ranges_from_two_pairs_each_can_still_be_chance(self):
        result, = compared(hoods=[0.320, 0.330], aero=[0.300, 0.310])
        self.assertEqual(result['status'], 'unclear')

    def test_a_tiny_difference_is_never_named_however_even_the_pairs(self):
        result, = compared(hoods=[0.3030, 0.3031, 0.3030], aero=[0.3000, 0.3001, 0.3000])
        self.assertLess(result['pct'], rules.DRAG_CHANGE_PCT)
        self.assertEqual(result['status'], 'unclear')

    def test_one_pair_is_too_few_and_one_position_has_nothing_to_compare(self):
        self.assertEqual([item['status'] for item in compared(hoods=[0.33, 0.33], aero=[0.30])], ['too_few'])
        self.assertEqual(compared(hoods=[0.33, 0.33]), [])

    def test_one_low_pair_does_not_hide_a_difference_between_the_others(self):
        found = compared(tuck=[0.28], aero=[0.30, 0.301], hoods=[0.33, 0.331])
        self.assertEqual([(item['lower'], item['higher'], item['status']) for item in found],
                         [('tuck', 'aero', 'too_few'), ('aero', 'hoods', 'lower')])

    def test_every_position_is_compared_with_the_lowest(self):
        found = compared(tops=[0.36, 0.361], drops=[0.33, 0.331], aero=[0.30, 0.301])
        self.assertEqual([(item['lower'], item['higher'], item['status']) for item in found],
                         [('aero', 'drops', 'lower'), ('aero', 'tops', 'lower')])


class DragTestApiTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user('tester')
        self.client.force_login(self.user)
        self.athlete = Athlete.objects.create(user=self.user, name='Tester', health_data_consent_at=NOW, weight_kg=71,
                                              performance_data_confirmed=True)
        self.runs = drag_runs(simulated.ride(cda=0.30, passes=8))
        self.activity = self.ride()

    def ride(self, runs=None, athlete=None, days=0):
        number = Activity.objects.count() + 1
        return Activity.objects.create(
            athlete=athlete or self.athlete, source='strava', strava_id=number, sport_type='Ride', name=f'Test {number}',
            started_at=NOW - timedelta(days=days), duration_seconds=2400,
            best_efforts={'power': {}, 'drag_runs': self.runs if runs is None else runs})

    def url(self, activity=None):
        return f'/api/activities/{(activity or self.activity).pk}/drag-test/'

    def put(self, names=('Hoods', 'Aero', 'hoods', 'Aero'), activity=None, **fields):
        body = {'bike_kg': 9, 'crr': 0.005, 'setups': [
            {'start_seconds': run['start_seconds'], 'end_seconds': run['end_seconds'], 'name': name}
            for run, name in zip(self.runs, names)], **fields}
        return self.client.put(self.url(activity), body, content_type='application/json')

    def test_a_ride_shows_its_pairs_before_anything_is_named(self):
        result = self.client.get(self.url()).json()
        self.assertFalse(result['saved'])
        self.assertEqual(result['inputs'], {'rider_kg': 71, 'bike_kg': 9.0, 'crr': 0.005})
        self.assertEqual(len(result['pairs']), 4)
        for pair in result['pairs']:
            self.assertAlmostEqual(pair['cda'], 0.30, delta=0.005)
            self.assertIsNone(pair['setup'])
        self.assertEqual((result['positions'], result['comparisons']), ([], []))

    def test_naming_pairs_groups_them_without_regard_to_capitals(self):
        reply = self.put()
        self.assertEqual(reply.status_code, 200, reply.content)
        result = self.client.get(self.url()).json()
        self.assertEqual(result, reply.json())
        self.assertEqual({position['name']: position['pairs'] for position in result['positions']}, {'Hoods': 2, 'Aero': 2})
        self.assertEqual(result['comparisons'][0]['status'], 'unclear')   # the same rider in the same position

    def test_blank_names_are_left_out_and_a_name_survives_a_new_analysis(self):
        self.put(names=('Hoods', '', ' ', 'Aero'))
        self.assertEqual([setup['name'] for setup in DragTest.objects.get().setups], ['Hoods', 'Aero'])
        shifted = [{**run, 'start_seconds': run['start_seconds'] + 2, 'end_seconds': run['end_seconds'] + 2} for run in self.runs]
        self.activity.best_efforts['drag_runs'] = shifted
        self.activity.save()
        self.assertEqual([pair['setup'] for pair in self.client.get(self.url()).json()['pairs']], ['Hoods', None, None, 'Aero'])
        # Names can't be sent for passes the ride no longer has.
        self.assertEqual(self.put().status_code, 400)

    def test_a_name_never_goes_to_two_pairs(self):
        self.put(names=('Hoods', 'Aero', 'Hoods', 'Aero'))
        first = self.runs[0]
        joined = [{**self.runs[1], 'end_seconds': self.runs[2]['end_seconds']}]
        for share in (0.1, 0.5, 0.9):   # where the first pair is split
            cut = round(first['start_seconds'] + share * (first['end_seconds'] - first['start_seconds']))
            split = [{**first, 'end_seconds': cut}, {**first, 'start_seconds': cut}]
            Activity.objects.filter(pk=self.activity.pk).update(best_efforts={'drag_runs': [*split, *joined, self.runs[3]]})
            with self.subTest(share=share):
                self.assertEqual([pair['setup'] for pair in self.client.get(self.url()).json()['pairs']], [None, None, None, 'Aero'])

    def test_saving_keeps_the_names_of_pairs_missing_for_now(self):
        self.put()
        Activity.objects.filter(pk=self.activity.pk).update(best_efforts={'drag_runs': self.runs[:2]})   # a sensor correction
        self.assertEqual(self.put(names=('Drops', '')).status_code, 200)
        Activity.objects.filter(pk=self.activity.pk).update(best_efforts={'drag_runs': self.runs})
        names = [pair['setup'] for pair in self.client.get(self.url()).json()['pairs']]
        self.assertEqual(names, ['Drops', None, 'hoods', 'Aero'])
        # Saved from a page opened while they were missing, after they were found again.
        self.assertEqual(self.put(names=('', 'Tops')).status_code, 200)
        names = [pair['setup'] for pair in self.client.get(self.url()).json()['pairs']]
        self.assertEqual(names, [None, 'Tops', 'hoods', 'Aero'])

    def test_a_pair_that_matches_two_saved_names_takes_the_one_entered_last(self):
        def analysed_again(seconds):
            moved = {key: self.runs[0][key] + seconds for key in ('start_seconds', 'end_seconds')}
            Activity.objects.filter(pk=self.activity.pk).update(best_efforts={'drag_runs': [{**self.runs[0], **moved}, *self.runs[1:]]})
            return moved

        def name():
            return self.client.get(self.url()).json()['pairs'][0]['setup']

        def save(pair, position):
            response = self.client.put(self.url(), {'setups': [{**pair, 'name': position}]}, content_type='application/json')
            self.assertEqual(response.status_code, 200)

        save(analysed_again(0), 'Hoods')
        moved = analysed_again(20)
        self.assertIsNone(name())
        save(moved, 'Aero')
        between = analysed_again(10)   # near enough to both
        self.assertEqual(name(), 'Aero')
        save(between, '')              # clears both, so the older name can't come back
        for seconds in (10, 0, 20):
            analysed_again(seconds)
            self.assertIsNone(name())

    def test_whatever_is_left_out_keeps_its_saved_value(self):
        self.put(bike_kg=8.2, crr=0.004)
        first = {key: self.runs[0][key] for key in ('start_seconds', 'end_seconds')}
        for body, inputs, name in (({'setups': [{**first, 'name': 'Tops'}]}, (8.2, 0.004), 'Tops'),
                                   ({'bike_kg': 9.5, 'setups': []}, (9.5, 0.004), 'Tops')):
            result = self.client.put(self.url(), body, content_type='application/json').json()
            self.assertEqual((result['inputs']['bike_kg'], result['inputs']['crr']), inputs)
            self.assertEqual([pair['setup'] for pair in result['pairs']], [name, 'Aero', 'hoods', 'Aero'])
        self.put(shown={'bike_kg': 12, 'crr': 0.01}, bike_kg=9.5, crr=0.004)   # a saved ride ignores what the page showed
        self.assertEqual(self.client.get(self.url()).json()['inputs'], {'rider_kg': 71, 'bike_kg': 9.5, 'crr': 0.004})
        body = {'shown': {'bike_kg': 12, 'crr': 0.01}, 'setups': []}
        self.client.put(self.url(), body, content_type='application/json')
        self.assertEqual(self.client.get(self.url()).json()['inputs'], {'rider_kg': 71, 'bike_kg': 9.5, 'crr': 0.004})
        # A first save uses what the page showed, even if another ride has been saved since.
        fresh = self.ride(days=-2)
        body = {'crr': 0.006, 'shown': {'bike_kg': 7.7, 'crr': 0.005}, 'setups': []}
        result = self.client.put(self.url(fresh), body, content_type='application/json').json()
        self.assertEqual((result['inputs']['bike_kg'], result['inputs']['crr']), (7.7, 0.006))
        self.assertEqual(self.put(shown={'bike_kg': 'NaN', 'crr': 0.005}).status_code, 400)
        fresh.delete()
        # A first save without them starts from the last bike, as the page shows.
        DragTest.objects.update(crr=0.0045)
        other = self.ride(days=-1)
        result = self.client.put(self.url(other), {'setups': [{**first, 'name': 'Tops'}]}, content_type='application/json').json()
        self.assertEqual((result['inputs']['bike_kg'], result['inputs']['crr']), (9.5, 0.0045))

    def test_an_old_page_cannot_name_a_pair_that_now_ends_elsewhere(self):
        first = self.runs[0]
        shorter = {**first, 'end_seconds': (first['start_seconds'] + first['end_seconds']) // 2}
        Activity.objects.filter(pk=self.activity.pk).update(best_efforts={'drag_runs': [shorter, *self.runs[1:]]})
        self.assertEqual(self.put().status_code, 400)
        self.assertFalse(DragTest.objects.exists())

    def test_heavier_tyres_drag_leaves_less_for_the_air(self):
        light, heavy = self.put(crr=0.004).json(), self.put(crr=0.006).json()
        self.assertGreater(light['pairs'][0]['cda'], heavy['pairs'][0]['cda'])

    def test_the_next_test_starts_from_the_last_bike(self):
        self.put(bike_kg=8.2, crr=0.004)
        self.assertEqual(self.client.get(self.url(self.ride(days=-1))).json()['inputs'], {'rider_kg': 71, 'bike_kg': 8.2, 'crr': 0.004})

    def test_without_a_confirmed_weight_no_drag_area_is_given(self):
        Athlete.objects.update(performance_data_confirmed=False)
        result = self.client.get(self.url()).json()
        self.assertIsNone(result['inputs']['rider_kg'])
        self.assertTrue(all(pair['cda'] is None for pair in result['pairs']))

    def test_refuses_what_makes_no_sense(self):
        first = {key: self.runs[0][key] for key in ('start_seconds', 'end_seconds')}
        for fields in ({'bike_kg': 3}, {'bike_kg': 'NaN'}, {'crr': 0.05}, {'setups': [{**first, 'start_seconds': 1, 'name': 'Aero'}]},
                       {'setups': [{'start_seconds': first['start_seconds'], 'name': 'Aero'}]},
                       {'setups': [{**first, 'name': 'x' * 41}]},
                       {'setups': [{**first, 'name': name} for name in 'ab']}):
            with self.subTest(fields=fields):
                self.assertEqual(self.put(**fields).status_code, 400)
        self.assertEqual(self.put(activity=self.ride(runs=[]), setups=[]).status_code, 400)
        self.assertFalse(DragTest.objects.exists())

    def test_a_ride_corrected_to_indoor_or_e_bike_is_no_longer_a_test(self):
        self.put()
        for sport in ('VirtualRide', 'EBikeRide'):
            Activity.objects.filter(pk=self.activity.pk).update(sport_type=sport)
            with self.subTest(sport=sport):
                self.assertEqual(self.client.get(self.url()).json()['pairs'], [])
                self.assertEqual(self.client.get('/api/performance/drag-tests/').json()['tests'], [])
                self.assertEqual(self.put().status_code, 400)

    def test_deleting_what_was_entered_keeps_the_passes(self):
        self.put()
        result = self.client.delete(self.url()).json()
        self.assertFalse(result['saved'])
        self.assertEqual((len(result['pairs']), DragTest.objects.count()), (4, 0))

    def test_only_the_rider_and_only_with_consent(self):
        self.put()
        coach_user = get_user_model().objects.create_user('coach')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach', health_data_consent_at=NOW)
        CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.client.force_login(coach_user)
        self.assertEqual([self.client.get(self.url()).status_code, self.put().status_code, self.client.delete(self.url()).status_code],
                         [404, 404, 404])
        self.assertEqual(self.client.get('/api/performance/drag-tests/').json()['tests'], [])
        self.client.force_login(self.user)
        Athlete.objects.filter(pk=self.athlete.pk).update(health_data_consent_at=None)
        self.assertEqual([self.client.get(self.url()).status_code, self.put().status_code,
                          self.client.get('/api/performance/drag-tests/').status_code], [403, 403, 403])
        self.client.logout()
        self.assertIn(self.client.get(self.url()).status_code, (401, 403))

    def test_every_named_test_is_listed_newest_first(self):
        older = self.ride(days=30)
        self.put(activity=older)
        self.put()
        self.put(activity=self.ride(days=1), names=('', '', '', ''))   # nothing named: not a test
        with CaptureQueriesContext(connection) as three:
            found = self.client.get('/api/performance/drag-tests/').json()
        self.assertEqual([test['ride'] for test in found['tests']], [self.activity.pk, older.pk])
        self.assertEqual(len(found['tests'][0]['positions']), 2)
        self.assertFalse(found['rule_confirmed'])
        DragTest.objects.exclude(activity=self.activity).delete()
        with self.assertNumQueries(len(three)):   # no more reads for more tests
            self.client.get('/api/performance/drag-tests/')

    def test_a_named_test_is_listed_when_no_drag_area_can_be_given(self):
        self.put()
        unusable = self.ride(runs=[{**run, 'problem': 'uneven'} for run in self.runs], days=1)
        self.put(activity=unusable)
        found = self.client.get('/api/performance/drag-tests/').json()['tests']
        self.assertEqual([(test['ride'], len(test['positions'])) for test in found], [(self.activity.pk, 2), (unusable.pk, 0)])
        Athlete.objects.update(performance_data_confirmed=False)
        found = self.client.get('/api/performance/drag-tests/').json()['tests']
        self.assertEqual([(test['ride'], test['positions']) for test in found], [(self.activity.pk, []), (unusable.pk, [])])

    def test_withdrawing_consent_deletes_it_and_the_export_has_it(self):
        from training.services.account_export import download_account_data
        self.put()
        self.assertIn(b'"drag_tests": [\n    {', download_account_data(self.athlete).content)
        self.client.post('/api/account/health-consent/', withdrawal(self.client), content_type='application/json')
        self.assertFalse(DragTest.objects.exists())
