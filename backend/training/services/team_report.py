"""One row per active athlete, for comparing a coach's whole team.

Plan compliance and the next A race come from the calendar the coach already
sees. Ride hours, fitness, fatigue, form and power need the athlete's
health-data consent, as for their ride pages and training analysis, and so do the
goal's progress and the power profile, as on the athlete's calendar page.
"""
from datetime import datetime, time, timedelta

from django.db.models import Count, Q
from django.utils import timezone

from training.models import CoachAthlete, PerformanceGoal
from .best_efforts import recorded_effort
from .goals import progress
from .power_profile import team_profile
from .race_calendar import goal_race
from .season_analysis import rider_zone, season_load
from .team_workout_quality import workout_quality
from .trends import cycling_rides

POWER_DAYS = 90
TEST_SECONDS = 1200


def _compliance(athlete, start, today):
    """Sessions due so far: every one before today, and today's once it is done."""
    done = Q(completed_activity__isnull=False) | Q(status='completed')
    sessions = athlete.workouts.filter(scheduled_date__gte=start, scheduled_date__lte=today, is_draft=False) \
        .exclude(workout_type__iexact='Rest').filter(Q(scheduled_date__lt=today) | done)
    # One query, so the two counts always describe the same sessions.
    return sessions.aggregate(completed=Count('id', filter=done), planned=Count('id'))


def _best_20min(athlete, now):
    rows = cycling_rides(athlete, 'all').filter(started_at__gte=now - timedelta(days=POWER_DAYS), started_at__lte=now) \
        .filter(Q(best_efforts__isnull=False) | Q(power_bests__isnull=False)).values_list('best_efforts', 'power_bests')
    best = 0
    for efforts, legacy in rows.iterator():
        effort = recorded_effort(efforts, legacy, 'power', TEST_SECONDS)
        if effort:
            best = max(best, effort['value'])
    return round(best) or None


def _performance(athlete, start, now, today, zone):
    seconds = sum(cycling_rides(athlete, 'all').filter(
        started_at__gte=datetime.combine(start, time.min, zone), started_at__lte=now,
    ).values_list('duration_seconds', flat=True))
    recorded = [day for day in season_load(athlete, today, now, zone)['days'] if not day['projected']]
    latest = recorded[-1] if recorded else None
    best = _best_20min(athlete, now)
    weight = athlete.weight_kg if athlete.weight_kg and athlete.weight_kg > 0 else None
    return {
        'hours': round(seconds / 3600, 1),
        'fitness': latest['fitness'] if latest else None,
        'fatigue': latest['fatigue'] if latest else None,
        'form': latest['form'] if latest else None,
        'best_20min_watts': best,
        'best_20min_wkg': round(best / weight, 2) if best and weight else None,
    }


def _goal(athlete, coach, now):
    """The goal and its status (as on the athlete's goal panel), or None without one."""
    try:
        goal = athlete.performance_goal
    except PerformanceGoal.DoesNotExist:
        return None
    found = progress(goal, coach, now)
    return {key: found['goal'][key] for key in ('metric', 'target', 'target_date')} | {'status': found['status']}


def team_report(coach, weeks, labels):
    """Rows for the coach's active athletes over the last `weeks` weeks, by name."""
    rows = []
    now = timezone.now()
    links = (CoachAthlete.objects.filter(coach=coach, status='active')
             .select_related('athlete', 'athlete__performance_goal').order_by('athlete__name'))
    for link in links:
        athlete = link.athlete
        zone = rider_zone(athlete)
        today = now.astimezone(zone).date()
        start = today - timedelta(weeks=weeks) + timedelta(days=1)   # N weeks of calendar days, today included
        race = goal_race(athlete, today)
        rows.append({
            'athlete': {'id': athlete.id, 'name': athlete.name, 'label': labels.get(athlete.id, athlete.name)},
            'compliance': _compliance(athlete, start, today),
            'workout_quality': workout_quality(athlete, coach, today),
            'next_a_race': {'title': race.title, 'date': race.event_date.isoformat()} if race else None,
            'consent': athlete.has_health_consent,
            'performance': _performance(athlete, start, now, today, zone) if athlete.has_health_consent else None,
            # Null without consent; with it, goal is null only when the athlete has none.
            'goal': _goal(athlete, coach, now) if athlete.has_health_consent else None,
            'power_profile': team_profile(athlete, now) if athlete.has_health_consent else None,
        })
    return rows
