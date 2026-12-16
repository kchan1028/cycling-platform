"""Goal progress notices: once per change (reached, fallen from on track to behind, a month left), to the opted-in
rider and active coaches, by the channels chosen in Profile, Notifications; never without training data consent
or about a goal changed or removed since."""
import json
from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from training.models import (Athlete, CoachAthlete, GoalNotice, GoalWatch, MessagePushDelivery, MessagePushSubscription,
                             PerformanceGoal)
from training.services import goal_notices

PUSH = dict(MESSAGE_PUSH_PUBLIC_KEY='public', MESSAGE_PUSH_PRIVATE_KEY='private',
            MESSAGE_PUSH_SUBJECT='mailto:push@example.test')


def person(name, role='athlete', **fields):
    user = get_user_model().objects.create_user(name, email=f'{name}@example.test')
    return Athlete.objects.create(user=user, name=name.title(), role=role, timezone='UTC',
                                  email_verified_at=timezone.now(), **fields)


@override_settings(FRONTEND_URL='https://app.test', **PUSH)
class GoalNoticeTests(TestCase):
    def setUp(self):
        self.now = timezone.now()
        self.today = self.now.date()
        self.rider = person('rider', goal_notice_email=True, health_data_consent_at=self.now)
        self.goal = PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=280,
                                                   target_date=self.today + timedelta(days=120), set_by=self.rider)
        self.status, self.current = 'on_track', 262

    def progress(self, goal, viewer, now):
        return {'status': self.status, 'current': self.current}

    def run_job(self, now=None):
        with patch('training.services.goals.progress', side_effect=self.progress):
            return goal_notices.send(self.goal.pk, now or self.now)

    def subscribe(self, athlete):
        return MessagePushSubscription.objects.create(
            athlete=athlete, endpoint=f'https://fcm.googleapis.com/fcm/send/{athlete.pk}',
            fingerprint=f'goal-{athlete.pk}', p256dh='key', auth='auth')

    def test_a_fall_behind_is_sent_once_with_the_value_target_and_link(self):
        self.status = 'behind'
        self.assertEqual(self.run_job(), 0, 'a goal first seen behind has not fallen behind')
        self.status = 'on_track'
        self.run_job()
        self.status = 'behind'
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(self.run_job(), 0, 'a rerun sends nothing twice')
        message, = mail.outbox
        self.assertEqual(message.subject, 'Goal behind | SurgeIQ Lab')
        self.assertIn(f"Your FTP goal has fallen behind: 262 W now, target 280 W by "
                      f"{self.goal.target_date.day} {self.goal.target_date:%b %Y}.", message.body)
        self.assertIn('https://app.test/performance/analysis#goal', message.body)
        self.assertIn('https://app.test/profile#notifications', message.body)
        self.status = 'on_track'
        self.run_job()
        self.status = 'behind'
        self.assertEqual(self.run_job(), 1, 'a second fall is a new change')

    def test_reached_once_and_a_changed_goal_starts_again(self):
        self.status = 'reached'
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(mail.outbox[0].subject, 'Goal reached | SurgeIQ Lab')
        self.goal.target = 300
        self.goal.save()
        self.status = 'behind'
        self.assertEqual(self.run_job(), 0)
        self.assertEqual(GoalWatch.objects.get(goal=self.goal).status, 'behind')

    def test_a_month_left_only_when_the_goal_was_set_before_the_last_month(self):
        self.goal.target_date = self.today + timedelta(days=30)
        self.goal.save()
        self.assertEqual(self.run_job(), 0, 'set with a month left')
        PerformanceGoal.objects.filter(pk=self.goal.pk).update(updated_at=self.now - timedelta(days=60))
        self.goal.refresh_from_db()
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(self.run_job(), 0)
        self.assertIn('Your FTP goal has a month left: 262 W now', mail.outbox[0].body)

    def test_a_month_left_is_not_sent_late_after_runs_were_missed(self):
        self.goal.target_date = self.today + timedelta(days=5)
        self.goal.save()
        PerformanceGoal.objects.filter(pk=self.goal.pk).update(updated_at=self.now - timedelta(days=60))
        self.goal.refresh_from_db()
        self.assertEqual(self.run_job(), 0)
        self.assertTrue(GoalWatch.objects.get(goal=self.goal).month_left)

    def test_nothing_without_consent_or_opt_in_and_all_emails_off_keeps_browser_alerts(self):
        self.status = 'reached'
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
        self.assertEqual(self.run_job(), 0)
        self.assertFalse(GoalWatch.objects.exists())
        Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=self.now, goal_notice_email=False)
        self.assertEqual(self.run_job(), 0)
        self.status = 'on_track'
        self.run_job()
        Athlete.objects.filter(pk=self.rider.pk).update(goal_notice_email=True, goal_notice_push=True, all_emails_off=True)
        self.subscribe(self.rider)
        self.status = 'behind'
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(mail.outbox, [])
        self.assertEqual(MessagePushDelivery.objects.get().kind, 'goal')

    def test_only_an_active_coach_who_opted_in_is_told(self):
        coach = person('coach', role='coach', coach_goal_email=True)
        pending = person('pending', role='coach', coach_goal_email=True)
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        CoachAthlete.objects.create(coach=pending, athlete=self.rider, status='pending')
        Athlete.objects.filter(pk=self.rider.pk).update(goal_notice_email=False)
        self.status = 'reached'
        self.assertEqual(self.run_job(), 1)
        message, = mail.outbox
        self.assertEqual(message.to, ['coach@example.test'])
        self.assertIn("Rider's FTP goal is reached: 262 W now, target 280 W", message.body)
        self.assertIn(f'https://app.test/coaching/{self.rider.pk}#goal', message.body)

    def test_an_email_is_not_sent_once_consent_or_the_coach_link_is_gone_before_it_goes_out(self):
        coach = person('coach', role='coach', coach_goal_email=True)
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.status = 'reached'
        claim = goal_notices._claim

        def claim_then_change(goal_id, now):
            result = claim(goal_id, now)
            link.delete()
            return result
        with patch.object(goal_notices, '_claim', side_effect=claim_then_change):
            self.assertEqual(self.run_job(), 1, 'only the email that went out counts')
        self.assertEqual([message.to for message in mail.outbox], [['rider@example.test']])
        self.status = 'on_track'
        self.run_job()
        self.status = 'behind'

        def claim_then_withdraw(goal_id, now):
            result = claim(goal_id, now)
            Athlete.objects.filter(pk=self.rider.pk).update(health_data_consent_at=None)
            return result
        with patch.object(goal_notices, '_claim', side_effect=claim_then_withdraw):
            self.assertEqual(self.run_job(), 0)
        self.assertEqual(len(mail.outbox), 1)

    def test_a_coach_gets_no_email_once_the_riders_account_is_deactivated(self):
        coach = person('coach', role='coach', coach_goal_email=True)
        CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        self.status = 'reached'
        claim = goal_notices._claim

        def claim_then_deactivate(goal_id, now):
            result = claim(goal_id, now)
            type(self.rider.user).objects.filter(pk=self.rider.user_id).update(is_active=False)
            return result
        with patch.object(goal_notices, '_claim', side_effect=claim_then_deactivate):
            self.run_job()
        self.assertEqual(mail.outbox, [])

    def test_a_queued_browser_alert_is_dropped_once_the_goal_changes_or_the_coach_leaves(self):
        coach = person('coach', role='coach', coach_goal_push=True)
        link = CoachAthlete.objects.create(coach=coach, athlete=self.rider, status='active')
        Athlete.objects.filter(pk=self.rider.pk).update(goal_notice_email=False, goal_notice_push=True)
        self.subscribe(self.rider)
        self.subscribe(coach)
        self.status = 'reached'
        self.run_job()
        self.rider.refresh_from_db()
        rider_notice = GoalNotice.objects.get(recipient=self.rider)
        coach_notice = GoalNotice.objects.get(recipient=coach)
        with patch('training.services.goals.progress', side_effect=self.progress):
            payload = json.loads(goal_notices.push_payload(rider_notice, self.rider, self.now))
            self.assertEqual(payload['url'], '/performance/analysis#goal')
            self.assertEqual(payload['title'], 'Goal reached')
            self.assertIsNone(goal_notices.push_payload(rider_notice, coach, self.now), 'only to its recipient')
            self.assertEqual(json.loads(goal_notices.push_payload(coach_notice, coach, self.now))['url'],
                             f'/coaching/{self.rider.pk}#goal')
            link.delete()
            self.assertIsNone(goal_notices.push_payload(coach_notice, coach, self.now))
            self.status = 'on_track'
            self.assertIsNone(goal_notices.push_payload(rider_notice, self.rider, self.now), 'no longer true')
            self.status = 'reached'
            self.goal.target = 290
            self.goal.save()
            fresh = GoalNotice.objects.get(pk=rider_notice.pk)
            self.assertIsNone(goal_notices.push_payload(fresh, self.rider, self.now), 'goal changed since')
        self.goal.delete()
        self.assertFalse(MessagePushDelivery.objects.exists(), 'a removed goal takes its alerts with it')

    def test_the_command_is_a_dry_run_unless_executed(self):
        self.status = 'reached'
        out = StringIO()
        with patch('training.services.goals.progress', side_effect=self.progress):
            call_command('send_goal_notices', stdout=out)
            self.assertIn('1 goal notices due (dry run)', out.getvalue())
            self.assertFalse(GoalWatch.objects.exists())
            call_command('send_goal_notices', '--execute', stdout=out)
            call_command('send_goal_notices', '--execute', stdout=out)
        self.assertEqual(len(mail.outbox), 1)


class GoalNoticeSwitchTests(TestCase):
    def test_riders_get_their_own_switches_and_coaches_also_get_their_athletes(self):
        rider, coach = person('rider'), person('coach', role='coach')
        client = APIClient()
        client.force_authenticate(rider.user)
        reply = client.patch('/api/notifications/', {'goal_email': True}, format='json').json()
        self.assertEqual((reply['goal_email'], reply['goal_push']), (True, False))
        self.assertNotIn('athlete_goal_email', reply)
        self.assertEqual(client.patch('/api/notifications/', {'athlete_goal_push': True}, format='json').status_code, 400)
        client.force_authenticate(coach.user)
        reply = client.patch('/api/notifications/', {'athlete_goal_email': True, 'athlete_goal_push': True},
                             format='json').json()
        self.assertEqual((reply['athlete_goal_email'], reply['athlete_goal_push'], reply['goal_email']), (True, True, False))
