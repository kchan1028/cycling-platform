"""The races on a rider's own calendar that shape their plan.

A races are the season's goals: the weekly plan's blocks count back to the
earliest one still ahead. The single race date in Profile is used only when
the calendar has no upcoming A race. B races get a short taper in their own
week; C races don't change the plan.
"""
from training.models import Event


def _ranked(athlete, priority):
    # Own and coach-assigned races; announcements are shared and never ranked.
    return Event.objects.filter(athlete=athlete, event_type='race', priority=priority)


def goal_race(athlete, on_or_after):
    """The earliest A race starting on or after the date, else None."""
    return _ranked(athlete, 'A').filter(event_date__gte=on_or_after).order_by('event_date', 'id').first()


def goal_race_date(athlete, on_or_after):
    """The date the season builds toward: the next calendar A race, else the Profile race date."""
    race = goal_race(athlete, on_or_after)
    return race.event_date if race else athlete.a_race_date


def b_race_between(athlete, start, end):
    """The first B race starting between the two dates (inclusive), else None."""
    return _ranked(athlete, 'B').filter(event_date__gte=start, event_date__lte=end).order_by('event_date', 'id').first()
