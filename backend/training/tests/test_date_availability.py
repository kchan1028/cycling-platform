"""Dates the rider can't ride or has less time on: kept on their preferences, used ahead of the weekday
settings in generation, swaps and make-up suggestions, and flagged on workouts already planned there."""
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, CoachAthlete, Workout
from training.services.coaching import availability
from training.tests.test_week_plan_inputs import plan
from training.tests.test_weekly_plan import WEEK, WeekApiTests, d

URL = '/api/training-week/availability/'


def rides(week):
    return [s for s in week.sessions if s.session_type not in ('strength', 'rest')]


def exc(start, end=None, hours=None, id='x'):
    return {'id': id, 'start': start.isoformat(), 'end': (end or start).isoformat(), 'hours': hours, 'note': ''}


class AvailabilityRulesTests(TestCase):
    def test_a_blocked_date_wins_over_fewer_hours_and_the_fewest_hours_win(self):
        prefs = {availability.KEY: [exc(d(1), d(3), 2, 'a'), exc(d(2), id='b'), exc(d(3), hours=1, id='c')]}
        self.assertEqual(availability.on_day(prefs, d(2))['id'], 'b')
        self.assertEqual(availability.date_cap(prefs, d(2)), 0)
        self.assertEqual(availability.date_cap(prefs, d(3)), 60)
        self.assertEqual(availability.date_cap(prefs, d(1)), 120)
        self.assertIsNone(availability.date_cap(prefs, d(4)))
        # The weekday's own hours still apply when they're fewer.
        weekly = {**prefs, 'day_hours': [None, 1.5, None, None, None, None, None]}
        self.assertEqual(availability.date_cap(weekly, d(1)), 90)

    def test_generation_keeps_rides_off_blocked_dates_and_within_shortened_ones(self):
        prefs = {'ride_days': [1, 3, 5, 6], 'long_day': 5}
        self.assertIn(5, {s.day.weekday() for s in rides(plan(**prefs))})
        week_prefs = availability.for_week({**prefs, availability.KEY: [exc(d(5)), exc(d(3), hours=1, id='y')]}, WEEK)
        self.assertIsNone(week_prefs['long_day'])
        days = {s.day.weekday(): s for s in rides(plan(**week_prefs))}
        self.assertNotIn(5, days)
        self.assertLessEqual(days[3].duration_minutes, 60)
        self.assertTrue(set(days) <= {1, 3, 6})

    def test_a_shortened_date_gets_no_strength_session(self):
        prefs = {'ride_days': [1, 3, 5, 6], 'strength_per_week': 2}
        short = availability.for_week({**prefs, availability.KEY: [exc(d(0), d(6), hours=1)]}, WEEK)
        self.assertEqual(short['short_days'], list(range(7)))
        self.assertEqual([s for s in plan(**short).sessions if s.session_type == 'strength'], [])
        self.assertTrue([s for s in plan(**prefs).sessions if s.session_type == 'strength'])

    def test_blocking_every_chosen_riding_day_leaves_the_week_without_rides(self):
        prefs = availability.for_week({'ride_days': [5, 6], availability.KEY: [exc(d(5), d(6))]}, WEEK)
        self.assertEqual(prefs['rest_days'], list(range(7)))
        self.assertEqual(rides(plan(**prefs)), [])

    def test_any_workout_longer_than_the_dates_hours_conflicts_but_rest_and_done_ones_dont(self):
        prefs = {availability.KEY: [exc(d(1), hours=0.5, id='short')]}
        workout = lambda kind, minutes, **kw: SimpleNamespace(workout_type=kind, duration_minutes=minutes, scheduled_date=d(1),
                                                              completed_activity_id=None, status='planned', **kw)
        self.assertEqual(availability.conflict(prefs, workout('Strength', 45))['reason'], 'too_long')
        self.assertIsNone(availability.conflict(prefs, workout('Strength', 30)))
        self.assertIsNone(availability.conflict(prefs, workout('Rest', 0)))
        self.assertIsNone(availability.conflict(prefs, SimpleNamespace(**{**vars(workout('Endurance', 90)), 'status': 'completed'})))

    def test_the_days_workouts_count_together_against_its_hours(self):
        prefs = {availability.KEY: [exc(d(1), hours=1, id='hour')]}
        first, second = (SimpleNamespace(pk=pk, workout_type='Endurance', duration_minutes=45, scheduled_date=d(1),
                                         completed_activity_id=None, status='planned') for pk in (1, 2))
        totals = availability.day_minutes([first, second])
        self.assertEqual(totals, {d(1): 90})
        why = availability.conflict(prefs, first, totals[d(1)])
        self.assertEqual((why['reason'], why['limit_minutes'], why['day_minutes']), ('too_long', 60, 90))
        self.assertIsNone(availability.conflict(prefs, first))   # on its own it would fit
        # What's left for one of them is the hour less the other.
        self.assertEqual(availability.time_left(prefs, d(1), [first, second], skip={first.pk}), 15)
        self.assertEqual(availability.time_left(prefs, d(1), [first, second], skip={first.pk, second.pk}), 60)
        self.assertIsNone(availability.time_left({}, d(1), [first, second]))

    def test_no_exception_in_the_week_leaves_the_preferences_alone(self):
        prefs = {'ride_days': [1], availability.KEY: [exc(d(10))]}
        self.assertIs(availability.for_week(prefs, WEEK), prefs)

    def test_input_is_checked(self):
        today = d(0)
        ok = availability.clean_exception({'start': d(2).isoformat(), 'hours': 1.5, 'note': ' Work trip '}, today)
        self.assertEqual(ok, {'start': d(2).isoformat(), 'end': d(2).isoformat(), 'hours': 1.5, 'note': 'Work trip'})
        # An exception already under way is fine; one that has ended isn't.
        self.assertIsNone(availability.clean_exception({'start': d(-2).isoformat(), 'end': d(1).isoformat()}, today)['hours'])
        for bad in ({'start': 'soon'}, {'start': d(3).isoformat(), 'end': d(2).isoformat()},
                    {'start': d(-3).isoformat(), 'end': d(-1).isoformat()}, {'start': d(0).isoformat(), 'end': d(120).isoformat()},
                    {'start': d(1).isoformat(), 'hours': 0.25}, {'start': d(1).isoformat(), 'hours': True},
                    {'start': d(1).isoformat(), 'note': 'x' * 121}, []):
            with self.assertRaises(ValueError, msg=bad):
                availability.clean_exception(bad, today)

    def test_long_past_exceptions_are_dropped_and_the_list_is_capped(self):
        new = {'start': d(1).isoformat(), 'end': d(1).isoformat(), 'hours': None, 'note': ''}
        listed = availability.added({availability.KEY: [exc(d(-100), id='old')]}, new, d(0))
        self.assertEqual([e['start'] for e in listed], [d(1).isoformat()])
        self.assertTrue(listed[0]['id'])
        full = {availability.KEY: [exc(d(i), id=str(i)) for i in range(availability.MAX_EXCEPTIONS)]}
        with self.assertRaises(ValueError):
            availability.added(full, new, d(0))


class AvailabilityApiTests(WeekApiTests):
    def setUp(self):
        super().setUp()
        for target in ('training.views.training_week.athlete_today', 'django.utils.timezone.localdate'):
            patcher = patch(target, return_value=d(0))
            patcher.start()
            self.addCleanup(patcher.stop)

    def add(self, start, end=None, hours=None, note=''):
        return self.client.post(URL, {'start': start.isoformat(), 'end': (end or start).isoformat(), 'hours': hours, 'note': note},
                                content_type='application/json')

    def rides_on(self, day):
        return list(Workout.objects.filter(athlete=self.athlete, training_week__isnull=False, scheduled_date=day)
                    .exclude(workout_type__in=('Rest', 'Strength')))

    def swaps(self, workout):
        return self.client.get(f'/api/training-week/sessions/{workout.id}/swaps/').json()['swaps']

    def conflict_for(self, workout):
        return next((c for c in self.client.get(URL).json()['conflicts'] if c['workout_id'] == workout.id), None)

    def test_add_list_and_remove(self):
        response = self.add(d(2), d(3), note='Work trip')
        self.assertEqual(response.status_code, 201, response.content)
        [saved] = response.json()['exceptions']
        self.assertEqual((saved['start'], saved['end'], saved['hours'], saved['note']),
                         (d(2).isoformat(), d(3).isoformat(), None, 'Work trip'))
        self.assertEqual(self.client.get(URL).json()['exceptions'], [saved])
        self.assertEqual(self.add(d(5), hours=20).status_code, 400)
        # Another rider can't remove it: it isn't on their list.
        self.client.force_login(self.other)
        self.assertEqual(self.client.delete(f"{URL}{saved['id']}/").status_code, 404)
        self.client.force_login(self.user)
        self.assertEqual(self.client.delete(f"{URL}{saved['id']}/").json()['exceptions'], [])
        self.assertEqual(self.client.delete(f"{URL}{saved['id']}/").status_code, 404)

    def test_generating_a_week_keeps_the_exceptions_on_the_profile(self):
        self.add(d(2))
        self.generate()   # saves the standing choices the week was given back to the profile
        self.athlete.refresh_from_db()
        self.assertEqual(len(self.athlete.plan_preferences[availability.KEY]), 1)
        self.assertNotIn(availability.KEY, self.athlete.training_weeks.get().analysis['preferences'])

    def test_generation_uses_them_and_the_week_shows_them(self):
        removed = self.add(d(2), note='Secret dentist').json()['exceptions'][0]
        self.client.delete(f"{URL}{removed['id']}/")
        self.add(d(2))
        self.add(d(4), hours=1)
        week = self.generate()
        self.assertEqual(self.rides_on(d(2)), [])
        self.assertTrue(all(w.duration_minutes <= 60 for w in self.rides_on(d(4))))
        days = {day['date']: day for day in week['days']}
        self.assertIsNone(days[d(2).isoformat()]['availability']['hours'])
        self.assertEqual(days[d(4).isoformat()]['availability']['hours'], 1)
        self.assertIsNone(days[d(1).isoformat()]['availability'])
        self.assertFalse(week['analysis']['availability_changed'])
        # A freshly generated week fits its own dates: nothing in it needs review.
        self.assertEqual(self.client.get(URL).json()['conflicts'], [])
        # The week keeps only the dates and hours it was planned around, never a note.
        self.assertEqual(self.athlete.training_weeks.get().analysis['availability'], [[d(2).isoformat(), None], [d(4).isoformat(), 1]])
        self.assertNotIn('Secret dentist', str(week))
        self.add(d(6))
        self.assertTrue(self.client.get(f'/api/training-week/?start={WEEK}').json()['week']['analysis']['availability_changed'])

    def test_a_planned_workout_on_a_newly_blocked_date_is_flagged_and_never_moved_to_one(self):
        self.generate()
        ride = Workout.objects.filter(athlete=self.athlete, training_week__isnull=False, scheduled_date__gte=d(1)) \
            .exclude(workout_type__in=('Rest', 'Strength')).order_by('scheduled_date').first()
        self.assertIsNone(self.conflict_for(ride))
        exception = self.add(ride.scheduled_date).json()['exceptions'][0]
        conflict = self.conflict_for(ride)
        self.assertEqual((conflict['reason'], conflict['exception_id'], conflict['generated']), ('blocked', exception['id'], True))
        week = self.client.get(f'/api/training-week/?start={WEEK}').json()['week']
        session = next(s for day in week['days'] for s in day['sessions'] if s['id'] == ride.id)
        self.assertEqual(session['conflict']['reason'], 'blocked')
        # Nothing can be ridden that day, so only a move is offered.
        self.assertTrue({s['kind'] for s in self.swaps(ride)} <= {'moved'})
        # Clear the rest of the week so a move has free days to go to, then block the first one it picks.
        Workout.objects.filter(athlete=self.athlete).exclude(pk=ride.pk).update(workout_type='Rest', plan=None)
        moved = [s['value'] for s in self.swaps(ride) if s['kind'] == 'moved']
        self.assertEqual(len(moved), 1)
        self.add(date.fromisoformat(moved[0]))
        self.assertNotIn(moved[0], [s['value'] for s in self.swaps(ride) if s['kind'] == 'moved'])

    def test_a_ride_longer_than_a_shortened_date_gets_a_fit_swap(self):
        self.generate()
        planned = Workout.objects.filter(athlete=self.athlete, training_week__isnull=False, scheduled_date__gte=d(1)) \
            .exclude(workout_type='Rest')
        alone = lambda w: planned.filter(scheduled_date=w.scheduled_date).count() == 1   # no strength that day too
        ride = max((w for w in planned if (w.plan or {}).get('session_type') in ('endurance', 'long_endurance', 'recovery')
                    and alone(w)), key=lambda w: w.duration_minutes)
        self.assertGreater(ride.duration_minutes, 45)
        self.assertNotIn('fit', [s['kind'] for s in self.swaps(ride)])
        self.add(ride.scheduled_date, hours=0.75)
        conflict = self.conflict_for(ride)
        self.assertEqual((conflict['reason'], conflict['limit_minutes']), ('too_long', 45))
        swaps = self.swaps(ride)
        fit = next(s for s in swaps if s['kind'] == 'fit')
        self.assertEqual(fit['value'], 45)
        # Every swap that stays on that date fits the 45 minutes there are.
        self.assertTrue(all(s['minutes'] <= 45 for s in swaps if s['kind'] != 'moved'))
        response = self.client.post(f'/api/training-week/sessions/{ride.id}/swaps/', {'revision': fit['revision']},
                                    content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        ride.refresh_from_db()
        self.assertEqual(ride.duration_minutes, 45)
        self.assertIsNone(self.conflict_for(ride))

    def test_an_active_coach_sees_the_athletes_exceptions(self):
        self.add(d(3), note='Exams')
        coach_user = get_user_model().objects.create_user('coach@example.com', email='coach@example.com', password='x')
        coach = Athlete.objects.create(user=coach_user, name='Coach', role='coach')
        url = f'/api/coach/athletes/{self.athlete.id}/availability/'
        self.client.force_login(coach_user)
        self.assertEqual(self.client.get(url).status_code, 404)
        link = CoachAthlete.objects.create(coach=coach, athlete=self.athlete, status='active')
        self.assertEqual(self.client.get(url).json()['exceptions'][0]['note'], 'Exams')
        link.status = 'ended'
        link.save()
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url).status_code, 403)
