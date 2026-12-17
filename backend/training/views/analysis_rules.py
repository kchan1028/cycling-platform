"""Admin-only review of the analysis rules (services/analysis_rules.py): each rule's values and whether the owner has
confirmed them, and confirming or withdrawing a confirmation."""
import json

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import RuleConfirmation
from training.services import analysis_rules as rules

ADMIN_ONLY = 'Only admin accounts can review the analysis rules.'


def _admin(request):
    athlete = current_athlete(request)
    return athlete if athlete and athlete.role == 'admin' else None


def _who(user):
    """The confirming account's athlete name, or its email; empty once the account is deleted."""
    if not user:
        return ''
    athlete = getattr(user, 'athlete', None)
    return (athlete.name if athlete else '') or user.email or user.get_username()


def _rule(key, confirmation):
    """A rule as the page shows it. A confirmation of values that have since changed is still listed, with
    'current' false, so the page can say it needs confirming again."""
    fingerprint = rules.fingerprint(key)
    current = bool(confirmation and confirmation.fingerprint == fingerprint)
    return {
        'key': key,
        'values': [{'name': name, 'value': json.dumps(value)} for name, value in rules.values(key).items()],
        'fingerprint': fingerprint,
        'confirmed': current,
        'confirmation': confirmation and {
            'by': _who(confirmation.confirmed_by),
            'at': confirmation.confirmed_at,
            'current': current,
        },
    }


@api_view(['GET'])
def analysis_rules_view(request):
    if not _admin(request):
        return Response({'detail': ADMIN_ONLY}, status=403)
    confirmations = {row.rule: row for row in RuleConfirmation.objects.select_related('confirmed_by__athlete')}
    return Response({'rules': [_rule(key, confirmations.get(key)) for key in rules.RULE_VALUES]})


@api_view(['POST', 'DELETE'])
def rule_confirmation_view(request, rule):
    """POST confirms the rule at the values the page showed (`fingerprint`); DELETE withdraws the confirmation the
    page showed (`confirmed_at`), so a page loaded before someone confirmed again can't withdraw that newer one."""
    if not _admin(request):
        return Response({'detail': ADMIN_ONLY}, status=403)
    if rule not in rules.RULE_VALUES:
        return Response({'detail': 'No such rule.'}, status=404)
    if request.method == 'DELETE':
        try:
            shown = parse_datetime(str(request.data.get('confirmed_at') or ''))
        except ValueError:   # well formed but not a real date
            shown = None
        # One conditional delete, so a confirmation saved since the page loaded is never removed.
        deleted, _ = RuleConfirmation.objects.filter(rule=rule, confirmed_at=shown).delete() if shown else (0, None)
        if not deleted and RuleConfirmation.objects.filter(rule=rule).exists():
            return Response({'detail': 'This rule was confirmed again since the page loaded. Reload to see it.'},
                            status=409)
        return Response(_rule(rule, None))
    if request.data.get('fingerprint') != rules.fingerprint(rule):
        return Response({'detail': "This rule's values have changed since the page loaded. Reload to see them."},
                        status=409)
    now = timezone.now()
    # Whole milliseconds, as the reply gives it, so a withdrawal can name this confirmation exactly.
    now = now.replace(microsecond=now.microsecond // 1000 * 1000)
    confirmation, _ = RuleConfirmation.objects.update_or_create(
        rule=rule, defaults={'fingerprint': rules.fingerprint(rule), 'confirmed_by': request.user, 'confirmed_at': now})
    return Response(_rule(rule, confirmation))
