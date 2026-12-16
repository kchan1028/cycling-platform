"""A rider's measurable goal: an FTP, W/kg or critical power to reach by a date (services/goals.py)."""
from django.db import models


class PerformanceGoal(models.Model):
    """The rider's one goal. The rider or an active coach sets it; only they see it. Progress toward it is
    worked out on each request from the rider's saved FTP, weight and efforts, never stored here."""
    METRICS = (('ftp', 'FTP'), ('wkg', 'W/kg'), ('cp', 'Critical power'))
    athlete = models.OneToOneField('Athlete', on_delete=models.CASCADE, related_name='performance_goal')
    metric = models.CharField(max_length=3, choices=METRICS)
    target = models.FloatField()        # watts for FTP and CP, W/kg for W/kg
    target_date = models.DateField()
    # Who set it last: the rider or one of their coaches (null once that account is deleted).
    set_by = models.ForeignKey('Athlete', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
