"""Climbs found on a rider's outdoor rides and each ride's effort on them (services/climbs.py)."""
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver


class Climb(models.Model):
    """One climb a rider has ridden, known by where it starts and ends (rounded to 5 decimal places, about 1 m).
    Efforts on later rides that start and end near the same points count for the same climb."""
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='climbs')
    start_lat = models.FloatField()
    start_lng = models.FloatField()
    end_lat = models.FloatField()
    end_lng = models.FloatField()
    distance_m = models.FloatField()
    gain_m = models.FloatField()
    avg_grade = models.FloatField()   # percent
    created_at = models.DateTimeField(auto_now_add=True)


class ClimbEffort(models.Model):
    """One ride's time up a climb. start_seconds and end_seconds are elapsed seconds on the ride's timeline."""
    climb = models.ForeignKey(Climb, on_delete=models.CASCADE, related_name='efforts')
    activity = models.ForeignKey('Activity', on_delete=models.CASCADE, related_name='climb_efforts')
    start_seconds = models.FloatField()
    end_seconds = models.FloatField()
    seconds = models.FloatField()
    avg_power = models.FloatField(null=True, blank=True)       # only from measured power over the climb
    watts_per_kg = models.FloatField(null=True, blank=True)    # needs the rider's weight on the ride's day
    vam = models.FloatField()                                  # metres climbed per hour
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['climb', 'activity', 'start_seconds'], name='unique_climb_effort')]


@receiver(post_delete, sender=ClimbEffort)
def remove_unridden_climb(sender, instance, **kwargs):
    """A climb no ride reaches any more (the ride was deleted, re-scanned or removed with the rider's training
    data) goes too, so its start and end positions aren't kept."""
    Climb.objects.filter(pk=instance.climb_id, efforts__isnull=True).delete()
