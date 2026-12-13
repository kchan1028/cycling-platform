"""Deleting a workout here also removes its copies on Garmin and Wahoo. Used by
the calendar and This Week, so neither path leaves a session on a device."""
from django.db import transaction

from . import garmin, wahoo


def delete_workout(workout):
    """Deletes the workout; returns (garmin_sync, wahoo_sync), each 'unchanged',
    'removed', 'failed' (queued, retried on the next status check) or
    'disconnected'. Returns None when the workout was already gone."""
    from ..models import Athlete, Workout
    with transaction.atomic():
        # Same locks as a Wahoo or Garmin send (athlete, then workout), so a send
        # running now finishes first and its new ids are the ones removed.
        Athlete.objects.select_for_update().filter(pk=workout.athlete_id).first()
        locked = Workout.objects.select_for_update().select_related('athlete').filter(pk=workout.pk).first()
        if locked is None:
            return None
        # Queued with the delete, so the Wahoo ids can't be lost.
        on_wahoo = wahoo.queue_removal(locked.athlete, locked.wahoo_plan_id, locked.wahoo_workout_id)
        garmin_sync = garmin.delete_workout(locked)
    # The rider deleted it: a rejected grant disconnects Wahoo, as any other action they take would.
    wahoo_sync = (wahoo.flush_removals(locked.athlete, only=on_wahoo, disconnect_if_refused=True)
                  if on_wahoo else 'unchanged')
    return garmin_sync, wahoo_sync
