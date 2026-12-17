from django.db import models


class FollowUpReview(models.Model):
    """A coach marking one item in their follow-up queue (services/coach_follow_up.py) as reviewed.
    Only the mark is kept: the check-in or workout it points to is untouched. The link ties it to
    one coach and one athlete, so each coach keeps their own marks, and they go with the link.
    `key` names the item, e.g. 'missed:412' or 'check_in:sleep:2026-12-10'; reopening deletes the row."""
    link = models.ForeignKey('CoachAthlete', on_delete=models.CASCADE, related_name='follow_up_reviews')
    key = models.CharField(max_length=64)
    reviewed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['link', 'key'], name='unique_follow_up_review')]
