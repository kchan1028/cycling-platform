"""A private iCalendar feed of an athlete's planned workouts, for calendar apps (Google, Apple, Outlook) to
subscribe to. The link carries a random token; only its keyed digest is stored. The feed lists the plan only:
names, dates, duration, targets in words and the carbohydrate target. No drafts, rides or health data."""
import secrets
from datetime import datetime, timedelta, timezone as dt_timezone

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac

from training.models import Athlete, CalendarFeed, CoachAthlete

from .challenges import athlete_today
from .fueling import carb_target

PAST_DAYS, FUTURE_DAYS = 30, 120   # the window a subscription shows
TOKEN_PREFIX = 'cal_'


def digest(token):
    return salted_hmac('training.calendar-feed', token, algorithm='sha256').hexdigest()


@transaction.atomic
def issue(viewer, athlete, link=None):
    """A new link token for `viewer` to subscribe to `athlete`'s plan (a coach's under their coaching `link`); any
    earlier link for them stops working."""
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    # The viewer's row is locked, so two requests at once replace the link one after the other.
    Athlete.objects.select_for_update().filter(pk=viewer.pk).first()
    CalendarFeed.objects.update_or_create(viewer=viewer, athlete=athlete, defaults={
        'digest': digest(token), 'link': link, 'created_at': timezone.now()})
    return token


def remove(viewer, athlete):
    return CalendarFeed.objects.filter(viewer=viewer, athlete=athlete).delete()[0] > 0


def feed_for(token):
    """The feed this token opens, or None: unknown, the account is inactive, or the viewer is a coach who no
    longer coaches the athlete."""
    if not isinstance(token, str) or not token.startswith(TOKEN_PREFIX) or len(token) > 100:
        return None
    feed = CalendarFeed.objects.select_related('viewer__user', 'athlete__user').filter(digest=digest(token)).first()
    if not feed or not (feed.athlete.user and feed.athlete.user.is_active) or not (feed.viewer.user and feed.viewer.user.is_active):
        return None
    if feed.viewer_id != feed.athlete_id and not CoachAthlete.objects.filter(
            pk=feed.link_id, coach=feed.viewer, athlete=feed.athlete, status='active').exists():
        return None   # only under the coaching relationship it was made for
    return feed


# ------------------------------------------------------------------ the feed's text

def _minutes(seconds):
    """'30 s', '1 min 30 s', '12 min', '1 h 30': whole seconds kept, so short intervals read as written."""
    seconds = int(seconds)
    if seconds < 60:
        return f'{seconds} s'
    minutes, rest = divmod(seconds, 60)
    if rest:
        return f'{minutes} min {rest} s'
    if minutes < 90:
        return f'{minutes} min'
    return f'{minutes // 60} h {minutes % 60:02d}' if minutes % 60 else f'{minutes // 60} h'


def _target(target):
    kind = target.get('type')
    if kind in ('power_ftp', 'power_watts', 'hr_bpm', 'hr_max_pct'):
        unit = {'power_ftp': '% FTP', 'power_watts': ' W', 'hr_bpm': ' bpm', 'hr_max_pct': '% max HR'}[kind]
        low, high = target['low'], target['high']
        return (f'under {high:g}' if not low else f'{low:g}' if low == high else f'{low:g}–{high:g}') + unit
    if kind in ('power_zone', 'hr_zone'):
        return f"{'power' if kind == 'power_zone' else 'heart-rate'} zone {target['zone']}"
    return 'by feel'


def _step(step):
    duration = step['duration']
    length = (_minutes(duration['seconds']) if duration['type'] == 'time'
              else f"{duration['meters'] / 1000:g} km" if duration['type'] == 'distance' else 'open')
    target = _target(step['target'])
    return f"{length} {target}" if target == 'by feel' else f"{length} at {target}"


def steps_text(structure):
    """'10 min at 50–60% FTP; 4 × (3 min at 105–115% FTP, 2 min at 45–55% FTP)', or '' with no steps."""
    parts = []
    for step in (structure or {}).get('steps') or []:
        if step.get('kind') == 'repeat':
            parts.append(f"{step['count']} × ({', '.join(_step(child) for child in step['steps'])})")
        else:
            parts.append(_step(step))
    return '; '.join(parts)


def _escape(text):
    return text.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\r', '').replace('\n', '\\n')


def _fold(line):
    """Lines of at most 75 octets, continued with a leading space (RFC 5545)."""
    if len(line.encode()) <= 75:
        return line
    out, chunk = [], b''
    for char in line:
        encoded = char.encode()
        if len(chunk) + len(encoded) > (75 if not out else 74):
            out.append(chunk.decode())
            chunk = b''
        chunk += encoded
    out.append(chunk.decode())
    return '\r\n '.join(out)


def describe(workout):
    """Lines saying what the session is: duration and type, targets in words, carbohydrate target."""
    lines = [f"{workout.duration_minutes} min · {workout.workout_type}"]
    guidance = ((workout.plan or {}).get('guidance') or {}).get('summary')
    targets = guidance or steps_text(workout.structure)
    if targets:
        lines.append(targets)
    fuel = carb_target(workout.workout_type, workout.duration_minutes, workout.target_intensity)
    if fuel:
        lines.append(f"Carbohydrate: {fuel['per_hour']} g an hour, about {fuel['total']} g in all")
    return lines


def _description(workout, page):
    return '\n'.join([*describe(workout), f"{settings.FRONTEND_URL.rstrip('/')}{page}"])


def render(feed, now=None):
    """The feed as iCalendar text: one all-day event per planned workout in the window, drafts left out."""
    athlete = feed.athlete
    today = athlete_today(athlete)
    stamp = (now or datetime.now(dt_timezone.utc)).strftime('%Y%m%dT%H%M%SZ')
    workouts = athlete.workouts.filter(is_draft=False, scheduled_date__range=(
        today - timedelta(days=PAST_DAYS), today + timedelta(days=FUTURE_DAYS))).order_by('scheduled_date', 'id')
    # Where each event links: the rider's own Calendar, or for a coach the athlete's calendar.
    page = '/calendar' if feed.viewer_id == athlete.id else f'/coaching/{athlete.id}'
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SurgeIQ Lab//Training plan//EN', 'CALSCALE:GREGORIAN',
             'METHOD:PUBLISH', f'X-WR-CALNAME:{_escape("Training plan: " + athlete.name)}',
             'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H']
    for workout in workouts:
        day = workout.scheduled_date
        lines += ['BEGIN:VEVENT', f'UID:workout-{workout.id}@surgeiq-lab', f'DTSTAMP:{stamp}',
                  f'DTSTART;VALUE=DATE:{day:%Y%m%d}', f'DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}',
                  f'SUMMARY:{_escape(workout.name)}', f'DESCRIPTION:{_escape(_description(workout, page))}',
                  'TRANSP:TRANSPARENT', 'END:VEVENT']
    lines.append('END:VCALENDAR')
    return '\r\n'.join(_fold(line) for line in lines) + '\r\n'
