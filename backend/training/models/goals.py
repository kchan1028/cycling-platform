"""A rider's measurable goal: an FTP, W/kg, critical power or best power for a power profile duration to reach by a
date (services/goals.py)."""
from django.db import models


class PerformanceGoal(models.Model):
    """The rider's one goal. The rider or an active coach sets it; only they see it. Progress toward it is
    worked out on each request from the rider's saved FTP, weight and efforts, never stored here."""
    # p<seconds> is the best power over that many seconds and w<seconds> the same in W/kg, from the power profile.
    METRICS = (('ftp', 'FTP'), ('wkg', 'W/kg'), ('cp', 'Critical power'),
               ('p5', 'Best 5 s power'), ('p60', 'Best 1 min power'), ('p300', 'Best 5 min power'), ('p1200', 'Best 20 min power'),
               ('w5', 'Best 5 s W/kg'), ('w60', 'Best 1 min W/kg'), ('w300', 'Best 5 min W/kg'), ('w1200', 'Best 20 min W/kg'))
    athlete = models.OneToOneField('Athlete', on_delete=models.CASCADE, related_name='performance_goal')
    metric = models.CharField(max_length=5, choices=METRICS)
    target = models.FloatField()        # watts, or W/kg for wkg and the w<seconds> metrics
    target_date = models.DateField()
    # Who set it last: the rider or one of their coaches (null once that account is deleted).
    set_by = models.ForeignKey('Athlete', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
