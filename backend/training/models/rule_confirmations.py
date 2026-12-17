"""The owner's confirmations of the analysis rules (services/analysis_rules.py)."""
from django.conf import settings
from django.db import models


class RuleConfirmation(models.Model):
    """The owner confirmed one analysis rule at the values it had then. It counts only while `fingerprint` matches the
    rule's current values (analysis_rules.fingerprint), so changing a value in code clears it until the owner confirms
    again. Withdrawing a confirmation deletes the row."""
    rule = models.CharField(max_length=64, unique=True)   # a key of analysis_rules.RULE_VALUES
    fingerprint = models.CharField(max_length=64)          # sha256 of the values confirmed
    confirmed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    confirmed_at = models.DateTimeField()
