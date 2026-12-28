"""What the rider says about an out-and-back drag test; the passes themselves are in the ride's best_efforts."""
from django.db import models

DEFAULT_CRR = 0.005
DEFAULT_BIKE_KG = 9.0


class DragTest(models.Model):
    """The position or equipment used on each out-and-back pair of a ride, and the bike they were ridden on. Deleted with
    the ride, so withdrawing training data consent or deleting the account removes it too."""
    activity = models.OneToOneField('Activity', on_delete=models.CASCADE, related_name='drag_test')
    bike_kg = models.FloatField(default=DEFAULT_BIKE_KG)   # bike, kit and bottles
    crr = models.FloatField(default=DEFAULT_CRR)           # rolling resistance of the tyres
    # [{'start_seconds', 'end_seconds', 'name'}]: one for each named pair, by when it was ridden, so a name stays with its
    # pair when the ride is analysed again and the pair starts a second or two apart.
    setups = models.JSONField(default=list)
    updated_at = models.DateTimeField(auto_now=True)
