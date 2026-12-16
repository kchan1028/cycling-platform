"""The rider's bikes and the parts on them, whose wear is counted from the rides on each bike."""
from django.db import models
from django.db.models import Q


class Bike(models.Model):
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='bikes')
    name = models.CharField(max_length=80)
    # The Strava gear this bike is (rides recorded with that gear count for it); blank when not linked.
    strava_gear_id = models.CharField(max_length=32, blank=True, default='')
    # Rides with no bike chosen and no linked Strava gear count for the default bike.
    is_default = models.BooleanField(default=False)
    retired = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['athlete'], condition=Q(is_default=True), name='one_default_bike'),
            models.UniqueConstraint(fields=['athlete', 'strava_gear_id'], condition=~Q(strava_gear_id=''),
                                    name='one_bike_per_strava_gear'),
        ]


class BikePart(models.Model):
    KINDS = [('chain', 'Chain'), ('cassette', 'Cassette'), ('chainring', 'Chainring'), ('front_tyre', 'Front tyre'),
             ('rear_tyre', 'Rear tyre'), ('brake_pads', 'Brake pads'), ('other', 'Other')]
    bike = models.ForeignKey(Bike, on_delete=models.CASCADE, related_name='parts')
    kind = models.CharField(max_length=16, choices=KINDS)
    name = models.CharField(max_length=80, blank=True, default='')
    installed_on = models.DateField()
    removed_on = models.DateField(null=True, blank=True)   # set when replaced; the part's history stays
    limit_km = models.FloatField(null=True, blank=True)
    limit_hours = models.FloatField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class BikeServiceNotice(models.Model):
    """Keeps one email claim and one browser queue claim per fitted part, metric and limit."""
    METRICS = [('km', 'Distance'), ('hours', 'Hours')]
    part = models.ForeignKey(BikePart, on_delete=models.CASCADE)
    metric = models.CharField(max_length=5, choices=METRICS)
    limit = models.FloatField()
    email_claimed = models.BooleanField(default=False)
    push_queued = models.BooleanField(default=False)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['part', 'metric', 'limit'], name='one_service_notice_per_limit')]
