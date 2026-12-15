"""Probable duplicate rides: found from overlapping imports, confirmed so the ride counts once (both records
kept, each with its own match), marked as separate rides, and every decision undone."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from training.models import Activity, Athlete, TrainingWeek, Workout
from training.services.coaching.persist import match_completed
from training.services.training import compute_pmc_for_athlete
from training.services.trends import cycling_rides

START = datetime(2026, 12, 1, 9, tzinfo=dt_timezone.utc)
URL = '/api/activities/'


class DuplicateRideTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user('dup-rider')
        self.athlete = Athlete.objects.create(user=self.user, name='Rider')
        self.client.force_login(self.user)
        self.fit = self.ride(0, source='fit', name='Upload')
        self.strava = self.ride(1, source='strava', name='Morning Ride', strava_id=11)
        self.other_day = self.ride(24 * 60, source='strava', name='Next day', strava_id=12)

    def ride(self, minutes_later, seconds=3600, athlete=None, **fields):
        fields.setdefault('sport_type', 'Ride')
        return Activity.objects.create(athlete=athlete or self.athlete, started_at=START + timedelta(minutes=minutes_later),
                                       duration_seconds=seconds, distance_km=30, training_load=80, **fields)

    def review(self):
        return self.client.get(f'{URL}duplicates/').json()

    def pair_ids(self, review):
        return [sorted(r['id'] for r in pair['rides']) for pair in review['probable']]

    def confirm(self, duplicate, kept):
        return self.client.put(f'{URL}{duplicate.id}/duplicate-of/', {'kept': kept.id}, content_type='application/json')

    def test_overlapping_records_of_the_same_sport_are_offered_side_by_side(self):
        late_start = self.ride(15, seconds=1800, source='wahoo', name='Trimmed')   # inside the hour: overlaps fully
        self.ride(2, sport_type='Run', source='strava', strava_id=13)              # another sport: never the same ride
        self.ride(50, seconds=3600, source='fit')                                  # overlaps the hour by 10 minutes only
        pairs = self.pair_ids(self.review())
        self.assertIn(sorted([self.fit.id, self.strava.id]), pairs)
        self.assertIn(sorted([self.fit.id, late_start.id]), pairs)
        self.assertEqual(len(pairs), 3)   # fit-strava, fit-trimmed, strava-trimmed
        first = self.review()['probable'][0]['rides'][0]
        self.assertEqual(set(first), {'id', 'name', 'source', 'started_at', 'duration_seconds', 'distance_km', 'avg_power',
                                      'training_load'})

    def test_confirming_counts_the_ride_once_and_keeps_both_records_with_their_match(self):
        workout = Workout.objects.create(athlete=self.athlete, name='Endurance', scheduled_date=date(2026, 12, 1),
                                         duration_minutes=60, completed_activity=self.strava, status='completed')
        before = compute_pmc_for_athlete(self.athlete, date(2026, 12, 3))
        response = self.confirm(self.strava, self.fit)
        self.assertEqual(response.status_code, 200, response.content)
        [confirmed] = response.json()['confirmed']
        self.assertEqual((confirmed['kept']['id'], confirmed['duplicate']['id']), (self.fit.id, self.strava.id))
        self.assertEqual(response.json()['probable'], [])
        # Counted once: the list, every ride query and the training load leave it out.
        listed = [r['id'] for r in self.client.get(URL).json()]
        self.assertNotIn(self.strava.id, listed)
        self.assertIn(self.fit.id, listed)
        self.assertNotIn(self.strava.id, cycling_rides(self.athlete, 'all').values_list('id', flat=True))
        self.assertNotEqual(compute_pmc_for_athlete(self.athlete, date(2026, 12, 3)), before)
        # Still there, opened by its id, with its workout match.
        detail = self.client.get(f'{URL}{self.strava.id}/').json()
        self.assertEqual(detail['duplicate_of'], self.fit.id)
        workout.refresh_from_db()
        self.assertEqual(workout.completed_activity_id, self.strava.id)

    def test_undo_counts_the_record_as_its_own_ride_again(self):
        self.confirm(self.strava, self.fit)
        response = self.client.delete(f'{URL}{self.strava.id}/duplicate-of/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['confirmed'], [])
        self.assertIn(sorted([self.fit.id, self.strava.id]), self.pair_ids(response.json()))
        self.assertIn(self.strava.id, [r['id'] for r in self.client.get(URL).json()])
        self.assertEqual(self.client.delete(f'{URL}{self.strava.id}/duplicate-of/').status_code, 400)

    def test_separate_rides_are_not_offered_again_until_undone(self):
        url = f'{URL}{self.fit.id}/separate-from/'
        response = self.client.put(url, {'other': self.strava.id}, content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['probable'], [])
        self.assertEqual([sorted(r['id'] for r in pair['rides']) for pair in response.json()['separate']],
                         [sorted([self.fit.id, self.strava.id])])
        # Both still count as rides.
        self.assertEqual(cycling_rides(self.athlete, 'all').count(), 3)
        # They're one ride or two, not both.
        self.assertEqual(self.confirm(self.strava, self.fit).status_code, 200)
        self.assertEqual(self.review()['separate'], [])
        self.client.delete(f'{URL}{self.strava.id}/duplicate-of/')
        self.client.put(url, {'other': self.strava.id}, content_type='application/json')
        response = self.client.delete(url, {'other': self.strava.id}, content_type='application/json')
        self.assertIn(sorted([self.fit.id, self.strava.id]), self.pair_ids(response.json()))

    def test_decisions_that_cant_be_made_are_refused(self):
        self.assertEqual(self.confirm(self.strava, self.other_day).status_code, 400)   # don't overlap
        self.assertEqual(self.confirm(self.strava, self.strava).status_code, 400)
        self.assertEqual(self.client.put(f'{URL}{self.strava.id}/duplicate-of/', {'kept': 'x'},
                                         content_type='application/json').status_code, 400)
        self.confirm(self.strava, self.fit)
        # A record counted as a duplicate can't be the one that's kept.
        third = self.ride(0, source='wahoo')
        self.assertEqual(self.confirm(third, self.strava).status_code, 400)
        self.assertEqual(self.client.put(f'{URL}{self.fit.id}/separate-from/', {'other': self.strava.id},
                                         content_type='application/json').status_code, 400)

    def test_another_riders_records_are_out_of_reach(self):
        other_user = get_user_model().objects.create_user('someone-else')
        theirs = self.ride(0, athlete=Athlete.objects.create(user=other_user, name='Other'), source='fit')
        self.assertEqual(self.confirm(self.strava, theirs).status_code, 400)
        self.assertEqual(self.client.put(f'{URL}{theirs.id}/duplicate-of/', {'kept': self.fit.id},
                                         content_type='application/json').status_code, 404)
        self.client.force_login(other_user)
        self.assertEqual(self.client.get(f'{URL}duplicates/').json()['probable'], [])

    def test_a_record_others_count_as_cant_be_set_aside_and_deleting_it_counts_them_again(self):
        third = self.ride(0, source='wahoo')
        self.confirm(third, self.strava)
        # Setting strava aside would have to move third's link too, which an undo couldn't put back.
        self.assertEqual(self.confirm(self.strava, self.fit).status_code, 400)
        self.assertEqual(self.confirm(self.fit, self.strava).status_code, 200)   # keeping it instead is fine
        self.strava.delete()
        third.refresh_from_db()
        self.fit.refresh_from_db()
        self.assertIsNone(third.duplicate_of_id)
        self.assertIsNone(self.fit.duplicate_of_id)

    def test_a_separation_holds_across_merged_groups(self):
        third = self.ride(0, source='wahoo')
        self.client.put(f'{URL}{self.fit.id}/separate-from/', {'other': third.id}, content_type='application/json')
        self.assertEqual(self.confirm(self.fit, self.strava).status_code, 200)
        # Folding third's group into fit's would make two records the rider called different rides one ride.
        self.assertEqual(self.confirm(self.strava, third).status_code, 400)
        self.assertEqual(self.confirm(third, self.strava).status_code, 400)

    def test_two_duplicates_of_one_ride_cant_be_marked_separate(self):
        third = self.ride(0, source='wahoo')
        self.confirm(self.fit, self.strava)
        self.confirm(third, self.strava)
        self.assertEqual(self.client.put(f'{URL}{self.fit.id}/separate-from/', {'other': third.id},
                                         content_type='application/json').status_code, 400)

    def test_one_ride_completes_one_workout_even_through_its_duplicate(self):
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 11, 30), objective='maintain', analysis={}, generator_version='test')
        matched = Workout.objects.create(athlete=self.athlete, training_week=week, name='Endurance', workout_type='Endurance',
                                         scheduled_date=date(2026, 12, 1), duration_minutes=60,
                                         completed_activity=self.strava, status='completed')
        self.confirm(self.strava, self.fit)
        second = Workout.objects.create(athlete=self.athlete, training_week=week, name='Second ride', workout_type='Endurance',
                                        scheduled_date=date(2026, 12, 1), duration_minutes=60)
        match_completed(week)
        second.refresh_from_db()
        matched.refresh_from_db()
        self.assertIsNone(second.completed_activity_id)       # the kept record is that same ride
        self.assertEqual(matched.completed_activity_id, self.strava.id)

    def test_a_separation_follows_a_record_into_its_group_in_the_review(self):
        third = self.ride(0, source='wahoo')
        self.client.put(f'{URL}{self.fit.id}/separate-from/', {'other': third.id}, content_type='application/json')
        self.confirm(self.fit, self.strava)   # fit now counts as strava, which third is a different ride from
        self.assertNotIn(sorted([self.strava.id, third.id]), self.pair_ids(self.review()))

    def test_a_stale_confirm_cant_move_a_record_out_of_its_group(self):
        third = self.ride(0, source='wahoo')
        self.assertEqual(self.confirm(self.fit, self.strava).status_code, 200)
        self.assertEqual(self.confirm(self.fit, self.strava).status_code, 200)   # the same again is fine
        self.assertEqual(self.confirm(self.fit, third).status_code, 400)
        self.fit.refresh_from_db()
        self.assertEqual(self.fit.duplicate_of_id, self.strava.id)

    def test_a_matched_duplicate_from_the_day_before_still_counts_for_its_kept_ride(self):
        Activity.objects.filter(pk__in=[self.fit.pk, self.strava.pk]).delete()   # no other ride that day to match
        # Local times, as matching goes by the rider's day: one minute before and after midnight.
        sunday = self.ride(0, source='fit')
        monday = self.ride(0, source='strava', strava_id=21)
        Activity.objects.filter(pk=sunday.pk).update(started_at=timezone.make_aware(datetime(2026, 11, 30, 23, 59)))
        Activity.objects.filter(pk=monday.pk).update(started_at=timezone.make_aware(datetime(2026, 12, 1, 0, 1)))
        sunday.refresh_from_db()
        monday.refresh_from_db()
        week = TrainingWeek.objects.create(athlete=self.athlete, week_start=date(2026, 11, 30), objective='maintain',
                                           analysis={}, generator_version='test')
        Workout.objects.create(athlete=self.athlete, name='Late ride', workout_type='Endurance',
                               scheduled_date=date(2026, 11, 30), duration_minutes=60, completed_activity=sunday, status='completed')
        self.assertEqual(self.confirm(sunday, monday).status_code, 200)
        other = Workout.objects.create(athlete=self.athlete, training_week=week, name='Endurance', workout_type='Endurance',
                                       scheduled_date=date(2026, 12, 1), duration_minutes=60)
        match_completed(week)
        other.refresh_from_db()
        self.assertIsNone(other.completed_activity_id)
