from django.db import models


class WeeklySummary(models.Model):
    """A rider's summary of one Monday-to-Sunday week (services/weekly_summary.py), saved when it's made so it's
    made at most once a week, and so Today shows the same summary the email gave. `content` is the week's figures
    as they stood then; `emailed` is set once the email was
    delivered to the mail backend."""
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='weekly_summaries')
    week_start = models.DateField()     # the Monday the week began, in the rider's time zone
    content = models.JSONField()
    emailed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['athlete', 'week_start'], name='unique_weekly_summary')]
