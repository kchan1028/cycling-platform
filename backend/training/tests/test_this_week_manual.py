"""This Week shows the rider's own workouts alongside generated sessions, and
generating a week plans around them instead of booking the same day twice."""
from datetime import timedelta

from training.models import Athlete, Workout
from training.tests.test_weekly_plan import PREFS, SAVED_PREFS, WEEK, WeekApiTests, d


class ThisWeekManualWorkoutTests(WeekApiTests):
    def manual(self, offset, name='My threshold', minutes=60, workout_type='Threshold', intensity=0.9, **kw):
        return Workout.objects.create(athlete=self.athlete, scheduled_date=d(offset), name=name,
                                      workout_type=workout_type, duration_minutes=minutes,
                                      target_intensity=intensity, **kw)

    def sessions_on(self, week, offset):
        return week['days'][offset]['sessions']

    def test_own_workouts_show_before_a_week_is_generated(self):
        self.manual(2)
        data = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()
        self.assertIsNone(data['week'])
        self.assertEqual([(s['title'], s['source']) for s in data['scheduled']], [('My threshold', 'manual')])

    def test_generated_week_includes_own_workouts_and_counts_them(self):
        own = self.manual(2)
        week = self.generate()
        tuesday = self.sessions_on(week, 2)
        self.assertEqual([(s['id'], s['source']) for s in tuesday if s['workout_type'] != 'Strength'],
                         [(own.id, 'manual')])
        self.assertTrue(next(s for s in tuesday if s['id'] == own.id)['hard'])   # 90% FTP
        ride_minutes = sum(s['duration_minutes'] for day in week['days'] for s in day['sessions']
                           if s['workout_type'] not in ('Rest', 'Strength'))
        self.assertEqual(week['totals']['ride_minutes'], ride_minutes)
        self.assertEqual(week['analysis']['kept_scheduled'],
                         [{'date': d(2).isoformat(), 'title': 'My threshold', 'minutes': 60, 'hard': True}])

    def test_generation_doesnt_book_a_second_ride_on_an_own_ride_day(self):
        self.manual(3, minutes=90)
        week = self.generate()
        generated_on_wed = [s for s in self.sessions_on(week, 3)
                            if s['source'] == 'generated' and s['workout_type'] not in ('Rest', 'Strength')]
        self.assertEqual(generated_on_wed, [])

    def test_own_minutes_count_toward_the_weekly_target(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(3, minutes=90)
        self.assertEqual(self.generate()['analysis']['target_minutes'], baseline - 90)

    def test_no_extra_rides_when_own_rides_cover_the_target(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline)
        week = self.generate()
        generated_rides = [s for day in week['days'] for s in day['sessions']
                           if s['source'] == 'generated' and s['workout_type'] not in ('Rest', 'Strength')]
        self.assertEqual((generated_rides, week['analysis']['target_minutes']), ([], 0))

    def test_note_follows_calendar_changes_after_generation(self):
        own = self.manual(2)
        self.assertFalse(self.generate()['analysis']['schedule_changed'])
        Workout.objects.filter(pk=own.pk).update(scheduled_date=d(4))
        week = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week']
        self.assertTrue(week['analysis']['schedule_changed'])
        self.assertEqual(week['analysis']['kept_scheduled'][0]['date'], d(4).isoformat())

    def test_rebuilding_keeps_own_workouts(self):
        own = self.manual(2)
        self.generate()
        self.generate()
        self.assertTrue(Workout.objects.filter(pk=own.pk, training_week__isnull=True).exists())

    def test_drafts_other_weeks_and_other_riders_are_left_out(self):
        self.manual(2, name='Coach draft', is_draft=True)
        Workout.objects.create(athlete=self.athlete, scheduled_date=WEEK + timedelta(days=8), name='Next week',
                               workout_type='Endurance', duration_minutes=60)
        Workout.objects.create(athlete=Athlete.objects.get(user=self.other), scheduled_date=d(2), name='Theirs',
                               workout_type='Endurance', duration_minutes=60)
        titles = {s['title'] for day in self.generate()['days'] for s in day['sessions']}
        self.assertFalse(titles & {'Coach draft', 'Next week', 'Theirs'})

    def test_own_workout_completed_in_calendar_shows_as_done(self):
        own = self.manual(2, status='completed', completion_confirmed=True)
        week = self.generate()
        self.assertEqual(next(s for s in self.sessions_on(week, 2) if s['id'] == own.id)['status'], 'completed')

    def test_preferences_still_apply(self):
        week = self.generate()
        self.assertEqual(week['analysis']['preferences'], SAVED_PREFS)

    def test_own_rides_on_every_chosen_day_leave_no_generated_rides_on_other_days(self):
        for offset in PREFS['ride_days']:
            self.manual(offset, minutes=30)
        week = self.generate()
        generated_rides = [s for day in week['days'] for s in day['sessions']
                           if s['source'] == 'generated' and s['workout_type'] not in ('Rest', 'Strength')]
        self.assertEqual(generated_rides, [])

    def test_strength_is_still_planned_when_own_rides_cover_the_target(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline)
        week = self.generate()
        self.assertEqual(week['totals']['strength_sessions'], PREFS['strength_per_week'])

    def test_own_strength_workout_isnt_counted_as_cycling(self):
        without = self.generate()['load_checks']
        self.manual(4, name='Gym', workout_type='Strength', minutes=45, intensity=0.5)
        week = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week']
        cycling = lambda checks: [c for c in checks if 'trength' not in c['label']]
        self.assertEqual(cycling(week['load_checks']), cycling(without))   # no cycling time added
        strength = next(c for c in week['load_checks'] if 'trength' in c['label'])
        self.assertIn('3 sessions', strength['planned'])                     # counted as strength instead

    def test_no_generated_hard_session_next_to_an_own_hard_workout(self):
        base = self.generate()
        hard_day = next(i for i, day in enumerate(base['days'])
                        if any(s['hard'] and s['source'] == 'generated' for s in day['sessions']))
        Workout.objects.filter(training_week__isnull=False).delete()
        own_day = hard_day + 1 if hard_day < 6 else hard_day - 1
        self.manual(own_day, minutes=60, intensity=0.95)
        week = self.generate()
        for offset in (own_day - 1, own_day + 1):
            if 0 <= offset <= 6:
                self.assertFalse(any(s['hard'] and s['source'] == 'generated' for s in self.sessions_on(week, offset)))

    def test_own_hard_workouts_use_up_the_weeks_hard_sessions(self):
        self.manual(1, minutes=60, intensity=0.95)
        week = self.generate()
        self.assertFalse(any(s['hard'] and s['source'] == 'generated' for day in week['days'] for s in day['sessions']))
        self.assertEqual(week['totals']['hard_sessions'], 1)   # the rider's own

    def test_own_hard_workouts_come_out_of_the_allowance_wherever_they_fall(self):
        from training.services.coaching import planner
        roles = {0: 'rest', 1: 'hard_mid', 2: 'endurance', 3: 'endurance', 4: 'endurance', 5: 'long_hard', 6: 'rest'}
        eased = planner._ease_around(roles, {3}, max_hard=2)   # own hard Thursday, not adjacent to either
        self.assertEqual(sum(r in ('hard_mid', 'long_hard') for r in eased.values()), 1)
        self.assertEqual(eased[5], 'long_hard')                  # the mid-week one gives way first

    def test_making_an_own_ride_harder_flags_the_week_for_rebuild(self):
        own = self.manual(2, intensity=0.8)
        self.assertFalse(self.generate()['analysis']['schedule_changed'])
        Workout.objects.filter(pk=own.pk).update(target_intensity=0.95)
        week = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week']
        self.assertTrue(week['analysis']['schedule_changed'])

    def test_generated_rides_fit_the_time_left_after_own_rides(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline - 60)   # leaves 60 min for four chosen open days
        week = self.generate()
        generated = [s for day in week['days'] for s in day['sessions']
                     if s['source'] == 'generated' and s['workout_type'] not in ('Rest', 'Strength')]
        self.assertLessEqual(len(generated), 2)
        self.assertLessEqual(sum(s['duration_minutes'] for s in generated), 60 + 15)

    def test_coach_notes_count_own_rides(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline)
        notes = self.generate()['coach_notes']['objective']
        self.assertIn('1 riding days', notes)

    def test_a_week_past_the_end_of_the_calendar_is_a_400(self):
        self.assertEqual(self.client.get('/api/training-week/', {'start': '9999-12-31'}).status_code, 400)

    def test_two_own_hard_rides_on_one_day_use_two_hard_slots(self):
        from training.services.coaching import planner
        roles = {0: 'rest', 1: 'hard_mid', 2: 'endurance', 3: 'endurance', 4: 'endurance', 5: 'long_hard', 6: 'rest'}
        eased = planner._ease_around(roles, {3}, max_hard=2, hard_count=2)
        self.assertFalse(any(r in ('hard_mid', 'long_hard') for r in eased.values()))

    def test_own_strength_counts_toward_the_strength_preference(self):
        self.manual(1, name='Gym', workout_type='Strength', minutes=45, intensity=0.5)
        week = self.generate()
        self.assertEqual(week['totals']['strength_sessions'], PREFS['strength_per_week'])
        self.assertEqual(week['analysis']['preferences'], SAVED_PREFS)   # the saved preference is unchanged

    def test_adding_own_strength_after_generation_flags_a_rebuild(self):
        self.assertFalse(self.generate()['analysis']['schedule_changed'])
        self.manual(4, name='Gym', workout_type='Strength', minutes=45, intensity=0.5)
        week = self.client.get('/api/training-week/', {'start': WEEK.isoformat()}).json()['week']
        self.assertTrue(week['analysis']['schedule_changed'])

    def test_generated_strength_keeps_its_distance_from_own_strength(self):
        self.manual(3, name='Gym', workout_type='Strength', minutes=45, intensity=0.5)
        week = self.generate()
        generated_strength = [i for i, day in enumerate(week['days']) for s in day['sessions']
                              if s['workout_type'] == 'Strength' and s['source'] == 'generated']
        self.assertTrue(all(abs(i - 3) >= 2 for i in generated_strength), generated_strength)

    def test_generated_rides_never_run_well_past_the_time_left(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline - 75, intensity=0.6)   # easy own ride, 75 min left
        week = self.generate()
        generated = sum(s['duration_minutes'] for day in week['days'] for s in day['sessions']
                        if s['source'] == 'generated' and s['workout_type'] not in ('Rest', 'Strength'))
        self.assertLessEqual(generated, 75 + 15)

    def test_two_own_rides_on_one_day_stay_two_rides_on_one_day(self):
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, name='Morning spin', minutes=baseline // 2, intensity=0.6)
        self.manual(2, name='Evening threshold', minutes=baseline - baseline // 2, intensity=0.95)
        week = self.generate()
        self.assertIn('1 riding days', week['coach_notes']['objective'])
        self.assertTrue(any('Evening threshold' in h for h in week['coach_notes']['hardest']))

    def test_planner_drops_rides_until_the_generated_week_fits_what_is_left(self):
        from training.services.coaching import budget, planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, steady
        state = lambda: build_state(steady(), STALE, WEEK)
        full = planner.build_plan(state(), {'ride_days': [1, 2, 3, 4, 5, 6]}).target_minutes
        plan = planner.build_plan(state(), {'ride_days': [1, 2, 3, 4, 5, 6]}, fixed={0: full - 120})
        generated = sum(s.duration_minutes for s in plan.sessions if s.session_type not in ('rest', 'strength'))
        self.assertLessEqual(generated, plan.target_minutes + budget.BUDGET_TOLERANCE)

    def test_two_own_hard_rides_on_one_day_are_one_hard_day(self):
        self.manual(2, name='AM threshold', minutes=60, intensity=0.95)
        self.manual(2, name='PM VO2', minutes=45, intensity=1.05)
        notes = self.generate()['coach_notes']
        self.assertIn('1 hard day', notes['objective'])
        self.assertTrue(any('AM threshold' in h for h in notes['hardest']) and any('PM VO2' in h for h in notes['hardest']))

    def test_coach_review_keeps_own_rides_in_the_notes(self):
        from training.services.coaching.persist import generate
        baseline = self.generate()['analysis']['target_minutes']
        Workout.objects.filter(training_week__isnull=False).delete()
        self.manual(2, minutes=baseline)
        plan, _ = generate(self.athlete, WEEK, PREFS, review={'note': 'checked'})
        self.assertIn('1 riding days', plan.coach_notes['objective'])

    def test_trimming_keeps_using_the_time_left(self):
        from training.services.coaching import budget, planner
        from training.services.coaching.state import build_state
        from training.tests.test_weekly_plan import STALE, rebuilding, steady
        for acts in (steady(), rebuilding()):
            for left in range(90, 241, 15):
                full = planner.build_plan(build_state(acts, STALE, WEEK), {'ride_days': [1, 2, 3, 4, 5, 6]}).target_minutes
                plan = planner.build_plan(build_state(acts, STALE, WEEK), {'ride_days': [1, 2, 3, 4, 5, 6]},
                                          fixed={5: full - left})
                generated = sum(s.duration_minutes for s in plan.sessions if s.session_type not in ('rest', 'strength'))
                self.assertLessEqual(generated, left + budget.BUDGET_TOLERANCE, left)
                self.assertGreaterEqual(generated, left // 2, left)   # trimming doesn't leave most of the time unused
