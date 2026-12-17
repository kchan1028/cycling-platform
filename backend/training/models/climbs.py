"""Climbs found on a rider's outdoor rides and each ride's effort on them (services/climbs.py)."""
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver

GEOMETRY = ('start_lat', 'start_lng', 'end_lat', 'end_lng', 'distance_m', 'gain_m')


class Climb(models.Model):
    """One climb a rider has ridden, known by where it starts and ends (rounded to 5 decimal places, about 1 m).
    Efforts on later rides that start and end near the same points count for the same climb. Its start, end,
    distance and gain are those of its earliest surviving effort, so they go when that ride goes."""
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
    """One ride's time up a climb. start_seconds and end_seconds are elapsed seconds on the ride's timeline;
    the positions, distance and gain are where this ride's stretch started and ended."""
    climb = models.ForeignKey(Climb, on_delete=models.CASCADE, related_name='efforts')
    activity = models.ForeignKey('Activity', on_delete=models.CASCADE, related_name='climb_efforts')
    start_seconds = models.FloatField()
    end_seconds = models.FloatField()
    seconds = models.FloatField()
    start_lat = models.FloatField()
    start_lng = models.FloatField()
    end_lat = models.FloatField()
    end_lng = models.FloatField()
    distance_m = models.FloatField()
    gain_m = models.FloatField()
    avg_power = models.FloatField(null=True, blank=True)       # only from measured power over the climb
    watts_per_kg = models.FloatField(null=True, blank=True)    # needs the rider's weight on the ride's day
    avg_hr = models.FloatField(null=True, blank=True)          # only from heart rate recorded over the climb
    heart_rate_read = models.BooleanField(default=False)       # false on efforts saved before heart rate was read
    vam = models.FloatField()                                  # metres climbed per hour
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['climb', 'activity', 'start_seconds'], name='unique_climb_effort')]


def sync_climb(climb_id):
    """Give the climb the geometry of its earliest surviving effort, or delete it when no ride reaches it."""
    first = ClimbEffort.objects.filter(climb_id=climb_id).order_by('id').values(*GEOMETRY).first()
    if first is None:
        Climb.objects.filter(pk=climb_id).delete()
    else:
        Climb.objects.filter(pk=climb_id).update(
            **first, avg_grade=round(first['gain_m'] / first['distance_m'] * 100, 1) if first['distance_m'] else 0)


@receiver(post_delete, sender=ClimbEffort)
def forget_removed_effort(sender, instance, **kwargs):
    """A deleted ride (re-scanned, deleted, or removed with the rider's training data) leaves none of its
    positions on its climbs."""
    sync_climb(instance.climb_id)
