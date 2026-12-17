"""A coach's short note on the athlete's goal or power profile limiter: only an active coach writes it, the rider and
their active coaches see it with who wrote it and when, stale saves are refused, and the goal note goes with the goal."""
import json
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone

from training.models import Athlete, CoachAthlete, CoachExplanation, PerformanceGoal
from training.services import goals
from training.services.account_export import download_account_data


class CoachExplanationTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.rider = Athlete.objects.create(user=User.objects.create_user('ann'), name='Ann',
                                            health_data_consent_at=timezone.now())
        self.coach = Athlete.objects.create(user=User.objects.create_user('coach'), name='Cora', role='coach')
        self.second = Athlete.objects.create(user=User.objects.create_user('second'), name='Sam', role='coach')
        self.outsider = Athlete.objects.create(user=User.objects.create_user('other'), name='Other', role='coach')
        self.link = CoachAthlete.objects.create(coach=self.coach, athlete=self.rider, status='active')
        CoachAthlete.objects.create(coach=self.second, athlete=self.rider, status='active')
        self.clients = {}
        for name, athlete in (('rider', self.rider), ('coach', self.coach), ('second', self.second), ('outsider', self.outsider)):
            self.clients[name] = Client()
            self.clients[name].force_login(athlete.user)
        PerformanceGoal.objects.create(athlete=self.rider, metric='ftp', target=280,
                                       target_date=(timezone.now() + timedelta(days=90)).date(), set_by=self.rider)

    def save(self, who, topic, body, expected=None, goal_revision='current'):
        if goal_revision == 'current':
            goal = PerformanceGoal.objects.filter(athlete=self.rider).first()
            goal_revision = goals.revision(goal) if goal else None
        return self.clients[who].put(f'/api/coach/athletes/{self.rider.id}/notes/{topic}/',
                                     {'body': body, 'expected_updated_at': expected, 'goal_revision': goal_revision},
                                     content_type='application/json')

    def test_rider_and_other_coaches_see_the_goal_note_with_who_wrote_it(self):
        reply = self.save('coach', 'goal', '  Chosen for the June hill climb.  ')
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(reply.json()['note']['body'], 'Chosen for the June hill climb.')
        self.assertTrue(reply.json()['note']['by_you'])
        mine = self.clients['rider'].get('/api/goal/').json()['note']
        self.assertEqual((mine['body'], mine['by'], mine['by_you']), ('Chosen for the June hill climb.', 'Cora', False))
        self.assertTrue(mine['updated_at'])
        other = self.clients['second'].get(f'/api/coach/athletes/{self.rider.id}/goal/').json()['note']
        self.assertEqual((other['by'], other['by_you']), ('Cora', False))

    def test_the_limiter_note_shows_on_the_power_profile(self):
        self.assertEqual(self.save('coach', 'limiter', 'The 5-minute sessions build your weak spot.').status_code, 200)
        mine = self.clients['rider'].get('/api/performance/power-profile/').json()['limiter_note']
        self.assertEqual((mine['body'], mine['by']), ('The 5-minute sessions build your weak spot.', 'Cora'))
        theirs = self.clients['second'].get(f'/api/coach/athletes/{self.rider.id}/power-profile/').json()['limiter_note']
        self.assertEqual(theirs['by'], 'Cora')

    def test_only_an_active_coach_writes_it(self):
        self.assertEqual(self.save('rider', 'goal', 'Mine').status_code, 403)
        self.assertEqual(self.save('outsider', 'goal', 'Theirs').status_code, 404)
        self.link.status = 'ended'
        self.link.save(update_fields=['status'])
        self.assertEqual(self.save('coach', 'goal', 'Late').status_code, 404)
        self.assertEqual(self.save('second', 'other', 'Unknown').status_code, 404)
        self.assertFalse(CoachExplanation.objects.exists())

    def test_the_limiter_note_needs_training_data_consent(self):
        self.rider.health_data_consent_at = None
        self.rider.save(update_fields=['health_data_consent_at'])
        self.assertEqual(self.save('coach', 'limiter', 'Sessions').status_code, 403)
        self.assertEqual(self.save('coach', 'goal', 'Still fine').status_code, 200)

    def test_too_long_is_refused(self):
        self.assertEqual(self.save('coach', 'goal', 'x' * (CoachExplanation.MAX_LENGTH + 1)).status_code, 400)

    def test_a_stale_save_is_refused_and_blank_clears_it(self):
        first = self.save('coach', 'goal', 'First').json()['note']['updated_at']
        self.assertEqual(self.save('second', 'goal', 'Second', expected=first).status_code, 200)
        stale = self.save('coach', 'goal', 'Overwrite', expected=first)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()['note']['body'], 'Second')
        self.assertEqual(self.save('coach', 'goal', 'New over unseen').status_code, 409)
        latest = stale.json()['note']['updated_at']
        self.assertIsNone(self.save('coach', 'goal', '', expected=latest).json()['note'])
        self.assertFalse(CoachExplanation.objects.exists())

    def test_the_goal_note_needs_a_goal_and_goes_with_it(self):
        self.save('coach', 'goal', 'Why')
        self.save('coach', 'limiter', 'What for')
        revision = self.clients['rider'].get('/api/goal/').json()['goal']['revision']
        self.assertEqual(self.clients['rider'].delete(f'/api/goal/?revision={revision}').status_code, 200)
        self.assertEqual(list(CoachExplanation.objects.values_list('topic', flat=True)), ['limiter'])
        self.assertEqual(self.save('coach', 'goal', 'No goal now').status_code, 409)

    def test_changing_the_goal_clears_its_note_but_saving_it_unchanged_keeps_it(self):
        self.save('coach', 'goal', 'Why')
        goal = PerformanceGoal.objects.get(athlete=self.rider)
        body = {'metric': 'ftp', 'target': 280, 'target_date': goal.target_date.isoformat(), 'revision': goals.revision(goal)}
        reply = self.clients['rider'].put('/api/goal/', body, content_type='application/json')
        self.assertEqual(reply.json()['note']['body'], 'Why')
        body = {**body, 'metric': 'p5', 'target': 900, 'revision': reply.json()['goal']['revision']}
        reply = self.clients['rider'].put('/api/goal/', body, content_type='application/json')
        self.assertEqual(reply.status_code, 200)
        self.assertIsNone(reply.json()['note'])
        self.assertFalse(CoachExplanation.objects.filter(topic='goal').exists())

    def test_a_goal_note_is_not_saved_onto_a_goal_set_since(self):
        old = goals.revision(PerformanceGoal.objects.get(athlete=self.rider))
        goal = PerformanceGoal.objects.get(athlete=self.rider)
        goal.target = 300
        goal.save()
        self.assertEqual(self.save('coach', 'goal', 'For the old goal', goal_revision=old).status_code, 409)
        self.assertEqual(self.save('coach', 'goal', 'No revision', goal_revision=None).status_code, 409)
        self.assertFalse(CoachExplanation.objects.exists())
        self.assertEqual(self.save('coach', 'goal', 'For this goal').status_code, 200)

    def test_notes_go_with_the_account_export(self):
        self.save('coach', 'goal', 'Why')
        data = json.loads(download_account_data(self.rider).content)
        self.assertEqual(data['coach_notes_on_goal_and_limiter'][0]['body'], 'Why')
        self.assertEqual(data['coach_notes_on_goal_and_limiter'][0]['coach'], 'Cora')
