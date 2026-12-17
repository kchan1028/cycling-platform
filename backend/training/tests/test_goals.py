"""Goal tracking: the rider's values over time, the trend toward the target and whether it's on track, and who
can see and change the goal (the rider and their active coaches, with stale edits refused)."""
from datetime import date, datetime, timedelta, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from training.models import Activity, Athlete, AthleteSetting, CoachAthlete, PastGoal, PerformanceGoal
from training.services import goals

NOW = datetime(2026, 6, 15, 12, tzinfo=dt_timezone.utc)
TODAY = NOW.date()


def at(day):
    return datetime.combine(day, datetime.min.time(), dt_timezone.utc)


def cp_efforts(cp, w_prime=20_000):
    return {'power': {str(seconds): {'value': cp + w_prime / seconds} for seconds in (180, 300, 600, 1200)}}


class GoalProgressTests(TestCase):
    """progress() with a fixed `now`: month-end values from dated FTP and weight, and the trend rule."""

    def setUp(self):
        user = get_user_model().objects.create_user('goal-rider')
        user.date_joined = at(date(2025, 1, 1))
        user.save()
        self.rider = Athlete.objects.create(user=user, name='Rider', performance_data_confirmed=True,
                                            health_data_consent_at=NOW - timedelta(days=400))
        self.rider.settings_history.all().delete()
        for field, value, effective in (('ftp', 240, None), ('ftp', 250, date(2026, 1, 15)), ('ftp', 260, date(2026, 3, 15)),
                                        ('ftp', 270, date(2026, 5, 15)), ('weight_kg', 70, None), ('weight_kg', 68, date(2026, 4, 5))):
            AthleteSetting.objects.create(athlete=self.rider, field=field, value=value, effective_at=effective and at(effective))

    def progress(self, metric='ftp', target=280, target_date=date(2026, 9, 30)):
        goal = PerformanceGoal.objects.create(athlete=self.rider, metric=metric, target=target, target_date=target_date,
                                              set_by=self.rider)
        PerformanceGoal.objects.filter(pk=goal.pk).update(updated_at=at(date(2025, 12, 1)))   # saved before the values
        goal.refresh_from_db()
        return goals.progress(goal, self.rider, NOW)

    def test_ftp_values_are_the_confirmed_ftp_in_force_at_each_month_end(self):
        reply = self.progress()
        values = {point['date']: point['value'] for point in reply['points']}
        self.assertEqual(values['2025-12-31'], 240)
        self.assertEqual(values['2026-01-31'], 250)
        self.assertEqual(values['2026-04-30'], 260)
        self.assertEqual(reply['current'], 270)
        self.assertEqual(reply['points'][-1]['date'], TODAY.isoformat())
        self.assertEqual(reply['goal']['set_by'], 'you')

    def test_on_track_when_the_trend_reaches_the_target_by_the_date(self):
        reply = self.progress(target=280)
        self.assertEqual(reply['status'], 'on_track')
        self.assertGreater(reply['trend']['per_month'], 4)
        self.assertGreaterEqual(reply['trend']['projected'], 280)
        self.assertEqual(reply['trend']['points'], 7)   # Dec 31 to today: the last six months

    def test_behind_when_the_trend_falls_short(self):
        reply = self.progress(target=330)
        self.assertEqual(reply['status'], 'behind')
        self.assertLess(reply['trend']['projected'], 330)
        self.assertGreater(reply['needed_per_month'], reply['trend']['per_month'])

    def test_reached_and_missed(self):
        self.assertEqual(self.progress(target=265)['status'], 'reached')
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(target=300, target_date=date(2026, 6, 1))['status'], 'missed')

    def test_reached_counts_only_values_by_the_target_date(self):
        # 270 W came on 15 May: a goal of 265 W by 30 April was missed, one by 31 May was reached.
        self.assertEqual(self.progress(target=265, target_date=date(2026, 4, 30))['status'], 'missed')
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(target=265, target_date=date(2026, 5, 31))['status'], 'reached')
        PerformanceGoal.objects.all().delete()
        # Met on time and dropped back since: still reached.
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=255, effective_at=at(date(2026, 6, 5)))
        self.assertEqual(self.progress(target=265, target_date=date(2026, 5, 31))['status'], 'reached')

    def test_a_cp_goal_met_between_month_ends_stays_reached(self):
        # One hard ride on 3 June puts CP at 270 W; by the chart's months it's only seen today, after the date.
        Activity.objects.create(athlete=self.rider, started_at=at(date(2026, 6, 3)), duration_seconds=3600,
                                best_efforts=cp_efforts(270), avg_power_source='measured')
        self.assertEqual(self.progress(metric='cp', target=268, target_date=date(2026, 6, 5))['status'], 'reached')
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(metric='cp', target=268, target_date=date(2026, 6, 2))['status'], 'missed')

    def test_a_changed_goal_counts_only_from_its_last_save(self):
        goal = PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=265, target_date=date(2026, 9, 30))
        PerformanceGoal.objects.filter(pk=goal.pk).update(updated_at=at(date(2026, 6, 10)))   # after FTP dropped to 255
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=255, effective_at=at(date(2026, 6, 5)))
        goal.refresh_from_db()
        self.assertNotEqual(goals.progress(goal, self.rider, NOW)['status'], 'reached')   # the May peak was before it

    def test_a_test_after_the_target_date_does_not_count(self):
        self.rider.tested_power_model = {'cp_watts': 300, 'w_prime_joules': 18000, 'tested_on': '2026-06-06',
                                         'tested_at': at(date(2026, 6, 6)).isoformat()}   # midnight after the 5th
        self.rider.save(update_fields=['tested_power_model'])
        self.assertEqual(self.progress(metric='cp', target=290, target_date=date(2026, 6, 5))['status'], 'missed')

    def test_a_cp_test_expiring_into_a_higher_fit_counts(self):
        # Efforts fit 270 W while a 250 W test is in use; the test expires on 1 March and the fit takes over, then the
        # efforts expire too. Neither a ride nor a test starts at the moment CP passed 265 W.
        Activity.objects.create(athlete=self.rider, started_at=at(date(2026, 1, 15)), duration_seconds=3600,
                                best_efforts=cp_efforts(270), avg_power_source='measured')
        self.rider.tested_power_model = {'cp_watts': 250, 'w_prime_joules': 18000, 'tested_on': '2025-12-01',
                                         'tested_at': at(date(2025, 12, 1)).isoformat()}
        self.rider.save(update_fields=['tested_power_model'])
        self.assertEqual(self.progress(metric='cp', target=265, target_date=date(2026, 6, 10))['status'], 'reached')

    def test_on_track_is_judged_on_the_projection_as_shown(self):
        projected = self.progress()['trend']['projected']
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(target=projected + 0.4)['status'], 'on_track')   # rounds to the shown value
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(target=projected + 1)['status'], 'behind')

    def test_w_per_kg_uses_the_weight_in_force_then(self):
        reply = self.progress(metric='wkg', target=4.2)
        values = {point['date']: point['value'] for point in reply['points']}
        self.assertEqual(values['2026-03-31'], round(260 / 70, 2))
        self.assertEqual(reply['current'], round(270 / 68, 2))

    def test_no_values_before_the_account_began(self):
        user = self.rider.user
        user.date_joined = at(date(2026, 4, 20))
        user.save()
        reply = self.progress()
        known = [point for point in reply['points'] if point['value'] is not None]
        self.assertEqual([point['date'] for point in known], ['2026-04-30', '2026-05-31', TODAY.isoformat()])
        self.assertEqual(reply['status'], 'too_little_data')   # three values, but under two months apart
        self.assertEqual(reply['reason'], 'few_points')
        self.assertIsNone(reply['trend'])

    def test_unconfirmed_ftp_is_too_little_data(self):
        Athlete.objects.filter(pk=self.rider.pk).update(performance_data_confirmed=False)
        self.rider.refresh_from_db()
        reply = self.progress()
        self.assertEqual(reply['status'], 'too_little_data')
        self.assertEqual(reply['reason'], 'unconfirmed')
        self.assertTrue(all(point['value'] is None for point in reply['points']))

    def test_no_values_without_training_data_consent(self):
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.rider.refresh_from_db()
        reply = self.progress()
        self.assertEqual(reply['status'], 'no_consent')
        self.assertEqual(reply['points'], [])

    def test_critical_power_from_each_month_ends_efforts(self):
        for day, cp in ((date(2026, 2, 10), 240), (date(2026, 3, 10), 245), (date(2026, 4, 10), 250), (date(2026, 5, 10), 255)):
            Activity.objects.create(athlete=self.rider, started_at=at(day), duration_seconds=3600,
                                    best_efforts=cp_efforts(cp), avg_power_source='measured')
        reply = self.progress(metric='cp', target=262)
        values = {point['date']: point['value'] for point in reply['points']}
        self.assertIsNone(values['2026-01-31'])
        self.assertEqual(values['2026-02-28'], 240)
        self.assertEqual(values['2026-05-31'], 255)
        self.assertEqual(reply['current'], 255)
        self.assertEqual(reply['status'], 'on_track')

    def test_an_accepted_test_is_used_for_its_window(self):
        self.rider.tested_power_model = {'cp_watts': 300, 'w_prime_joules': 18000, 'tested_at': at(date(2026, 6, 1)).isoformat(),
                                         'tested_on': '2026-06-01'}
        self.rider.save(update_fields=['tested_power_model'])
        self.assertEqual(self.progress(metric='cp', target=320)['current'], 300)


    def best_power_ride(self, day, watts, seconds=300):
        Activity.objects.create(athlete=self.rider, started_at=at(day), duration_seconds=3600, avg_power_source='measured',
                                best_efforts={'power': {str(seconds): {'value': watts}}})

    def test_best_power_values_are_the_best_effort_in_the_90_days_before_each_month_end(self):
        self.best_power_ride(date(2026, 1, 10), 300)
        self.best_power_ride(date(2026, 3, 20), 320)
        self.best_power_ride(date(2026, 6, 1), 310)
        self.best_power_ride(date(2026, 6, 2), 900, seconds=5)   # another duration doesn't count
        reply = self.progress(metric='p300', target=340)
        values = {point['date']: point['value'] for point in reply['points']}
        self.assertIsNone(values['2025-12-31'])
        self.assertEqual(values['2026-01-31'], 300)
        self.assertEqual(values['2026-03-31'], 320)
        self.assertEqual(values['2026-04-30'], 320)    # Jan 10 has left the window; Mar 20 is still in it
        self.assertEqual(reply['current'], 320)        # Mar 20 is within 90 days of Jun 15
        self.assertEqual(reply['goal']['metric'], 'p300')

    def test_best_wkg_divides_each_ride_by_the_weight_on_its_date(self):
        self.best_power_ride(date(2026, 3, 20), 350)   # 70 kg then: 5.0 W/kg
        self.best_power_ride(date(2026, 6, 1), 346)    # 68 kg since Apr 5: 5.09 W/kg
        reply = self.progress(metric='w300', target=5.5)
        values = {point['date']: point['value'] for point in reply['points']}
        self.assertEqual(values['2026-03-31'], 5.0)
        self.assertEqual(reply['current'], 5.09)

    def test_best_wkg_needs_the_confirmed_weight_but_best_watts_does_not(self):
        self.best_power_ride(date(2026, 6, 1), 346)
        self.rider.performance_data_confirmed = False
        self.rider.save(update_fields=['performance_data_confirmed'])
        reply = self.progress(metric='w300', target=5.5)
        self.assertEqual((reply['status'], reply['reason'], reply['current']), ('too_little_data', 'unconfirmed', None))
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(metric='p300', target=400)['current'], 346)

    def test_best_power_goal_is_reached_by_a_ride_before_the_target_date(self):
        self.best_power_ride(date(2026, 6, 3), 1210, seconds=5)
        self.assertEqual(self.progress(metric='p5', target=1200, target_date=date(2026, 6, 5))['status'], 'reached')
        PerformanceGoal.objects.all().delete()
        self.assertEqual(self.progress(metric='p5', target=1200, target_date=date(2026, 6, 2))['status'], 'missed')

    def test_best_power_limits_depend_on_the_duration(self):
        self.assertIsNone(goals.validate('p5', 1500, date(2026, 9, 1), TODAY))
        self.assertIsNotNone(goals.validate('p1200', 1500, date(2026, 9, 1), TODAY))
        self.assertIn('W/kg', goals.validate('w60', 25, date(2026, 9, 1), TODAY))


class GoalAccessTests(TestCase):
    """The API: the rider and active coaches read and change the goal; stale edits are refused."""

    def setUp(self):
        User = get_user_model()
        self.rider = Athlete.objects.create(user=User.objects.create_user('ann'), name='Ann',
                                            health_data_consent_at=timezone.now())
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Coach', role='coach')
        self.outsider = Athlete.objects.create(user=User.objects.create_user('other'), name='Other', role='coach')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        self.rider_client, self.coach_client, self.outsider_client = Client(), Client(), Client()
        self.rider_client.force_login(self.rider.user)
        self.coach_client.force_login(self.coach.user)
        self.outsider_client.force_login(self.outsider.user)
        self.target_date = (timezone.now() + timedelta(days=90)).date().isoformat()

    def coach_url(self):
        return f'/api/coach/athletes/{self.rider.id}/goal/'

    def put(self, client, url, revision=None, **fields):
        body = {'metric': 'ftp', 'target': 280, 'target_date': self.target_date, 'revision': revision, **fields}
        return client.put(url, body, content_type='application/json')

    def test_rider_sets_and_reads_their_goal(self):
        self.assertIsNone(self.rider_client.get('/api/goal/').json()['goal'])
        reply = self.put(self.rider_client, '/api/goal/')
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(reply.json()['goal']['target'], 280)
        self.assertEqual(reply.json()['goal']['set_by'], 'you')
        self.assertIn('status', self.rider_client.get('/api/goal/').json())

    def test_active_coach_sets_it_and_the_rider_sees_who_did(self):
        reply = self.put(self.coach_client, self.coach_url(), metric='cp', target=300)
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(reply.json()['goal']['set_by'], 'you')
        mine = self.rider_client.get('/api/goal/').json()
        self.assertEqual((mine['goal']['metric'], mine['goal']['set_by']), ('cp', 'coach'))
        self.assertEqual(self.coach_client.get(self.coach_url()).json()['goal']['set_by'], 'you')

    def test_only_an_active_coach_sees_or_changes_it(self):
        self.put(self.rider_client, '/api/goal/')
        self.assertEqual(self.outsider_client.get(self.coach_url()).status_code, 404)
        self.assertEqual(self.put(self.outsider_client, self.coach_url()).status_code, 404)
        self.assertEqual(self.rider_client.get(self.coach_url()).status_code, 403)   # not a coach account
        self.link.status = 'ended'
        self.link.save(update_fields=['status'])
        self.assertEqual(self.coach_client.get(self.coach_url()).status_code, 404)
        revision = self.rider_client.get('/api/goal/').json()['goal']['revision']
        self.assertEqual(self.coach_client.delete(f'{self.coach_url()}?revision={revision}').status_code, 404)
        self.assertTrue(PerformanceGoal.objects.filter(athlete=self.rider).exists())

    def test_a_stale_edit_is_refused(self):
        first = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.assertEqual(self.put(self.coach_client, self.coach_url(), revision=first, target=290).status_code, 200)
        stale = self.put(self.rider_client, '/api/goal/', revision=first, target=300)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()['state']['goal']['target'], 290)
        # Setting a new goal over one the form didn't know about is refused too.
        self.assertEqual(self.put(self.rider_client, '/api/goal/', revision=None).status_code, 409)
        self.assertEqual(self.rider_client.delete(f'/api/goal/?revision={first}').status_code, 409)
        self.assertEqual(PerformanceGoal.objects.get(athlete=self.rider).target, 290)

    def test_remove_with_the_current_revision(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        reply = self.rider_client.delete(f'/api/goal/?revision={revision}')
        self.assertEqual(reply.status_code, 200)
        self.assertIsNone(reply.json()['goal'])
        self.assertFalse(PerformanceGoal.objects.exists())

    def test_invalid_goals_are_refused(self):
        past = (timezone.now() - timedelta(days=2)).date().isoformat()
        self.assertEqual(self.put(self.rider_client, '/api/goal/', target_date=past).status_code, 400)
        far = (timezone.now() + timedelta(days=800)).date().isoformat()
        self.assertEqual(self.put(self.rider_client, '/api/goal/', target_date=far).status_code, 400)
        self.assertEqual(self.put(self.rider_client, '/api/goal/', metric='wkg', target=25).status_code, 400)
        self.assertEqual(self.put(self.rider_client, '/api/goal/', metric='vo2').status_code, 400)
        self.assertFalse(PerformanceGoal.objects.exists())

    def test_goal_goes_with_the_account_export(self):
        self.put(self.rider_client, '/api/goal/')
        import json
        from training.services.account_export import download_account_data
        data = json.loads(download_account_data(self.rider).content)
        self.assertEqual(data['performance_goal'][0]['target'], 280)


class PastGoalTests(GoalAccessTests):
    """A removed or replaced goal is kept as it stood; the rider sees and deletes it, an active coach sees it with
    the rider's training data consent, and only the current goal is the goal."""

    history = '/api/goal/history/'

    def coach_history(self):
        return f'/api/coach/athletes/{self.rider.id}/goal/history/'

    def test_removing_a_goal_keeps_it_in_the_past_goals(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        [past] = self.rider_client.get(self.history).json()['goals']
        self.assertEqual((past['metric'], past['target'], past['target_date']), ('ftp', 280, self.target_date))
        self.assertEqual((past['closing'], past['closed_by'], past['set_by']), ('removed', 'you', 'you'))
        # No FTP history yet: closed before its date with too little data to judge.
        self.assertEqual((past['outcome'], past['closed_early'], past['last_value']), ('too_little_data', True, None))
        self.assertIsNone(self.rider_client.get('/api/goal/').json()['goal'])

    def test_a_changed_target_or_date_closes_the_old_goal_but_a_resave_does_not(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        revision = self.put(self.rider_client, '/api/goal/', revision=revision).json()['goal']['revision']
        self.assertFalse(PastGoal.objects.exists())
        self.put(self.coach_client, self.coach_url(), revision=revision, target=300)
        [past] = self.rider_client.get(self.history).json()['goals']
        self.assertEqual((past['target'], past['closing'], past['closed_by']), (280, 'replaced', 'coach'))
        self.assertEqual(PerformanceGoal.objects.get(athlete=self.rider).target, 300)

    def test_a_refused_change_keeps_nothing(self):
        first = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.put(self.coach_client, self.coach_url(), revision=first, target=290)
        self.put(self.rider_client, '/api/goal/', revision=first, target=300)
        self.rider_client.delete(f'/api/goal/?revision={first}')
        self.assertEqual(PastGoal.objects.count(), 1)   # only the coach's replacement of the first goal

    def test_outcome_and_last_value_as_it_stood_when_closed(self):
        self.rider.performance_data_confirmed = True
        self.rider.save(update_fields=['performance_data_confirmed'])
        AthleteSetting.objects.create(athlete=self.rider, field='ftp', value=285, effective_at=timezone.now())
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        [past] = self.rider_client.get(self.history).json()['goals']
        self.assertEqual((past['outcome'], past['closed_early'], past['last_value']), ('reached', False, 285))

    def test_closed_early_while_judged(self):
        past = PastGoal(athlete=self.rider, metric='ftp', target=280, target_date=date(2026, 9, 30), set_at=NOW,
                        closed_at=NOW, closed_on=TODAY, closing='removed', outcome='behind', closed_early=True, last_value=260)
        row = goals.past_goal_row(past, self.coach)
        self.assertEqual((row['closed_early'], row['outcome'], row['set_by'], row['closed_by']), (True, 'behind', None, None))

    def test_a_goal_removed_after_its_date_without_consent_was_not_closed_early(self):
        self.put(self.rider_client, '/api/goal/')
        PerformanceGoal.objects.filter(athlete=self.rider).update(target_date=TODAY.replace(year=2020))
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        revision = self.rider_client.get('/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        [past] = self.rider_client.get(self.history).json()['goals']
        self.assertEqual((past['outcome'], past['closed_early']), ('too_little_data', False))

    def test_closed_on_is_the_riders_local_date_then(self):
        self.rider.timezone = 'America/Los_Angeles'
        self.rider.save(update_fields=['timezone'])
        goal = PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=280, target_date=date(2026, 9, 30))
        past = goals.close(goal, self.rider, 'removed', datetime(2026, 6, 16, 3, tzinfo=dt_timezone.utc))
        self.rider.timezone = 'Asia/Tokyo'
        self.rider.save(update_fields=['timezone'])
        self.assertEqual(goals.past_goal_row(past, self.rider)['closed_on'], '2026-06-15')

    def test_rider_deletes_a_past_goal_and_nobody_else_can(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        past_id = PastGoal.objects.get().pk
        self.assertEqual(self.coach_client.delete(f'{self.history}{past_id}/').status_code, 404)
        self.assertEqual(self.coach_client.delete(f'{self.coach_history()}{past_id}/').status_code, 404)
        self.assertEqual(self.rider_client.delete(f'{self.history}{past_id}/').status_code, 204)
        self.assertEqual(self.rider_client.get(self.history).json()['goals'], [])

    def test_active_coach_sees_them_only_with_consent(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        [past] = self.coach_client.get(self.coach_history()).json()['goals']
        self.assertEqual((past['set_by'], past['closed_by']), ('athlete', 'athlete'))
        self.assertEqual(self.outsider_client.get(self.coach_history()).status_code, 404)
        self.assertEqual(self.rider_client.get(self.coach_history()).status_code, 403)
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.coach_client.get(self.coach_history()).json(), {'goals': None, 'reason': 'no_consent'})
        self.assertEqual(len(self.rider_client.get(self.history).json()['goals']), 1)
        self.link.status = 'ended'
        self.link.save(update_fields=['status'])
        self.assertEqual(self.coach_client.get(self.coach_history()).status_code, 404)

    def test_past_goals_go_with_the_account_export_and_deletion(self):
        revision = self.put(self.rider_client, '/api/goal/').json()['goal']['revision']
        self.rider_client.delete(f'/api/goal/?revision={revision}')
        import json
        from training.services.account_export import download_account_data
        data = json.loads(download_account_data(self.rider).content)
        self.assertEqual(data['past_goals'][0]['target'], 280)
        self.coach.delete()
        self.rider.delete()
        self.assertFalse(PastGoal.objects.exists())
