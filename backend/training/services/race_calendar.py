"""The races on a rider's own calendar that shape their plan.

A races are the season's goals: the weekly plan's blocks count back to the
earliest one still ahead. The single race date in Profile is used only when
the calendar has no upcoming A race. B races get a short taper in their own
week; C races don't change the plan.
"""
from datetime import timedelta

from django.db.models import Q

from training.models import Event


def _ranked(athlete, priority):
    # Own and coach-assigned races; announcements are shared and never ranked.
    return Event.objects.filter(athlete=athlete, event_type='race', priority=priority)


def _on_or_after(day):
    # Still ahead or still under way: a stage race counts until its last day.
    return Q(event_date__gte=day) | Q(end_date__gte=day)


def goal_race(athlete, on_or_after):
    """The earliest A race not yet over by the date, else None."""
    return _ranked(athlete, 'A').filter(_on_or_after(on_or_after)).order_by('event_date', 'id').first()


def goal_race_date(athlete, on_or_after):
    """The date the season builds toward: the next calendar A race (the date itself
    while a stage race is under way), else the Profile race date."""
    race = goal_race(athlete, on_or_after)
    return max(race.event_date, on_or_after) if race else athlete.a_race_date


def b_race_between(athlete, start, end):
    """The first B race on any day between the two dates (inclusive), else None."""
    return _ranked(athlete, 'B').filter(_on_or_after(start), event_date__lte=end).order_by('event_date', 'id').first()


def race_days_between(athlete, start, end):
    """{date: title} for every day of an A or B race between the two dates (inclusive):
    the race is that day's hard effort, so the plan adds no session to it. C races
    are trained through and change nothing."""
    days = {}
    races = Event.objects.filter(athlete=athlete, event_type='race', priority__in=('A', 'B'))
    for race in races.filter(_on_or_after(start), event_date__lte=end).order_by('event_date', 'id'):
        day = max(race.event_date, start)
        while day <= min(race.end_date or race.event_date, end):
            days.setdefault(day, race.title)
            day += timedelta(days=1)
    return days


CAMP_KINDS = {'heat_camp': 'heat', 'altitude_camp': 'altitude'}


def camp_days_between(athlete, start, end):
    """{date: {'kind': 'heat' | 'altitude', 'day': n}} for every day of a heat or
    altitude camp on the rider's own calendar between the two dates (inclusive);
    n counts from 0 on the camp's first day, even when that is before `start`;
    where camps overlap, the one that started most recently counts."""
    days = {}
    camps = Event.objects.filter(athlete=athlete, event_type__in=CAMP_KINDS)
    for camp in camps.filter(_on_or_after(start), event_date__lte=end).order_by('event_date', 'id'):
        day = max(camp.event_date, start)
        while day <= min(camp.end_date or camp.event_date, end):
            entry = {'kind': CAMP_KINDS[camp.event_type], 'day': (day - camp.event_date).days}
            # Where camps overlap, the newer camp counts: its first days stay easy.
            if day not in days or entry['day'] < days[day]['day']:
                days[day] = entry
            day += timedelta(days=1)
    return days
