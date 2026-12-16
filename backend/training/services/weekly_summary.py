"""A rider's opt-in summary of their Monday-to-Sunday week, on Today and/or by email.

Run every hour (send_weekly_summaries). A rider's summary is made on Sunday from 19:00 to 23:59 in their own time
zone (Profile), at most once a week: it's saved before any email goes out, and the saved week is never made again.
Nothing is made while an illness or injury pause is open, or without training data consent. The email carries a
link that turns the emails off without signing in.
"""
from datetime import datetime, time, timedelta

from django.conf import settings
from django.core import signing
from django.core.mail import send_mail
from django.db import transaction

from training.models import Athlete, PerformanceGoal, WeeklySummary
from training.services import goals
from training.services.check_in_flags import illness
from training.services.coaching.adjustments import is_hard
from training.services.coaching.persist import week_start_for
from training.services.monthly_recap import EFFORT_FIELDS, power_bests
from training.services.notifications import settings_link
from training.services.season_analysis import DAY, rider_zone, week_load
from training.services.trends import cycling_rides
from training.services.workout_reminders import NOT_RIDES, is_long, workout_path

SUNDAY = 6
SEND_HOURS = range(19, 24)      # Sunday 19:00 to 23:59 local
TURN_OFF_SALT = 'weekly-summary-turn-off'
# Today shows the latest summary until the next one is due; older ones are deleted by the command.
KEEP_WEEKS = 8
DURATION_NAMES = {5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min', 3600: '60 min'}
GOAL_NAMES = dict(PerformanceGoal.METRICS)
GOAL_STATUS = {'reached': 'reached', 'missed': 'missed', 'on_track': 'on track', 'behind': 'behind',
               'too_little_data': 'too little data to judge yet', 'no_consent': 'needs training data consent'}


def recipients():
    return Athlete.objects.filter(user__is_active=True, health_data_consent_at__isnull=False).exclude(
        weekly_summary_today=False, weekly_summary_email=False).select_related('user').order_by('pk')


def by_email(rider):
    return bool(rider.weekly_summary_email and not rider.all_emails_off and rider.email_verified_at and rider.user
                and rider.user.email)


def due(rider, now):
    """The Monday of the week to summarise at `now` when the rider can get it (Today or a verified email), else None."""
    if not (rider.user and rider.user.is_active) or not (by_email(rider) or rider.weekly_summary_today):
        return None
    return due_week(rider, now)


def _local(rider, now):
    return now.astimezone(rider_zone(rider))


def due_week(rider, now):
    """The Monday of the week whose summary this rider should get at `now`, or None."""
    local = _local(rider, now)
    if local.weekday() != SUNDAY or local.hour not in SEND_HOURS or not rider.has_health_consent:
        return None
    spell = illness(rider, local.date())
    if spell and spell['current']:
        return None
    week = week_start_for(local.date())
    return None if rider.weekly_summaries.filter(week_start=week).exists() else week


def _key(workout):
    return workout.workout_type not in NOT_RIDES and (is_hard(workout) or is_long(workout))


def _key_sessions(rider, first, last):
    workouts = rider.workouts.filter(scheduled_date__range=(first, last), is_draft=False).exclude(
        workout_type__in=NOT_RIDES).select_related('completed_activity').order_by('scheduled_date', 'id')
    return [workout for workout in workouts if _key(workout)]


def _done(workout):
    if workout.completed_activity_id and workout.completed_activity.athlete_id == workout.athlete_id:
        return 'done', workout.completed_activity_id
    return ('marked_done' if workout.completion_confirmed or workout.status == 'completed' else 'missed'), None


def _goal(rider, now):
    goal = PerformanceGoal.objects.filter(athlete=rider).select_related('athlete').first()
    if goal is None:
        return None
    found = goals.progress(goal, rider, now)
    return {'metric': goal.metric, 'target': found['goal']['target'], 'target_date': found['goal']['target_date'],
            'status': found['status'], 'current': found['current']}


def build(rider, week, now):
    """The summary of the week beginning Monday `week`, as it stands at `now` (the week's last evening)."""
    zone = rider_zone(rider)
    last = week + timedelta(days=6)
    first_moment, end_moment = (datetime.combine(day, time.min, zone) for day in (week, last + DAY))
    rides = cycling_rides(rider, 'all')
    in_week = list(rides.filter(started_at__gte=first_moment, started_at__lt=min(end_moment, now))
                   .values(*EFFORT_FIELDS, 'duration_seconds'))
    earlier = list(rides.filter(started_at__lt=first_moment).values(*EFFORT_FIELDS))
    planned_minutes = sum(rider.workouts.filter(scheduled_date__range=(week, last), is_draft=False)
                          .exclude(workout_type__in=NOT_RIDES).values_list('duration_minutes', flat=True))
    # As if the week were over, so the fitness change is from rides recorded, never from sessions still planned.
    load = week_load(rider, week, last + DAY, now, zone)
    bests, has_earlier_power = power_bests(in_week, earlier, zone)
    # An earlier Strava ride not yet analysed for power may hold a higher effort, so no best is claimed then.
    unanalysed = sum(1 for ride in earlier if ride['best_efforts'] is None and ride['source'] == 'strava' and ride['strava_id'])
    key = []
    for workout in _key_sessions(rider, week, last):
        status, ride_id = _done(workout)
        key.append({'workout_id': workout.pk, 'name': workout.name, 'date': workout.scheduled_date.isoformat(),
                    'status': status, 'ride_id': ride_id})
    next_key = [{'workout_id': workout.pk, 'name': workout.name, 'date': workout.scheduled_date.isoformat(),
                 'minutes': workout.duration_minutes}
                for workout in _key_sessions(rider, last + DAY, last + timedelta(days=7))]
    fitness = None
    if load['fitness_end'] is not None:
        fitness = {'start': round(load['fitness_start'], 1), 'end': round(load['fitness_end'], 1),
                   'change': round(load['fitness_end'] - load['fitness_start'], 1)}
    return {
        'week_start': week.isoformat(), 'week_end': last.isoformat(),
        'planned_minutes': planned_minutes, 'ridden_minutes': round(sum(r['duration_seconds'] for r in in_week) / 60),
        'rides': len(in_week), 'planned_load': load['planned'], 'done_load': load['done'], 'fitness': fitness,
        'key_sessions': key,
        # A first ride with power has nothing to beat, so its bests aren't news.
        'new_bests': bests if has_earlier_power and not unanalysed else [], 'unanalysed_rides': unanalysed,
        'goal': _goal(rider, now), 'next_key_sessions': next_key,
    }


def latest(rider, today):
    """The rider's summary of last week, or of this week once it's made (on its Sunday evening), else None."""
    return rider.weekly_summaries.filter(week_start__gte=week_start_for(today) - timedelta(days=7)) \
        .order_by('-week_start').first()


def turn_off_token(rider):
    return signing.dumps(rider.pk, salt=TURN_OFF_SALT)


def turn_off(token):
    """Turns the weekly summary email off for the token's rider; False for a token that isn't ours."""
    try:
        rider_id = signing.loads(token, salt=TURN_OFF_SALT)
    except signing.BadSignature:
        return False
    return Athlete.objects.filter(pk=rider_id).update(weekly_summary_email=False) == 1


def hours(minutes):
    whole, rest = divmod(round(minutes), 60)
    return f'{whole}h {rest:02d}m' if whole else f'{rest} min'


def _day(iso):
    day = datetime.fromisoformat(iso).date()
    return f"{day:%a} {day.day} {day:%b}"


def _signed(value):
    return f'+{value}' if value > 0 else f'{value}'


def text(rider, content):
    """The email body: the answer first (hours and load against plan), then fitness, sessions, bests and goal."""
    base = settings.FRONTEND_URL.rstrip('/')
    lines = [f"Your week, {_day(content['week_start'])} to {_day(content['week_end'])}", '']
    ridden = f"You rode {hours(content['ridden_minutes'])}"
    lines.append(f"{ridden} of {hours(content['planned_minutes'])} planned, for a training load of "
                 f"{content['done_load']} of {content['planned_load']}." if content['planned_minutes']
                 else f"{ridden}, for a training load of {content['done_load']}. Nothing was planned.")
    fitness = content['fitness']
    if fitness:
        lines.append(f"Fitness went from {fitness['start']} to {fitness['end']} ({_signed(fitness['change'])}).")
    if content['key_sessions']:
        lines += ['', 'Key sessions']
        for item in content['key_sessions']:
            label = {'done': 'Done', 'marked_done': 'Marked done', 'missed': 'Missed'}[item['status']]
            path = f"/activities/{item['ride_id']}" if item['ride_id'] else \
                f"/calendar?date={item['date']}#calendar-workout-{item['workout_id']}"
            lines.append(f"- {label}: {item['name']} ({_day(item['date'])}) {base}{path}")
    if content['new_bests']:
        lines += ['', 'New bests']
        for best in content['new_bests']:
            was = f" (was {best['previous_watts']} W)" if best['previous_watts'] else ''
            lines.append(f"- {DURATION_NAMES[best['seconds']]}: {best['watts']} W{was} {base}/activities/{best['ride_id']}")
    if content.get('unanalysed_rides'):
        lines += ['', f"New bests aren't shown until your earlier Strava rides are analysed for power "
                  f"({content['unanalysed_rides']} to go)."]
    goal = content['goal']
    if goal:
        unit = ' W/kg' if goals.per_kg(goal['metric']) else ' W'
        now = f" You're at {goal['current']}{unit}." if goal['current'] is not None else ''
        lines += ['', f"Goal: {GOAL_NAMES[goal['metric']]} {goal['target']}{unit} by {_day(goal['target_date'])}, "
                      f"{GOAL_STATUS[goal['status']]}.{now}"]
    lines += ['', "Next week's key sessions"]
    lines += [f"- {_day(item['date'])}: {item['name']} ({hours(item['minutes'])}) "
              f"{base}/calendar?date={item['date']}#calendar-workout-{item['workout_id']}"
              for item in content['next_key_sessions']] or ['- None planned yet.']
    lines += ['', f'Turn off these emails: {base}/weekly-summary/off?token={turn_off_token(rider)}',
              f'Change where you get your summary in Profile: {settings_link()}']
    return '\n'.join(lines)


def subject(content):
    return f"Your week: {hours(content['ridden_minutes'])} ridden | SurgeIQ Lab"


def send(rider, now):
    """Makes the rider's summary if it's due; True when one was made. At most once a week: the summary is saved
    first, then emailed, so a failed email is raised for the command to report and isn't retried."""
    claimed = _claim(rider, now)
    if claimed is None:
        return False
    made, emailing = claimed
    if emailing:
        # Not retried if this fails: the week is already claimed, and `emailed` stays false.
        if not send_mail(subject(made.content), text(made.athlete, made.content), None,
                         [made.athlete.user.email]):
            raise RuntimeError('the mail backend sent nothing')
        WeeklySummary.objects.filter(pk=made.pk).update(emailed=True)
    return True


def _claim(rider, now):
    with transaction.atomic():
        rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider.pk)
        week = due(rider, now)
        if week is None:
            return None
        # The rider row is locked, so no other run can make this week's summary between the check and the save.
        return WeeklySummary.objects.create(athlete=rider, week_start=week,
                                            content=build(rider, week, now)), by_email(rider)


def prune(today):
    return WeeklySummary.objects.filter(week_start__lt=week_start_for(today) - timedelta(weeks=KEEP_WEEKS)).delete()[0]
