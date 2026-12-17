"""The owner's rule review page: admin accounts see every analysis rule and confirm or withdraw a confirmation, saved
with who and when; the screens' "working estimate" flag follows it, and a changed value clears it."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from training.models import Athlete, RuleConfirmation
from training.services import analysis_rules as rules

URL = '/api/admin/rules/'


def confirm_url(rule):
    return f'{URL}{rule}/confirmation/'


class RuleReviewTests(TestCase):
    def login(self, role):
        user = get_user_model().objects.create_user(f'{role}-user', email=f'{role}@example.test')
        Athlete.objects.create(user=user, name=f'The {role}', role=role)
        self.client.force_login(user)
        return user

    def rules(self):
        return {rule['key']: rule for rule in self.client.get(URL).json()['rules']}

    def test_riders_and_coaches_cannot_see_or_confirm(self):
        for role in ('athlete', 'coach'):
            self.login(role)
            self.assertEqual(self.client.get(URL).status_code, 403)
            fingerprint = rules.fingerprint('ramp_band')
            self.assertEqual(self.client.post(confirm_url('ramp_band'), {'fingerprint': fingerprint},
                                              content_type='application/json').status_code, 403)
            self.assertEqual(self.client.delete(confirm_url('ramp_band'), {'id': 1},
                                                content_type='application/json').status_code, 403)
        self.assertFalse(RuleConfirmation.objects.exists())

    def test_every_rule_is_listed_with_its_values_and_none_confirmed(self):
        self.login('admin')
        listed = self.rules()
        self.assertEqual(list(listed), list(rules.RULE_VALUES))
        ramp = listed['ramp_band']
        self.assertEqual(ramp['values'], [{'name': 'RAMP_BAND_LOW', 'value': '3'}, {'name': 'RAMP_BAND_HIGH', 'value': '7'}])
        self.assertEqual(ramp['fingerprint'], rules.fingerprint('ramp_band'))
        self.assertFalse(any(rule['confirmed'] or rule['confirmation'] for rule in listed.values()))

    def test_confirming_saves_who_and_when_and_the_screens_drop_working_estimate(self):
        user = self.login('admin')
        reply = self.client.post(confirm_url('power_profile'), {'fingerprint': rules.fingerprint('power_profile')},
                                 content_type='application/json')
        self.assertEqual(reply.status_code, 200)
        self.assertIs(reply.json()['confirmed'], True)
        saved = RuleConfirmation.objects.get()
        self.assertEqual((saved.rule, saved.confirmed_by, saved.fingerprint),
                         ('power_profile', user, rules.fingerprint('power_profile')))
        listed = self.rules()['power_profile']
        self.assertEqual(listed['confirmation']['by'], 'The admin')
        self.assertTrue(listed['confirmation']['at'])
        self.assertIs(listed['confirmation']['current'], True)
        profile = self.client.get('/api/performance/power-profile/').json()
        self.assertIs(profile['rule_confirmed'], True)
        self.assertIs(profile['limiter_rule']['confirmed'], False)

    def test_withdrawing_brings_working_estimate_back(self):
        self.login('admin')
        self.client.post(confirm_url('limiter_sessions'), {'fingerprint': rules.fingerprint('limiter_sessions')},
                         content_type='application/json')
        self.assertIs(rules.confirmed('limiter_sessions'), True)
        shown = self.rules()['limiter_sessions']['confirmation']['id']
        reply = self.client.delete(confirm_url('limiter_sessions'), {'id': shown},
                                   content_type='application/json')
        self.assertEqual(reply.status_code, 200)
        self.assertIsNone(reply.json()['confirmation'])
        self.assertIs(rules.confirmed('limiter_sessions'), False)
        self.assertFalse(RuleConfirmation.objects.exists())

    def test_a_changed_value_clears_the_confirmation_until_confirmed_again(self):
        self.login('admin')
        self.client.post(confirm_url('ramp_band'), {'fingerprint': rules.fingerprint('ramp_band')},
                         content_type='application/json')
        stale = rules.fingerprint('ramp_band')
        with patch.object(rules, 'RAMP_BAND_HIGH', 8):
            self.assertIs(rules.confirmed('ramp_band'), False)
            listed = self.rules()['ramp_band']
            self.assertIs(listed['confirmed'], False)
            self.assertIs(listed['confirmation']['current'], False)
            self.assertEqual(listed['values'][1], {'name': 'RAMP_BAND_HIGH', 'value': '8'})
            # Confirming with the values the page showed before the change is refused.
            refused = self.client.post(confirm_url('ramp_band'), {'fingerprint': stale}, content_type='application/json')
            self.assertEqual(refused.status_code, 409)
            self.client.post(confirm_url('ramp_band'), {'fingerprint': listed['fingerprint']},
                             content_type='application/json')
            self.assertIs(rules.confirmed('ramp_band'), True)
        self.assertEqual(RuleConfirmation.objects.count(), 1)

    def test_a_stale_page_cannot_withdraw_a_newer_confirmation(self):
        self.login('admin')
        confirm = lambda: self.client.post(confirm_url('ramp_band'), {'fingerprint': rules.fingerprint('ramp_band')},
                                           content_type='application/json').json()['confirmation']['id']
        stale = confirm()
        newer = confirm()   # confirmed again, even in the same millisecond: a new row with its own id
        self.assertNotEqual(stale, newer)
        for body in ({'id': stale}, {}, {'id': str(newer)}, ['not', 'an', 'object']):
            refused = self.client.delete(confirm_url('ramp_band'), body, content_type='application/json')
            self.assertEqual(refused.status_code, 409, body)
        self.assertIs(rules.confirmed('ramp_band'), True)
        self.assertEqual(self.client.post(confirm_url('ramp_band'), ['x'], content_type='application/json').status_code,
                         409)
        self.assertEqual(self.client.delete(confirm_url('ramp_band'), {'id': newer},
                                            content_type='application/json').status_code, 200)

    def test_a_confirmation_of_changed_values_can_be_withdrawn(self):
        self.login('admin')
        self.client.post(confirm_url('ramp_band'), {'fingerprint': rules.fingerprint('ramp_band')},
                         content_type='application/json')
        with patch.object(rules, 'RAMP_BAND_HIGH', 8):
            shown = self.rules()['ramp_band']['confirmation']['id']
            self.assertEqual(self.client.delete(confirm_url('ramp_band'), {'id': shown},
                                                content_type='application/json').status_code, 200)
        # Putting the old values back doesn't bring a withdrawn confirmation back.
        self.assertIs(rules.confirmed('ramp_band'), False)

    def test_an_unknown_rule_is_not_found(self):
        self.login('admin')
        self.assertEqual(self.client.post(confirm_url('nope'), {'fingerprint': 'x'},
                                          content_type='application/json').status_code, 404)

    def test_a_deleted_confirmer_leaves_the_confirmation_without_a_name(self):
        user = self.login('admin')
        self.client.post(confirm_url('rpe_drift'), {'fingerprint': rules.fingerprint('rpe_drift')},
                         content_type='application/json')
        other = get_user_model().objects.create_user('second-admin')
        Athlete.objects.create(user=other, name='Second', role='admin')
        user.delete()
        self.client.force_login(other)
        listed = self.rules()['rpe_drift']
        self.assertIs(listed['confirmed'], True)
        self.assertEqual(listed['confirmation']['by'], '')
