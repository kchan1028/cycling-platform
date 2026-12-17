from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from training.models import Athlete, JobRun
from training.services import scheduler

HOUR = timedelta(hours=1)
NOON = datetime(2026, 12, 16, 12, 0, tzinfo=dt_timezone.utc)


def run(job, started_at, outcome=JobRun.SUCCEEDED, **fields):
    return JobRun.objects.create(job=job, started_at=started_at, slot=scheduler.JOBS[job].slot(started_at),
                                 finished_at=started_at, outcome=outcome, **fields)


class ScheduleTests(TestCase):
    def test_slots_follow_the_schedule(self):
        at = datetime(2026, 12, 16, 14, 7, 30, tzinfo=dt_timezone.utc)
        self.assertEqual(scheduler.JOBS['analyse_new_rides'].slot(at), at.replace(minute=5, second=0))
        self.assertEqual(scheduler.JOBS['send_workout_reminders'].slot(at), at.replace(minute=0, second=0))
        coach = scheduler.JOBS['send_coach_email']
        self.assertEqual(coach.slot(at), at.replace(hour=13, minute=0, second=0))
        self.assertEqual(coach.slot(at.replace(hour=12)), at.replace(day=15, hour=13, minute=0, second=0))
        self.assertEqual(coach.describe(), 'Daily at 13:00 UTC')

    def test_every_job_sends_for_real(self):
        for job in scheduler.JOBS.values():
            self.assertIn('--execute', job.args)

    def test_due_once_per_slot(self):
        self.assertTrue(scheduler.is_due('send_goal_notices', NOON))   # never run
        run('send_goal_notices', NOON - timedelta(hours=20))          # yesterday 16:00, after the 15:00 slot
        self.assertFalse(scheduler.is_due('send_goal_notices', NOON))
        self.assertTrue(scheduler.is_due('send_goal_notices', NOON + timedelta(hours=3)))


@override_settings(OWNER_EMAIL='owner@example.test', EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
                   MESSAGE_PUSH_PUBLIC_KEY='', FRONTEND_URL='https://app.test')
class TickTests(TestCase):
    def tick(self, now, side_effect=None):
        with patch('training.services.scheduler.call_command', side_effect=side_effect) as command, \
                patch('training.services.scheduler.timezone.now', return_value=now):
            ran = scheduler.tick(now)
        return ran, command

    def test_runs_every_due_job_with_its_flags_and_records_it(self):
        ran, command = self.tick(NOON)
        enabled = [name for name, job in scheduler.JOBS.items() if job.is_enabled()]
        self.assertEqual(ran, enabled)
        self.assertNotIn('send_message_push', ran)   # off until Web Push keys are set
        self.assertIn(('send_coach_email', '--execute'), [call.args for call in command.call_args_list])
        self.assertEqual(JobRun.objects.filter(outcome=JobRun.SUCCEEDED).count(), len(enabled))
        # Nothing is due again within the same slots.
        ran, _ = self.tick(NOON + timedelta(minutes=1))
        self.assertEqual(ran, [])
        ran, _ = self.tick(NOON + timedelta(minutes=5))
        self.assertEqual(ran, ['analyse_new_rides'])

    def test_records_output_and_failure_and_emails_owner_once_per_incident(self):
        def fail(command, *args, stdout=None, stderr=None):
            stdout.write('Sent 3 of 4')
            if command == 'send_weekly_summaries':
                raise CommandError('1 weekly summary email(s) failed')
        self.tick(NOON, fail)
        failed = JobRun.objects.get(job='send_weekly_summaries')
        self.assertEqual(failed.outcome, JobRun.FAILED)
        self.assertEqual(failed.output, 'Sent 3 of 4')
        self.assertIn('1 weekly summary email(s) failed', failed.error)
        self.assertTrue(failed.alerted)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, ['owner@example.test'])
        self.assertIn('send_weekly_summaries failed', mail.outbox[0].subject)
        # Failing again in the same incident sends nothing more; a success ends it, the next failure emails.
        with patch.object(scheduler, 'JOBS', {'send_weekly_summaries': scheduler.JOBS['send_weekly_summaries']}):
            self.tick(NOON + timedelta(hours=1), fail)
            self.assertEqual(len(mail.outbox), 1)
            self.tick(NOON + timedelta(hours=2))
            self.tick(NOON + timedelta(hours=3), fail)
        self.assertEqual(len(mail.outbox), 2)

    def test_a_missed_run_is_recorded_reported_once_and_caught_up(self):
        run('send_workout_reminders', NOON - timedelta(hours=3))
        later = NOON + timedelta(minutes=20)
        with patch.object(scheduler, 'JOBS', {'send_workout_reminders': scheduler.JOBS['send_workout_reminders']}):
            self.assertIsNotNone(scheduler.missed_slot('send_workout_reminders', later))
            ran, _ = self.tick(later)
            self.assertEqual(ran, ['send_workout_reminders'])   # caught up once, not once per missed slot
            missed = JobRun.objects.get(outcome=JobRun.MISSED)
            self.assertEqual(missed.started_at, NOON)
            self.assertEqual(len(mail.outbox), 1)
            self.assertIn('missed a run', mail.outbox[0].subject)
            self.assertIsNone(scheduler.missed_slot('send_workout_reminders', later))

    def test_never_run_is_not_missed(self):
        self.assertIsNone(scheduler.missed_slot('send_goal_notices', NOON))

    def test_two_processes_never_run_a_job_at_once(self):
        JobRun.objects.create(job='analyse_new_rides', started_at=NOON - timedelta(minutes=7),
                              slot=NOON - timedelta(minutes=10), heartbeat_at=NOON - timedelta(minutes=1))
        with patch('training.services.scheduler.call_command') as command:
            self.assertIsNone(scheduler.run_job('analyse_new_rides', NOON))
        command.assert_not_called()

    def test_a_slot_runs_once_even_after_its_run_finished(self):
        with patch('training.services.scheduler.call_command') as command:
            self.assertIsNotNone(scheduler.run_job('send_goal_notices', NOON))
            self.assertIsNone(scheduler.run_job('send_goal_notices', NOON + timedelta(minutes=1)))
        self.assertEqual(command.call_count, 1)

    def test_a_running_job_with_a_heartbeat_is_left_alone(self):
        JobRun.objects.create(job='send_goal_notices', started_at=NOON - timedelta(hours=3),
                              slot=NOON - timedelta(hours=21), heartbeat_at=NOON - timedelta(minutes=1))
        scheduler.close_stale_runs(NOON)
        self.assertTrue(JobRun.objects.filter(outcome=JobRun.RUNNING).exists())

    def test_a_miss_behind_a_long_job_is_still_recorded(self):
        run('send_workout_reminders', NOON - HOUR)
        clock = [NOON]

        def slow(command, *args, **kwargs):
            if command == 'send_weekly_summaries':
                clock[0] += timedelta(minutes=30)
        jobs = {name: scheduler.JOBS[name] for name in ('send_weekly_summaries', 'send_workout_reminders')}
        with patch.object(scheduler, 'JOBS', jobs), \
                patch('training.services.scheduler.call_command', side_effect=slow), \
                patch('training.services.scheduler.timezone.now', side_effect=lambda: clock[0]):
            self.assertEqual(scheduler.tick(), ['send_weekly_summaries', 'send_workout_reminders'])
        missed = JobRun.objects.get(outcome=JobRun.MISSED)
        self.assertEqual((missed.job, missed.slot), ('send_workout_reminders', NOON))

    def test_a_cut_off_run_is_closed_as_failed(self):
        # Cut off at 10:00, so the 11:00 slot was missed and the 12:00 one runs; one incident, one email.
        JobRun.objects.create(job='send_workout_reminders', started_at=NOON - timedelta(hours=2),
                              slot=NOON - timedelta(hours=2), heartbeat_at=NOON - timedelta(hours=2))
        self.tick(NOON)
        runs = JobRun.objects.filter(job='send_workout_reminders')
        self.assertEqual(sorted(runs.values_list('outcome', flat=True)),
                         [JobRun.FAILED, JobRun.MISSED, JobRun.SUCCEEDED])
        self.assertEqual(len(mail.outbox), 1)

    def test_a_stop_request_starts_no_more_jobs(self):
        with patch('training.services.scheduler.call_command') as command:
            self.assertEqual(scheduler.tick(NOON, stopping=lambda: command.call_count >= 1), ['analyse_new_rides'])

    def test_a_run_closed_as_cut_off_keeps_its_failure(self):
        def closed_meanwhile(command, *args, **kwargs):
            JobRun.objects.filter(job=command).update(outcome=JobRun.FAILED, error='cut off')
        with patch('training.services.scheduler.call_command', side_effect=closed_meanwhile):
            scheduler.run_job('send_goal_notices', NOON)
        self.assertEqual(JobRun.objects.get().error, 'cut off')

    def test_old_runs_are_pruned(self):
        run('send_goal_notices', NOON - timedelta(days=31))
        self.tick(NOON)
        self.assertFalse(JobRun.objects.filter(started_at__lt=NOON - timedelta(days=30)).exists())

    @override_settings(OWNER_EMAIL='')
    def test_without_an_owner_address_nothing_is_sent(self):
        self.tick(NOON, CommandError('boom'))
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(JobRun.objects.filter(alerted=True).exists())

    def test_once_command_runs_a_pass(self):
        with patch('training.services.scheduler.call_command') as command:
            call_command('run_scheduler', '--once')
        self.assertTrue(command.called)


@override_settings(MESSAGE_PUSH_PUBLIC_KEY='')
class StatusPageTests(TestCase):
    def login(self, role):
        user = get_user_model().objects.create_user(f'{role}-user', email=f'{role}@example.test')
        Athlete.objects.create(user=user, name=role, role=role)
        self.client.force_login(user)

    def test_admin_sees_last_success_failure_and_overdue(self):
        self.login('admin')
        now = datetime.now(dt_timezone.utc)
        run('send_goal_notices', now - timedelta(days=3))
        run('send_goal_notices', now - timedelta(days=2), JobRun.FAILED, error='SMTPException: down')
        response = self.client.get('/api/admin/jobs/')
        self.assertEqual(response.status_code, 200)
        jobs = {job['name']: job for job in response.json()['jobs']}
        goal = jobs['send_goal_notices']
        self.assertTrue(goal['overdue'])
        self.assertEqual(goal['last_failure']['error'], 'SMTPException: down')
        self.assertIsNotNone(goal['last_success'])
        self.assertEqual(goal['command'], 'send_goal_notices --execute')
        self.assertTrue(jobs['send_coach_email']['never_run'])
        self.assertFalse(jobs['send_message_push']['enabled'])
        self.assertEqual(len(response.json()['runs']), 2)
        filtered = self.client.get('/api/admin/jobs/?outcome=failed').json()['runs']
        self.assertEqual([r['outcome'] for r in filtered], ['failed'])

    def test_a_cut_off_run_shows_as_stopped_and_overdue(self):
        self.login('admin')
        now = datetime.now(dt_timezone.utc)
        JobRun.objects.create(job='send_goal_notices', started_at=now - timedelta(minutes=20),
                              slot=scheduler.JOBS['send_goal_notices'].slot(now),
                              heartbeat_at=now - timedelta(minutes=19))
        goal = {job['name']: job for job in self.client.get('/api/admin/jobs/').json()['jobs']}['send_goal_notices']
        self.assertTrue(goal['cut_off'])
        self.assertFalse(goal['running'])
        self.assertTrue(goal['overdue'])

    def test_riders_and_coaches_cannot_see_it(self):
        for role in ('athlete', 'coach'):
            self.login(role)
            self.assertEqual(self.client.get('/api/admin/jobs/').status_code, 403)
