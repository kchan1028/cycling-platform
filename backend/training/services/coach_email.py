"""A coach's daily email: what needs attention across their athletes.

Run daily; it emails only when there is something to act on. Each run covers,
for each active athlete, the days (in the athlete's own time zone) that ended
since the coach was last checked, at most CATCH_UP_DAYS back, so a failed or
skipped run is caught up and a second run the same day finds nothing new:
- check-in flags that appeared on a day (health data: only with the athlete's consent),
- an illness or injury pause starting or ending (also check-in data),
- key sessions scheduled and not ridden: a hard session, or one the coach assigned,
- recent workout quality and key sessions with work well below target,
- race results the rider recorded on those days,
- rider replies addressed to this coach. Each item links to the app.
"""
from datetime import datetime, time, timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction
from django.db.models import Count
from django.template import Context, Engine

from training.models import Athlete, CoachAthlete, CoachNote, Event, RideFeedback
from training.services.challenges import athlete_zone
from training.services.check_in_flags import flag_starts, illness
from training.services.notifications import settings_link
from training.services.team_workout_quality import missed_key_sessions, workout_quality

# The pause items already say when an athlete marks themselves sick or injured.
PAUSE_KINDS = ('sick', 'injured')
# How far back a run looks at most: missed runs are caught up, but an email
# turned back on after months doesn't replay old news.
CATCH_UP_DAYS = 3
EMAIL_TEMPLATES = Engine(app_dirs=True)


def _new_flags(athlete, day):
    return [flag['message'] for _, flag in flag_starts(athlete, day, day) if flag['kind'] not in PAUSE_KINDS]


def _pause(athlete, day):
    spell = illness(athlete, day)
    if spell and spell['current'] and spell['first'] == day:
        return f"Marked {spell['status']} on {day.isoformat()}: the plan is paused."
    if spell and spell['ended'] == day:
        return f"Back to well on {day.isoformat()} after {spell['days']} days {spell['status']}: a graded return starts."
    return None


def _missed_key_sessions(athlete, coach, day):
    return [f"Missed {w.name} ({w.duration_minutes} min) on {day.isoformat()}."
            for w in missed_key_sessions(athlete, coach, day, day)]


def _day_bounds(athlete, days):
    zone = athlete_zone(athlete)
    return (datetime.combine(days[0], time.min, tzinfo=zone),
            datetime.combine(days[-1] + timedelta(days=1), time.min, tzinfo=zone))


def _race_results(athlete, days):
    """Results the rider saved on these days of theirs (a result saved today waits for tomorrow)."""
    if not days:
        return []
    start, end = _day_bounds(athlete, days)
    races = Event.objects.filter(athlete=athlete, event_type='race', result_recorded_at__gte=start,
                                 result_recorded_at__lt=end).order_by('event_date', 'id')
    lines = []
    for race in races:
        place = f"{race.result_position} of {race.result_field_size}" if race.result_position and race.result_field_size \
            else str(race.result_position or '')
        detail = ', '.join(part for part in (place and f'placed {place}', race.result_note) if part)
        lines.append(f"Result for {race.title}: {detail or 'recorded'}.")
    return lines


def _ride_replies(athlete, coach, days):
    if not days:
        return []
    start, end = _day_bounds(athlete, days)
    rides = (RideFeedback.objects.filter(activity__athlete=athlete, coach=coach, from_rider=True,
                                         created_at__gte=start, created_at__lt=end)
             .values('activity_id').annotate(count=Count('id')).order_by('activity_id'))
    calendar = f'/coaching/{athlete.id}'
    items = []
    for ride in rides:
        count = ride['count']
        line = 'New reply on a ride.' if count == 1 else f'{count} new replies on a ride.'
        path = f"{calendar}/rides/{ride['activity_id']}" if athlete.has_health_consent else calendar
        items.append((line, path))
    return items


def unchecked_days(athlete, checked_at, now):
    """The athlete's days that ended after the last check, oldest first: a run checks
    every day before its own, so the next one starts on the day of that run. Never
    checked (a first run, or one that failed): the last CATCH_UP_DAYS."""
    zone = athlete_zone(athlete)
    today = now.astimezone(zone).date()
    earliest = today - timedelta(days=CATCH_UP_DAYS)
    first = max(checked_at.astimezone(zone).date(), earliest) if checked_at else earliest
    return [first + timedelta(days=n) for n in range((today - first).days)]


def _coach_messages(athlete, coach, days):
    if not days:
        return []
    start, end = _day_bounds(athlete, days)
    rows = CoachNote.objects.filter(link__athlete=athlete, link__coach=coach, link__status='active', from_coach=False,
                                   created_at__gte=start, created_at__lt=end)
    thread = rows.values('link_id').annotate(count=Count('pk')).order_by('link_id').first()
    if thread is None:
        return []
    count = thread['count']
    text = 'New message from this athlete.' if count == 1 else f'{count} new messages from this athlete.'
    return [(text, f"/messages?thread={thread['link_id']}")]


def _workout_quality_items(athlete, coach, days, has_other_items):
    if not days:
        return []
    quality = workout_quality(athlete, coach, days[-1] + timedelta(days=1))
    if quality is None:
        return []
    first = days[0].isoformat()
    flagged = [row for row in quality['under_target'] if row['date'] >= first]
    latest = quality['latest_graded_on']
    if not (flagged or (latest and (has_other_items or latest >= first))):
        return []

    calendar = f'/coaching/{athlete.id}'
    counts = quality['counts']
    summary = (f"Workout quality over the previous 7 days. {counts['on_plan']} on plan, "
               f"{counts['partly']} partly on plan, {counts['off_plan']} off plan.")
    lines = [(summary, calendar)]
    for row in flagged:
        metric = row['metric'].replace('_', ' ')
        line = (f"{row['workout']} on {row['date']} spent {row['below_percent']}% of "
                f"recorded work time below its planned {metric} range.")
        lines.append((line, f"{calendar}/rides/{row['ride_id']}"))
    return lines


def athlete_items(athlete, coach, now):
    """What this athlete's coach should look at: [(line, path)]."""
    calendar = f'/coaching/{athlete.id}'
    items = []
    days = unchecked_days(athlete, coach.coach_email_checked_at, now)
    for day in days:
        if athlete.has_health_consent:
            pause = _pause(athlete, day)
            if pause:
                items.append((pause, calendar))
            items += [(line, '/coaching') for line in _new_flags(athlete, day)]
        items += [(line, calendar) for line in _missed_key_sessions(athlete, coach, day)]
    items += [(line, calendar) for line in _race_results(athlete, days)]
    items += _ride_replies(athlete, coach, days)
    items += _coach_messages(athlete, coach, days)
    items += _workout_quality_items(athlete, coach, days, bool(items))
    return items


def digest(coach, now):
    """[(athlete label, [(line, path)])] for the coach's active athletes with something to act on."""
    # Deferred: the coach views import services, and the label rule lives with them.
    from training.views.coach import athlete_labels
    labels = athlete_labels(coach)
    links = CoachAthlete.objects.filter(coach=coach, status='active').select_related('athlete').order_by('athlete__name')
    sections = [(labels.get(link.athlete_id, link.athlete.name), athlete_items(link.athlete, coach, now))
                for link in links]
    return [(label, items) for label, items in sections if items]


def body(sections):
    base = settings.FRONTEND_URL
    lines = ['Here is what needs your attention today.', '']
    for label, items in sections:
        lines.append(label)
        lines += [f'- {line} {base}{path}' for line, path in items]
        lines.append('')
    lines.append(f'You get this email only on days with something to act on. Turn it off in Profile: {settings_link()}')
    return '\n'.join(lines)


def _link_label(path):
    if path.startswith('/messages'):
        return 'Open messages'
    if '/rides/' in path:
        return 'Open ride conversation'
    if path == '/coaching':
        return 'Open coaching roster'
    return 'Open athlete calendar'


def html_body(sections, *, preview=False):
    template = EMAIL_TEMPLATES.get_template('training/coach_digest.html')
    return template.render(Context({
        'base_url': settings.FRONTEND_URL.rstrip('/'),
        'settings_url': settings_link(),
        'count': sum(len(items) for _, items in sections),
        'sections': [(athlete, [(line, path, _link_label(path)) for line, path in items])
                     for athlete, items in sections],
        'preview': preview,
    }))


def send(coach, now):
    """Checks one coach's athletes and emails what needs attention; True when an email went out.
    At most one email per day of the coach's: a later run that day checks nothing, so what
    turned up since waits for tomorrow's. The check is saved before the email goes out, so a run
    killed around the send never emails twice; a send that fails puts it back, so the next run retries."""
    claimed = _claim(coach, now)
    if claimed is None:
        return False
    coach, sections, before = claimed
    try:
        delivered = send_mail('Your daily coaching digest | SurgeIQ Lab', body(sections), None,
                              [coach.user.email], html_message=html_body(sections))
        if not delivered:
            raise RuntimeError('the mail backend sent nothing')
    except Exception:
        Athlete.objects.filter(pk=coach.pk, coach_email_sent_at=now).update(**before)
        raise
    return True


def _claim(coach, now):
    """(coach, sections, the check fields as they were) with today's check saved, or None when nothing is to be sent."""
    with transaction.atomic():
        # Locked so two overlapping runs can't both send. Only the athlete row: PostgreSQL
        # can't lock the nullable side of the join to the user.
        coach = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=coach.pk)
        # A verified address only: the email names athletes and can say one is ill or injured.
        if not coach.coach_daily_email or coach.all_emails_off or not coach.email_verified_at \
                or not (coach.user and coach.user.is_active and coach.user.email):
            return None
        zone = athlete_zone(coach)
        if coach.coach_email_sent_at and coach.coach_email_sent_at.astimezone(zone).date() >= now.astimezone(zone).date():
            return None
        sections = digest(coach, now)
        before = {'coach_email_checked_at': coach.coach_email_checked_at, 'coach_email_sent_at': coach.coach_email_sent_at}
        if sections:
            coach.coach_email_sent_at = now
        coach.coach_email_checked_at = now
        coach.save(update_fields=['coach_email_checked_at', 'coach_email_sent_at'])
    return (coach, sections, before) if sections else None


def coaches():
    """Coaches with at least one active athlete and the email on."""
    return Athlete.objects.filter(coached_athletes__status='active', coach_daily_email=True,
                                  all_emails_off=False).distinct().order_by('id')
