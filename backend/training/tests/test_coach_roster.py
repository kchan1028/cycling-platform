"""Coach roster: each active athlete's week (completed, missed, planned,
drafts) and the coach sessions the athlete changed after publishing."""
from datetime import date, datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from training.models import Athlete, CoachAthlete, Workout

MONDAY = date(2026, 12, 7)


class CoachRosterTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.coach_user = User.objects.create_user('coach', password='pw-12345678')
        self.coach = Athlete.objects.create(user=self.coach_user, name='Coach', role='coach')
        self.ath = Athlete.objects.create(user=User.objects.create_user('a', password='pw-12345678'), name='Ann')
        self.pending = Athlete.objects.create(user=User.objects.create_user('p', password='pw-12345678'), name='Pat')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.ath, status='active')
        CoachAthlete.objects.create(coach=self.coach, athlete=self.pending, status='pending')
        self.client = Client(); self.client.force_login(self.coach_user)

    def workout(self, offset, **kw):
        kw.setdefault('name', 'Endurance'); kw.setdefault('workout_type', 'Endurance'); kw.setdefault('duration_minutes', 60)
        return Workout.objects.create(athlete=self.ath, scheduled_date=MONDAY + timedelta(days=offset), **kw)

    def roster(self, today=MONDAY + timedelta(days=3)):
        with patch('training.views.coach.timezone.localdate', return_value=today):
            return self.client.get('/api/coach/roster/', {'start': MONDAY.isoformat()}).json()

    def test_roster_shows_only_active_athletes_and_their_week(self):
        self.workout(0, status='completed')
        self.workout(1)                       # before "today" (Thu), not done: missed
        self.workout(5)                       # still to come
        self.workout(9)                       # next week: left out
        data = self.roster()
        self.assertEqual([a['athlete']['name'] for a in data['athletes']], ['Ann'])
        self.assertEqual(data['athletes'][0]['totals'],
                         {'completed': 1, 'missed': 1, 'planned': 1, 'drafts': 0, 'changed': 0})

    def test_athlete_changes_to_a_published_coach_session_show(self):
        w = self.workout(4, name='Threshold', is_draft=True, assigned_by=self.coach)
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        Workout.objects.filter(pk=w.pk).update(scheduled_date=MONDAY + timedelta(days=6), duration_minutes=45)
        session = next(s for s in self.roster()['athletes'][0]['sessions'] if s['id'] == w.id)
        self.assertTrue(session['from_coach'])
        self.assertEqual(session['changes'], ['moved from Fri 11 Dec', '60 → 45 min'])

    def test_an_athlete_cannot_hide_their_changes_or_claim_a_coach_session(self):
        w = self.workout(4, name='Threshold', is_draft=True, assigned_by=self.coach)
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        snapshot = Workout.objects.get(pk=w.pk).assigned_snapshot
        rider = Client(); rider.force_login(self.ath.user)
        # Shorten the session and try to rewrite the snapshot to match, so the coach sees no change.
        response = rider.patch(f'/api/workouts/{w.pk}/', {'duration_minutes': 45, 'assigned_by': None,
                                                           'assigned_snapshot': {**snapshot, 'duration_minutes': 45}},
                               content_type='application/json')
        self.assertEqual(response.status_code, 200, response.content)
        own = rider.post('/api/workouts/', {'name': 'My ride', 'workout_type': 'Endurance', 'duration_minutes': 60,
                                            'scheduled_date': (MONDAY + timedelta(days=2)).isoformat(),
                                            'assigned_by': self.coach.id}, content_type='application/json').json()
        sessions = {s['id']: s for s in self.roster()['athletes'][0]['sessions']}
        self.assertEqual((sessions[w.id]['from_coach'], sessions[w.id]['changes']), (True, ['60 → 45 min']))
        self.assertFalse(sessions[own['id']]['from_coach'])

    def test_unchanged_and_own_sessions_show_no_changes(self):
        w = self.workout(4, is_draft=True, assigned_by=self.coach)
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        own = self.workout(2, name='My ride')
        sessions = {s['id']: s for s in self.roster()['athletes'][0]['sessions']}
        self.assertEqual((sessions[w.id]['changes'], sessions[own.id]['from_coach']), ([], False))

    def test_another_coachs_drafts_are_not_shown_published_or_removed(self):
        other = Athlete.objects.create(user=get_user_model().objects.create_user('coach-b', password='pw-12345678'),
                                       name='Coach B', role='coach')
        CoachAthlete.objects.create(coach=other, athlete=self.ath, status='active')
        theirs = self.workout(5, name='B draft', is_draft=True, assigned_by=other)
        mine = self.workout(4, name='A draft', is_draft=True, assigned_by=self.coach)
        # A draft from before assigned_by existed: every coach sees it, so publishing may include it.
        legacy = self.workout(3, name='Old draft', is_draft=True)
        sessions = {s['id'] for s in self.roster()['athletes'][0]['sessions']}
        self.assertEqual((mine.id in sessions, theirs.id in sessions), (True, False))
        listed = {w['id'] for w in self.client.get(f'/api/coach/athletes/{self.ath.id}/workouts/').json()['workouts']}
        self.assertEqual((mine.id in listed, legacy.id in listed, theirs.id in listed), (True, True, False))
        self.assertEqual(self.client.delete(f'/api/coach/athletes/{self.ath.id}/workouts/{theirs.id}/').status_code, 404)
        published = self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/').json()
        self.assertEqual([w['id'] for w in published], [legacy.id, mine.id])
        theirs.refresh_from_db()
        self.assertEqual((theirs.is_draft, theirs.assigned_by_id), (True, other.id))

    def test_drafts_are_counted_as_drafts(self):
        self.workout(5, is_draft=True, assigned_by=self.coach)
        self.assertEqual(self.roster()['athletes'][0]['totals']['drafts'], 1)

    def test_only_coaches_and_valid_dates(self):
        athlete_client = Client(); athlete_client.force_login(self.ath.user)
        self.assertEqual(athlete_client.get('/api/coach/roster/').status_code, 403)
        self.assertEqual(self.client.get('/api/coach/roster/', {'start': 'nope'}).status_code, 400)
        self.assertEqual(self.client.get('/api/coach/roster/', {'start': '9999-12-31'}).status_code, 400)

    def test_publishing_again_keeps_the_original_baseline(self):
        w = self.workout(4, is_draft=True, assigned_by=self.coach)
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        Workout.objects.filter(pk=w.pk).update(duration_minutes=30)       # athlete edits
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')   # no drafts left: no new baseline
        w.refresh_from_db()
        self.assertEqual(w.assigned_snapshot['duration_minutes'], 60)

    def test_session_moved_to_another_week_shows_as_changed_in_its_original_week(self):
        w = self.workout(6, is_draft=True, assigned_by=self.coach)            # Sunday
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        Workout.objects.filter(pk=w.pk).update(scheduled_date=MONDAY + timedelta(days=7))   # to next Monday
        ann = self.roster()['athletes'][0]
        session = next(s for s in ann['sessions'] if s['id'] == w.id)
        self.assertEqual((session['status'], session['changes']), ('moved_out', ['moved from Sun 13 Dec']))
        self.assertEqual(ann['totals'], {'completed': 0, 'missed': 0, 'planned': 0, 'drafts': 0, 'changed': 1})

    def test_older_drafts_without_an_assigning_coach_are_tracked_once_published(self):
        w = self.workout(4, is_draft=True)                                   # assigned_by not recorded yet
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        Workout.objects.filter(pk=w.pk).update(duration_minutes=40)
        session = next(s for s in self.roster()['athletes'][0]['sessions'] if s['id'] == w.id)
        self.assertEqual(session['changes'], ['60 → 40 min'])

    def test_intensity_type_and_notes_edits_show(self):
        w = self.workout(4, is_draft=True, assigned_by=self.coach, notes='3x10 at threshold')
        self.client.post(f'/api/coach/athletes/{self.ath.id}/publish-drafts/')
        Workout.objects.filter(pk=w.pk).update(workout_type='Recovery', target_intensity=0.5, notes='easy spin')
        session = next(s for s in self.roster()['athletes'][0]['sessions'] if s['id'] == w.id)
        self.assertEqual(session['changes'], ['type changed from Endurance', 'intensity changed', 'steps or notes edited'])

    def test_athletes_who_share_a_name_are_told_apart_everywhere(self):
        User = get_user_model()
        twin = Athlete.objects.create(user=User.objects.create_user('a2', email='ann.b@example.com', password='pw-12345678'), name='Ann')
        link = CoachAthlete.objects.create(coach=self.coach, athlete=twin, status='active')
        CoachAthlete.objects.filter(pk=link.pk).update(created_at=datetime(2026, 11, 2, 9, tzinfo=dt_timezone.utc))
        CoachAthlete.objects.filter(coach=self.coach, athlete=self.ath).update(created_at=datetime(2026, 10, 5, 9, tzinfo=dt_timezone.utc))
        Athlete.objects.filter(pk=self.ath.pk).update(name='ann ')             # same name, different case and spacing
        labels = {a['id']: a['label'] for a in self.client.get('/api/coach/athletes/').json()}
        self.assertEqual(labels, {self.ath.id: 'ann  (invited 5 Oct 2026)', twin.id: 'Ann (invited 2 Nov 2026)'})
        self.assertNotIn('example.com', str(labels))                               # nothing from the athlete's account
        roster = {a['athlete']['id']: a['athlete']['label'] for a in self.roster()['athletes']}
        self.assertEqual(roster, labels)
        calendar = self.client.get(f'/api/coach/athletes/{twin.id}/workouts/').json()['athlete']
        self.assertEqual(calendar['label'], 'Ann (invited 2 Nov 2026)')
        # A unique name is shown as it is, and a pending invitation never reveals more than the name.
        Athlete.objects.filter(pk=twin.pk).update(name='Bea')
        relabelled = {a['id']: a['label'] for a in self.client.get('/api/coach/athletes/').json()}
        self.assertEqual(relabelled[twin.id], 'Bea')
        self.assertEqual(set(self.client.get('/api/coach/invitations/').json()[0]), {'id', 'athlete_id', 'name'})

    def test_labels_stay_distinct_when_a_name_equals_another_label(self):
        User = get_user_model()
        make = lambda username, name: Athlete.objects.create(user=User.objects.create_user(username, password='pw-12345678'), name=name)
        a, b = make('x1', 'Sam'), make('x2', 'Sam')                                # same name, invited the same day
        for athlete in (a, b):
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        day = CoachAthlete.objects.get(athlete=a).created_at.strftime('%-d %b %Y')
        c = make('x3', f'Sam (invited {day})')                                   # a name equal to their label
        d = make('x4', f'Sam (invited {day}) #{a.id}')                           # and one equal to a's first fallback
        for athlete in (c, d):
            CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        labels = [row['label'] for row in self.client.get('/api/coach/athletes/').json()]
        self.assertEqual(len({' '.join(l.split()).casefold() for l in labels}), len(labels), labels)

    def test_names_spelled_with_different_unicode_still_count_as_the_same(self):
        User = get_user_model()
        pairs = [('Jos\u00e9', 'Jose\u0301'),             # é as one character, and e + accent
                 ('\u0390', '\u03aa\u0301')]              # ΐ, and Ϊ + accent: equal only once normalized after case folding
        for n, (first, second) in enumerate(pairs):
            for m, name in enumerate((first, second)):
                athlete = Athlete.objects.create(user=User.objects.create_user(f'u{n}{m}', password='pw-12345678'), name=name)
                CoachAthlete.objects.create(coach=self.coach, athlete=athlete, status='active')
        labels = {row['name']: row['label'] for row in self.client.get('/api/coach/athletes/').json() if row['name'] not in ('Ann',)}
        self.assertEqual(len(labels), 4)
        self.assertTrue(all('invited' in label for label in labels.values()), labels)
