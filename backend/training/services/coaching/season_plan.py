"""The season as a plan: every week from this one to the goal race, with its
block, target time, what is already planned, races, camps and FTP tests.

Future weeks have no generated plan yet, so their target is the block's
objective applied to the rider's riding now (planner.target_minutes); it is an
estimate and is marked so. A generated week shows its own target.
"""
from datetime import timedelta

from training.models import Event
from training.services.race_calendar import CAMP_KINDS, on_or_after, goal_race, goal_race_date
from training.services.season_analysis import planned_load

from . import planner, season
from .persist import athlete_state, week_start_for

MAX_WEEKS = 52
WEEK = timedelta(days=7)


def season_plan(athlete, today, with_riding=True):
    """{'race': {'title', 'date'} | None, 'weeks': [...], 'truncated'} from this
    week to the goal race's last week (at most MAX_WEEKS; truncated when the race is
    further). with_riding: include planned load and targets estimated from recorded
    riding (training analysis, so only with training data consent)."""
    first = week_start_for(today)
    # The goal is the race still ahead today (a race earlier this week is over); rows start at this week.
    race_date = goal_race_date(athlete, today)
    if not race_date or race_date < today:
        return {'race': None, 'weeks': [], 'truncated': False}
    race = goal_race(athlete, today)
    # Through the race's last day: a stage race can run into the next week.
    final_week = week_start_for(max(race_date, race.end_date or race_date) if race else race_date)
    last = min(final_week, first + WEEK * (MAX_WEEKS - 1))
    state = athlete_state(athlete, first) if with_riding else None
    coach_targets = athlete.week_targets or {}
    generated = {w.week_start: w for w in athlete.training_weeks.filter(week_start__gte=first, week_start__lte=last)}
    workouts = athlete.workouts.filter(scheduled_date__gte=first, scheduled_date__lt=last + WEEK, is_draft=False) \
        .exclude(workout_type__iexact='Rest')
    events = Event.objects.filter(athlete=athlete, event_type__in=('race', *CAMP_KINDS)) \
        .filter(on_or_after(first), event_date__lt=last + WEEK).order_by('event_date', 'id')

    weeks = []
    start = first
    while start <= last:
        end = start + timedelta(days=6)
        block = season.block_for((race_date - start).days)
        week = generated.get(start)
        sessions = [w for w in workouts if start <= w.scheduled_date <= end]
        rides = [w for w in sessions if w.workout_type.lower() != 'strength']
        overlapping = [e for e in events if e.event_date <= end and (e.end_date or e.event_date) >= start]
        weeks.append({
            'week_start': start.isoformat(),
            'block': {'key': block.key, 'label': block.label} if block else None,
            # A generated week has its own target (part of its plan, shown on This Week with or
            # without consent); later weeks are an estimate from riding now, so only with consent.
            # A generated week's own target (what it was built to, after the rider's hours); else the
            # coach's target; else an estimate. coach_target is the coach's wish either way.
            'target_minutes': week.analysis.get('target_minutes') if week else coach_targets.get(start.isoformat()) or (
                planner.target_minutes(state, block.objective if block else 'maintain') if state else None),
            'target_estimated': week is None and start.isoformat() not in coach_targets,
            'coach_target': coach_targets.get(start.isoformat()),
            'planned_minutes': sum(w.duration_minutes or 0 for w in rides),
            'planned_load': round(sum(planned_load(w.duration_minutes or 0, w.target_intensity, w.workout_type)
                                      for w in sessions)) if with_riding else None,
            'ftp_tests': sum(1 for w in sessions if (w.plan or {}).get('session_type') == 'ftp_test'),
            'races': [{'title': e.title, 'priority': e.priority, 'date': e.event_date.isoformat()}
                      for e in overlapping if e.event_type == 'race'],
            'camps': [{'title': e.title, 'kind': CAMP_KINDS[e.event_type]} for e in overlapping if e.event_type in CAMP_KINDS],
        })
        start += WEEK
    return {'race': {'title': race.title if race else 'Race date in Profile', 'date': race_date.isoformat()}, 'weeks': weeks,
            'truncated': last < final_week}   # the race is more than MAX_WEEKS away
