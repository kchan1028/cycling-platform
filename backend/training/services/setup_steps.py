"""The Guides setup steps worked out on the server: set a goal, choose notifications and see your power
profile. Each ticks off from the rider's own data (a saved goal, a notification setting changed or confirmed,
a power profile with enough data to judge) and, once done, stays ticked in Athlete.setup_done."""
from django.db import transaction
from django.utils import timezone

from training.models import Athlete, PerformanceGoal
from training.services.power_profile import MIN_RIDES, WINDOW_DAYS, power_profile_shape

STEPS = ('goal', 'notifications', 'power_profile')


def mark_done(athlete, keys):
    """Adds `keys` to the rider's finished steps; returns every finished step."""
    done = [key for key in (athlete.setup_done or []) if key in STEPS]
    if all(key in done for key in keys):
        return done
    with transaction.atomic():
        # Locked, so two requests finishing different steps at once both keep theirs.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        done = [key for key in (locked.setup_done or []) if key in STEPS]
        added = [key for key in dict.fromkeys(keys) if key in STEPS and key not in done]
        if added:
            locked.setup_done = done + added
            locked.save(update_fields=['setup_done'])
    athlete.setup_done = locked.setup_done
    return list(locked.setup_done)


def status(athlete):
    """{'done': [finished steps], 'power_profile': why the profile can't be judged yet, or None}.
    A step whose data is there now is marked done here, so it stays ticked if the data goes later."""
    done = [key for key in (athlete.setup_done or []) if key in STEPS]
    found = []
    if 'goal' not in done and PerformanceGoal.objects.filter(athlete=athlete).exists():
        found.append('goal')
    profile_gap = None
    if 'power_profile' not in done:
        # The latest 90 days of all rides, as the power profile on Performance shows first.
        latest = power_profile_shape(athlete, timezone.now(), windows=1)['periods'][0]
        if latest['judged']:
            found.append('power_profile')
        else:
            profile_gap = {'reason': latest['reason'], 'rides_with_power': latest['rides_with_power'],
                           'min_rides': MIN_RIDES, 'window_days': WINDOW_DAYS}
    if found:
        done = mark_done(athlete, found)
    return {'done': done, 'power_profile': profile_gap}
