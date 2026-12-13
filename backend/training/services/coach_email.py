"""A coach's daily email: what needs attention across their athletes.

Sent once a day, and only when there is something to act on. It covers each
active athlete's previous day in the athlete's own time zone:
- check-in flags that appeared that day (health data: only with the athlete's consent),
- an illness or injury pause starting or ending that day (also check-in data),
- key sessions scheduled that day and not ridden: a hard session, or one the coach assigned,
plus race results the rider recorded since the coach's last email. Each item
links to the page that shows it. Rider replies come with ride conversations
(roadmap item 22).
"""
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from training.models import Athlete, CoachAthlete, Event, Workout
from training.services.challenges import athlete_today, athlete_zone
from training.services.check_in_flags import check_in_flags, illness
from training.services.coaching.adjustments import is_hard

# The pause items already say when an athlete marks themselves sick or injured.
PAUSE_KINDS = ('sick', 'injured')
# Race results are looked for this far back at most (a missed daily run is still covered).
RESULTS_DAYS = 2


def _new_flags(athlete, day):
    before = {flag['kind'] for flag in check_in_flags(athlete, day - timedelta(days=1))}
    return [flag['message'] for flag in check_in_flags(athlete, day)
            if flag['kind'] not in before and flag['kind'] not in PAUSE_KINDS]


def _pause(athlete, day):
    spell = illness(athlete, day)
    if spell and spell['current'] and spell['first'] == day:
        return f"Marked {spell['status']} on {day.isoformat()}: the plan is paused."
    if spell and spell['ended'] == day:
        return f"Back to well on {day.isoformat()} after {spell['days']} days {spell['status']}: a graded return starts."
    return None


def _missed_key_sessions(athlete, coach, day):
    workouts = Workout.objects.filter(athlete=athlete, scheduled_date=day, is_draft=False,
                                      completed_activity__isnull=True) \
        .exclude(status='completed').exclude(workout_type__in=('Rest', 'Strength')).order_by('id')
    return [f"Missed {w.name} ({w.duration_minutes} min) on {day.isoformat()}."
            for w in workouts if w.assigned_by_id == coach.id or is_hard(w)]


def _race_results(athlete, since, until):
    races = Event.objects.filter(athlete=athlete, event_type='race', result_recorded_at__gt=since, result_recorded_at__lte=until) \
        .order_by('event_date', 'id')
    lines = []
    for race in races:
        place = f"{race.result_position} of {race.result_field_size}" if race.result_position and race.result_field_size \
            else str(race.result_position or '')
        detail = ', '.join(part for part in (place and f'placed {place}', race.result_note) if part)
        lines.append(f"Result for {race.title}: {detail or 'recorded'}.")
    return lines


def athlete_items(athlete, coach, since, until):
    """What this athlete's coach should look at: [(line, path)]."""
    day = athlete_today(athlete) - timedelta(days=1)
    calendar = f'/coaching/{athlete.id}'
    items = []
    if athlete.has_health_consent:
        pause = _pause(athlete, day)
        if pause:
            items.append((pause, calendar))
        items += [(line, '/coaching') for line in _new_flags(athlete, day)]
    items += [(line, calendar) for line in _missed_key_sessions(athlete, coach, day)]
    items += [(line, calendar) for line in _race_results(athlete, since, until)]
    return items


def digest(coach, now):
    """[(athlete label, [(line, path)])] for the coach's active athletes with something to act on."""
    # Deferred: the coach views import services, and the label rule lives with them.
    from training.views.coach import athlete_labels
    # Results since the last email, but no further back than RESULTS_DAYS: an email
    # turned back on after months doesn't replay old results.
    since = max(filter(None, (coach.coach_email_sent_at, now - timedelta(days=RESULTS_DAYS))))
    labels = athlete_labels(coach)
    links = CoachAthlete.objects.filter(coach=coach, status='active').select_related('athlete').order_by('athlete__name')
    sections = [(labels.get(link.athlete_id, link.athlete.name), athlete_items(link.athlete, coach, since, now))
                for link in links]
    return [(label, items) for label, items in sections if items]


def body(sections):
    base = settings.FRONTEND_URL
    lines = ['Here is what needs your attention today.', '']
    for label, items in sections:
        lines.append(label)
        lines += [f'- {line} {base}{path}' for line, path in items]
        lines.append('')
    lines.append(f'You get this email only on days with something to act on. Turn it off in Profile: {base}/profile')
    return '\n'.join(lines)


def send(coach, now):
    """Emails one coach their digest; True when an email went out."""
    with transaction.atomic():
        # Locked so two overlapping runs can't both send. Only the athlete row: PostgreSQL
        # can't lock the nullable side of the join to the user.
        coach = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=coach.pk)
        if not coach.coach_daily_email or not (coach.user and coach.user.is_active and coach.user.email):
            return False
        if sent_today(coach, now):
            return False
        sections = digest(coach, now)
        if not sections:
            return False
        count = sum(len(items) for _, items in sections)
        send_mail(f"{count} {'thing' if count == 1 else 'things'} to look at today: SurgeIQ Lab",
                  body(sections), None, [coach.user.email])
        coach.coach_email_sent_at = now
        coach.save(update_fields=['coach_email_sent_at'])
    return True


def sent_today(coach, now):
    """Already emailed on the coach's current day (their time zone): a retried run sends nothing."""
    zone = athlete_zone(coach)
    sent = coach.coach_email_sent_at
    return bool(sent) and sent.astimezone(zone).date() == now.astimezone(zone).date()


def coaches():
    """Coaches with at least one active athlete and the email on."""
    return Athlete.objects.filter(coached_athletes__status='active', coach_daily_email=True).distinct().order_by('id')
