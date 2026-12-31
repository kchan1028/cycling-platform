"""Every scheduled job killed partway and run again: the rest of its work still gets done and no email goes out twice.

A kill is simulated with an exception that isn't an Exception, so, as with a real one, no error handling in the job
runs and the open transaction is rolled back. What was committed before it stays."""
from datetime import timedelta
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.mail import send_mail
from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from training.models import (Activity, Athlete, Bike, BikePart, CoachAthlete, CoachNote, InviteRequest,
                             MessagePushDelivery, MessagePushSubscription, PerformanceGoal, QueuedStravaRide,
                             WeeklySummary, Workout)
from training.services import analysis_queue
from training.services.scheduler import JOBS

NOW = timezone.now().replace(year=2026, month=12, day=20, hour=20, minute=0)   # a Sunday, 20:00 UTC
PUSH = dict(MESSAGE_PUSH_PUBLIC_KEY='public', MESSAGE_PUSH_PRIVATE_KEY='private',
            MESSAGE_PUSH_SUBJECT='mailto:push@example.test')


class Killed(BaseException):
    pass


def person(name, **fields):
    user = get_user_model().objects.create_user(name, email=f'{name}@example.test')
    return Athlete.objects.create(user=user, name=name, timezone='UTC', email_verified_at=NOW, **fields)


@override_settings(FRONTEND_URL='https://app.test')
class KilledJobTests(TestCase):
    covered = {'send_workout_reminders', 'send_weekly_summaries', 'send_coach_email', 'send_bike_service_reminders',
               'send_goal_notices', 'send_message_push', 'analyse_new_rides', 'purge_inactive_accounts'}

    def setUp(self):
        cache.clear()

    def test_every_scheduled_job_is_covered_here(self):
        self.assertEqual(set(JOBS), self.covered)

    def run_job(self, command, now=NOW):
        with patch('django.utils.timezone.now', return_value=now):
            call_command(command, '--execute', stdout=StringIO(), stderr=StringIO())

    def check_emails(self, command, module, make):
        """Kills the job as the first of two people is emailed, just before and just after the email goes out, then runs
        it again. The first may miss an email that never left; the second always gets theirs; nobody gets two."""
        for moment in ('before', 'after'):
            with self.subTest(killed=moment):
                mail.outbox.clear()
                people = [make(f'{name}-{moment}') for name in ('first', 'second')]

                def killed(*args, **kwargs):
                    if moment == 'after':
                        send_mail(*args, **kwargs)
                    raise Killed

                with patch(f'training.services.{module}.send_mail', killed), self.assertRaises(Killed):
                    self.run_job(command)
                self.run_job(command)
                self.run_job(command)
                sent = [message.to[0] for message in mail.outbox]
                first, second = (sent.count(who.user.email) for who in people)
                self.assertEqual((first, second), (1 if moment == 'after' else 0, 1))

    def test_workout_reminders(self):
        def make(name):
            rider = person(name, workout_reminder_evening=True, workout_reminder_email=True)
            Workout.objects.create(athlete=rider, scheduled_date=NOW.date() + timedelta(days=1), name='VO2',
                                   workout_type='VO2max', duration_minutes=60, target_intensity=.95)
            return rider
        self.check_emails('send_workout_reminders', 'workout_reminders', make)

    def test_weekly_summaries(self):
        self.check_emails('send_weekly_summaries', 'weekly_summary',
                          lambda name: person(name, health_data_consent_at=NOW, weekly_summary_email=True))
        self.assertEqual(WeeklySummary.objects.count(), 4, 'each rider has their summary in the app either way')

    def test_coach_digests(self):
        def make(name):
            coach, rider = person(name, role='coach'), Athlete.objects.create(name='Rider', timezone='UTC')
            CoachAthlete.objects.create(coach=coach, athlete=rider, status='active')
            Workout.objects.create(athlete=rider, scheduled_date=NOW.date() - timedelta(days=1), name='VO2',
                                   workout_type='Intervals', duration_minutes=60, target_intensity=.95)
            return coach
        self.check_emails('send_coach_email', 'coach_email', make)

    def test_coaching_message_emails(self):
        def make(name):
            rider, coach = person(name, message_daily_email=True), Athlete.objects.create(name='Coach', role='coach')
            link = CoachAthlete.objects.create(coach=coach, athlete=rider, status='active')
            note = CoachNote.objects.create(link=link, from_coach=True, body='Well ridden', client_id=uuid4())
            CoachNote.objects.filter(pk=note.pk).update(created_at=NOW - timedelta(days=1))
            return rider
        self.check_emails('send_coach_email', 'message_email', make)

    def test_bike_service_reminders(self):
        def make(name):
            rider = person(name, bike_service_email=True)
            bike = Bike.objects.create(athlete=rider, name='Road bike', is_default=True)
            BikePart.objects.create(bike=bike, kind='chain', limit_km=100, installed_on=NOW.date() - timedelta(days=10))
            Activity.objects.create(athlete=rider, sport_type='Ride', distance_km=96, duration_seconds=3600,
                                    started_at=NOW - timedelta(days=2))
            return rider
        self.check_emails('send_bike_service_reminders', 'bike_service', make)

    def test_goal_notices(self):
        def make(name):
            rider = person(name, goal_notice_email=True, health_data_consent_at=NOW)
            PerformanceGoal.objects.create(athlete=rider, metric='ftp', target=280, set_by=rider,
                                           target_date=NOW.date() + timedelta(days=120))
            return rider
        with patch('training.services.goals.progress', return_value={'status': 'reached', 'current': 281}):
            self.check_emails('send_goal_notices', 'goal_notices', make)

    @override_settings(**PUSH)
    def test_browser_alerts(self):
        rider = person('push', message_push=True)
        link = CoachAthlete.objects.create(coach=Athlete.objects.create(name='Coach', role='coach'), athlete=rider,
                                           status='active')
        for browser in ('one', 'two'):
            subscription = MessagePushSubscription.objects.create(
                athlete=rider, fingerprint=browser, endpoint=f'https://fcm.googleapis.com/fcm/send/{browser}',
                p256dh='key', auth='auth')
            row = MessagePushDelivery.objects.create(link=link, subscription=subscription, next_attempt_at=NOW)
            MessagePushDelivery.objects.filter(pk=row.pk).update(created_at=NOW)
        with patch('training.services.message_push.webpush', side_effect=[None, Killed]), self.assertRaises(Killed):
            self.run_job('send_message_push')
        self.assertEqual(MessagePushDelivery.objects.count(), 1, 'the delivered one is done, the other still queued')
        with patch('training.services.message_push.webpush') as webpush:
            self.run_job('send_message_push')
        webpush.assert_called_once()
        self.assertTrue(webpush.call_args.kwargs['subscription_info']['endpoint'].endswith('/two'))
        self.assertFalse(MessagePushDelivery.objects.exists())

    def test_queued_ride_analysis(self):
        rider = person('queue', strava_refresh_token='refresh', health_data_consent_at=NOW)
        for strava_id in (1, 2):
            Activity.objects.create(athlete=rider, source='strava', strava_id=strava_id, duration_seconds=3600,
                                    started_at=NOW - timedelta(hours=3))
            job = QueuedStravaRide.objects.create(athlete=rider, strava_id=strava_id)
            QueuedStravaRide.objects.filter(pk=job.pk).update(created_at=NOW - timedelta(hours=1),
                                                              next_attempt_at=NOW - timedelta(hours=1))
        streams = 'training.services.effort_backfill.get_activity_streams'
        with patch(streams, side_effect=Killed), self.assertRaises(Killed):
            self.run_job('analyse_new_rides')
        self.assertEqual(QueuedStravaRide.objects.count(), 2)
        with patch(streams, return_value=[]):
            self.run_job('analyse_new_rides', NOW + timedelta(minutes=5))
            self.assertEqual(list(QueuedStravaRide.objects.values_list('strava_id', flat=True)), [1],
                             'the ride it was on waits until its claim lapses')
            self.run_job('analyse_new_rides', NOW + analysis_queue.LEASE + timedelta(minutes=1))
        self.assertFalse(QueuedStravaRide.objects.exists())

    def test_retention(self):
        def inactive(name, warned):
            rider = person(name, retention_notice_sent_at=warned)
            get_user_model().objects.filter(pk=rider.user_id).update(last_login=NOW - timedelta(days=800))
            return rider
        warn = [inactive(name, None) for name in ('warn-one', 'warn-two')]
        gone = [inactive(name, NOW - timedelta(days=40)) for name in ('gone-one', 'gone-two')]
        request = InviteRequest.objects.create(email='old@example.test')
        InviteRequest.objects.filter(pk=request.pk).update(created_at=NOW - timedelta(days=91))
        command = 'training.management.commands.purge_inactive_accounts'
        with patch(f'{command}.deauthorize', side_effect=[None, Killed]), self.assertRaises(Killed):
            self.run_job('purge_inactive_accounts')
        self.assertEqual(Athlete.objects.filter(pk__in=[rider.pk for rider in gone]).count(), 1)
        self.run_job('purge_inactive_accounts')
        self.assertEqual(sorted(Athlete.objects.values_list('pk', flat=True)), sorted(rider.pk for rider in warn))
        self.assertEqual(sorted(message.to[0] for message in mail.outbox), ['warn-one@example.test', 'warn-two@example.test'])
        self.assertFalse(InviteRequest.objects.exists())

    def test_a_deletion_warning_is_repeated_rather_than_lost(self):
        """The one email that may go out twice: an account mustn't be deleted without its warning having left."""
        rider = person('quiet')
        get_user_model().objects.filter(pk=rider.user_id).update(last_login=NOW - timedelta(days=800))
        with patch('training.management.commands.purge_inactive_accounts.send_mail', side_effect=Killed), \
                self.assertRaises(Killed):
            self.run_job('purge_inactive_accounts')
        rider.refresh_from_db()
        self.assertIsNone(rider.retention_notice_sent_at)
        self.run_job('purge_inactive_accounts')
        self.assertEqual([message.to for message in mail.outbox], [['quiet@example.test']])

    def test_a_warning_that_fails_to_send_does_not_start_the_countdown(self):
        """Not a kill, but the same promise: no account is deleted without its warning having been sent."""
        def inactive(name, warned=None):
            rider = person(name, retention_notice_sent_at=warned)
            get_user_model().objects.filter(pk=rider.user_id).update(last_login=NOW - timedelta(days=800))
            return rider
        refused, reached = inactive('refused'), inactive('reached')
        due = inactive('due', NOW - timedelta(days=40))
        no_address = inactive('no-address')
        get_user_model().objects.filter(pk=no_address.user_id).update(email='')

        def flaky(subject, body, sender, to, **kwargs):
            if to == [refused.user.email]:
                raise OSError('mail server down')
            return send_mail(subject, body, sender, to, **kwargs)

        with patch('training.management.commands.purge_inactive_accounts.send_mail', flaky):
            for day in (0, 31):   # still failing a month later: the account stays
                with self.assertRaisesMessage(CommandError, '2 deletion warning(s) could not be sent'):
                    self.run_job('purge_inactive_accounts', NOW + timedelta(days=day))
        # The failure stopped neither the other warning nor the deletions that were due.
        self.assertEqual(set(Athlete.objects.values_list('pk', flat=True)), {refused.pk, no_address.pk})
        self.assertFalse(Athlete.objects.filter(pk__in=[reached.pk, due.pk]).exists())
        self.assertEqual([message.to for message in mail.outbox], [['reached@example.test']])
        # Once it gets through, the full 30 days are given.
        for day, kept in ((32, True), (61, True), (62, False)):
            with self.assertRaisesMessage(CommandError, '1 deletion warning(s)'):   # the one with no address
                self.run_job('purge_inactive_accounts', NOW + timedelta(days=day))
            self.assertEqual(Athlete.objects.filter(pk=refused.pk).exists(), kept)
        self.assertTrue(Athlete.objects.filter(pk=no_address.pk).exists())
