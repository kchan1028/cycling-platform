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



class PastGoal(models.Model):
    """A goal the rider or an active coach replaced or removed, kept as it stood when it closed: its target and date,
    the last value recorded then and the outcome (services/goals.py:close). Only the rider and an active coach with
    the rider's training data consent see it; the rider can delete it. Nothing reads it to plan or notify."""
    # How it stood when it closed. on_track and behind were always closed early; too_little_data may be either.
    OUTCOMES = (('reached', 'Reached'), ('missed', 'Missed'), ('on_track', 'Closed early, on track'),
                ('behind', 'Closed early, behind'), ('too_little_data', 'Too little data to judge'))
    CLOSINGS = (('replaced', 'Replaced by a new goal'), ('removed', 'Removed'))
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='past_goals')
    metric = models.CharField(max_length=5, choices=PerformanceGoal.METRICS)
    target = models.FloatField()
    target_date = models.DateField()
    set_by = models.ForeignKey('Athlete', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    set_at = models.DateTimeField()     # the goal's last save before it closed
    closed_at = models.DateTimeField()
    closed_on = models.DateField()      # closed_at's date in the rider's time zone then, which the outcome was judged on
    closed_by = models.ForeignKey('Athlete', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    closing = models.CharField(max_length=8, choices=CLOSINGS)
    outcome = models.CharField(max_length=16, choices=OUTCOMES)
    closed_early = models.BooleanField(default=False)   # not reached and closed on or before the target date
    last_value = models.FloatField(null=True, blank=True)   # the rider's value on the day it closed, if known

    class Meta:
        ordering = ['-closed_at', '-id']


class GoalWatch(models.Model):
    """What the goal progress job (services/goal_notices.py) last saw of a goal, so each change is noticed once:
    the goal's revision then, its status, and whether the month-left mark has been noticed for that revision."""
    goal = models.OneToOneField(PerformanceGoal, on_delete=models.CASCADE, related_name='watch')
    revision = models.CharField(max_length=16)
    status = models.CharField(max_length=16)
    month_left = models.BooleanField(default=False)


class GoalNotice(models.Model):
    """One change in a goal for one recipient (the rider or an active coach), claimed once by email and once for
    the recipient's browsers. Kept only while a browser alert may still be waiting (a few days)."""
    EVENTS = [('reached', 'Goal reached'), ('behind', 'Goal behind'), ('month_left', 'A month left')]
    goal = models.ForeignKey(PerformanceGoal, on_delete=models.CASCADE, related_name='notices')
    recipient = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='+')
    revision = models.CharField(max_length=16)   # the goal's revision when the change was seen
    event = models.CharField(max_length=10, choices=EVENTS)
    created_at = models.DateTimeField(auto_now_add=True)
    email_claimed = models.BooleanField(default=False)
    push_queued = models.BooleanField(default=False)


class CoachExplanation(models.Model):
    """An active coach's short note to the athlete on their goal ('goal': why the target was chosen) or their power
    profile limiter ('limiter': what the limiter sessions are for). One of each per athlete; any active coach may
    write or clear it. The rider and their active coaches see it. The goal note is removed with the goal."""
    TOPICS = (('goal', 'Goal'), ('limiter', 'Limiter'))
    MAX_LENGTH = 500
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='coach_explanations')
    topic = models.CharField(max_length=7, choices=TOPICS)
    body = models.CharField(max_length=MAX_LENGTH)
    # The coach who wrote it last (null once that account is deleted).
    written_by = models.ForeignKey('Athlete', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['athlete', 'topic'], name='coach_explanation_topic')]
