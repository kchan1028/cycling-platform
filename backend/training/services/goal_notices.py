"""Opt-in notices to a rider, and to each active coach, when the rider's goal is reached, falls from on track to
behind, or has a month left before its target date.

Run daily (send_goal_notices). Each run works out the progress of every goal whose rider has given training data
consent (services/goals.py) and compares it with what the last run saw (GoalWatch), so each change is noticed
once and a rerun sends nothing twice. A goal saved since starts again from what the next run sees: a goal saved
already behind hasn't fallen behind, and one saved with a month or less left gets no month-left notice. Emails go
out at once; browser alerts go through the send_message_push queue, which checks again that the goal is unchanged,
the change still holds and the recipient may still see it before delivering."""
import json
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.db import transaction

from training.models import Athlete, CoachAthlete, GoalNotice, GoalWatch, MessagePushDelivery, PerformanceGoal
from . import goals
from .notifications import settings_link
from .season_analysis import rider_zone

MONTH_LEFT_DAYS = 30
# A month-left notice is only sent in the first week of the last month, so a run missed for a while (or consent
# given again late) never tells a rider "a month left" days before the target date.
MONTH_LEFT_SEND_DAYS = 7
# A notice is only needed while its browser alert may wait in the queue (a day), so older ones are deleted.
NOTICE_KEEP = timedelta(days=3)
TITLES = {'reached': 'Goal reached', 'behind': 'Goal behind', 'month_left': 'A month left on a goal'}
VERBS = {'reached': 'is reached', 'behind': 'has fallen behind', 'month_left': 'has a month left'}


def goals_to_check(now):
    """Goals of active, consenting riders that can still change: the target date hasn't long passed."""
    return (PerformanceGoal.objects.filter(athlete__user__is_active=True, athlete__health_data_consent_at__isnull=False,
                                           target_date__gte=now.date() - timedelta(days=2))
            .select_related('athlete__user').order_by('pk'))


def _month_left(goal, today):
    return 0 <= (goal.target_date - today).days <= MONTH_LEFT_DAYS


def _month_left_to_send(goal, today):
    return MONTH_LEFT_DAYS - MONTH_LEFT_SEND_DAYS < (goal.target_date - today).days <= MONTH_LEFT_DAYS


def _changes(goal, watch, state, today):
    """The changes since the last run saw this goal (watch), and whether the month-left mark has now been seen."""
    same = watch is not None and watch.revision == goals.revision(goal)
    before = watch.status if same else None
    status = state['status']
    found = []
    if status == 'reached' and before != 'reached':
        found.append('reached')
    if status == 'behind' and before == 'on_track':
        found.append('behind')
    month = _month_left(goal, today) and status not in ('reached', 'missed')
    saved_on = goal.updated_at.astimezone(rider_zone(goal.athlete)).date()
    if (month and _month_left_to_send(goal, today) and not (same and watch.month_left)
            and (goal.target_date - saved_on).days > MONTH_LEFT_DAYS):
        found.append('month_left')
    return found, month or (same and watch.month_left)


def _coaches(rider):
    return Athlete.objects.filter(role='coach', user__is_active=True, coached_athletes__athlete=rider,
                                  coached_athletes__status='active').exclude(pk=rider.pk).distinct().order_by('pk')


def _channels(recipient, rider):
    """(email, browser subscription ids) for a notice about the rider's goal; nothing if the recipient no longer may
    or wants to get it."""
    from .message_push import public_key

    own = recipient.pk == rider.pk
    if not (recipient.user and recipient.user.is_active and rider.user and rider.user.is_active
            and rider.has_health_consent):
        return False, []
    if not own and not (recipient.role == 'coach' and CoachAthlete.objects.filter(
            coach=recipient, athlete=rider, status='active').exists()):
        return False, []
    wants_email, wants_push = ((recipient.goal_notice_email, recipient.goal_notice_push) if own
                               else (recipient.coach_goal_email, recipient.coach_goal_push))
    email = bool(wants_email and recipient.email_verified_at and recipient.user.email and not recipient.all_emails_off)
    browsers = list(recipient.message_push_subscriptions.values_list('pk', flat=True)) if wants_push and public_key() else []
    return email, browsers


def _recipients(rider):
    return [rider, *_coaches(rider).select_related('user')]


def goal_path(goal, recipient):
    return '/performance/analysis#goal' if recipient.pk == goal.athlete_id else f'/coaching/{goal.athlete_id}#goal'


def _value(metric, value):
    if value is None:
        return None
    return f'{value:.2f} W/kg' if goals.per_kg(metric) else f'{round(value)} W'


def line(goal, event, current, recipient):
    """One sentence, answer first: whose goal, what changed, the current value and the target."""
    label = goal.get_metric_display()
    label = label if label in ('FTP', 'W/kg') else label[0].lower() + label[1:]
    whose = 'Your' if recipient.pk == goal.athlete_id else f"{goal.athlete.name}'s"
    now = _value(goal.metric, current)
    day = goal.target_date
    return (f"{whose} {label} goal {VERBS[event]}: {f'{now} now' if now else 'no current value'}, "
            f"target {_value(goal.metric, goal.target)} by {day.day} {day:%b %Y}.")


def _detect(goal, now):
    state = goals.progress(goal, goal.athlete, now)
    today = now.astimezone(rider_zone(goal.athlete)).date()
    watch = GoalWatch.objects.filter(goal=goal).first()
    found, month = _changes(goal, watch, state, today)
    return state, found, month


def due_count(goal, now):
    """How many notices a run at `now` would send for this goal (nothing is saved)."""
    if not goal.athlete.has_health_consent:
        return 0
    _, found, _ = _detect(goal, now)
    if not found:
        return 0
    reachable = sum(1 for recipient in _recipients(goal.athlete) if any(_channels(recipient, goal.athlete)))
    return len(found) * reachable


@transaction.atomic
def _claim(goal_id, now):
    """Under the rider's row lock (as a goal save takes it): note what changed, then claim each recipient's
    channels once. Returns how many notices were queued for a browser, the goal's revision, and {recipient: [(event,
    line, also queued for a browser)]} to email."""
    rider_id = PerformanceGoal.objects.filter(pk=goal_id).values_list('athlete_id', flat=True).first()
    if rider_id is None:
        return 0, None, {}
    rider = Athlete.objects.select_for_update(of=('self',)).select_related('user').get(pk=rider_id)
    goal = PerformanceGoal.objects.filter(pk=goal_id, athlete=rider).first()
    if goal is None or not rider.has_health_consent:
        return 0, None, {}
    goal.athlete = rider
    state, found, month = _detect(goal, now)
    revision = goals.revision(goal)
    GoalWatch.objects.update_or_create(goal=goal, defaults={'revision': revision, 'status': state['status'],
                                                            'month_left': month})
    count, emails = 0, {}
    base = settings.FRONTEND_URL.rstrip('/')
    for recipient in _recipients(rider) if found else []:
        email, browsers = _channels(recipient, rider)
        for event in found if email or browsers else []:
            notice = GoalNotice.objects.create(goal=goal, recipient=recipient, revision=revision, event=event,
                                               email_claimed=email, push_queued=bool(browsers))
            MessagePushDelivery.objects.bulk_create(MessagePushDelivery(
                goal_notice=notice, subscription_id=browser, kind='goal', next_attempt_at=now) for browser in browsers)
            count += bool(browsers)
            if email:
                emails.setdefault(recipient, []).append((event, line(goal, event, state['current'], recipient), bool(browsers)))
        if recipient in emails:
            emails[recipient].append((None, f'{base}{goal_path(goal, recipient)}', True))
    return count, revision, emails


def _may_email(goal_id, revision, recipient_id):
    """Just before each email: the goal unchanged since the claim, and the recipient still wanting email about it
    and allowed to see it (the rider's consent, an active coach link), as the account stands now."""
    goal = PerformanceGoal.objects.filter(pk=goal_id).select_related('athlete__user').first()
    recipient = Athlete.objects.filter(pk=recipient_id).select_related('user').first()
    if goal is None or recipient is None or goals.revision(goal) != revision:
        return None
    return recipient if _channels(recipient, goal.athlete)[0] else None


def send(goal_id, now):
    """Claim each change once per recipient and channel. As with the other reminders, an email whose outcome is
    unknown isn't sent again; browser alerts retry in the push queue. Returns how many notices were emailed or
    queued for a browser."""
    count, revision, emails = _claim(goal_id, now)
    failed = 0
    for recipient, lines in emails.items():
        recipient = _may_email(goal_id, revision, recipient.pk)
        if recipient is None:
            continue
        first_event = lines[0][0]
        body = [text for _, text, _ in lines] + ['', f'Manage notification settings at {settings_link()}']
        try:
            if not send_mail(f'{TITLES[first_event]} | SurgeIQ Lab', '\n'.join(body), None, [recipient.user.email]):
                failed += 1
                continue
        except Exception:  # one recipient's failure doesn't stop the others
            failed += 1
            continue
        count += sum(1 for event, _, queued in lines if event and not queued)
    if failed:
        raise RuntimeError(f'{failed} goal notice email(s) not sent')
    return count


def prune(now):
    """Forget what was seen of goals whose rider withdrew consent (consent back starts afresh), and old notices."""
    GoalWatch.objects.filter(goal__athlete__health_data_consent_at__isnull=True).delete()
    GoalNotice.objects.filter(created_at__lt=now - NOTICE_KEEP).delete()


def _still_holds(notice, state, today):
    status = state['status']
    if notice.event == 'month_left':
        return _month_left_to_send(notice.goal, today) and status not in ('reached', 'missed', 'no_consent')
    return status == notice.event


def push_payload(notice, recipient, now):
    """Recheck before delivering a queued browser alert: the goal unchanged since, the change still true, and the
    recipient still wanting it and allowed to see it (an active coach, with the rider's consent)."""
    if notice is None or notice.recipient_id != recipient.pk:
        return None
    goal = notice.goal
    rider = goal.athlete
    if goals.revision(goal) != notice.revision or not (rider.user and rider.user.is_active):
        return None
    if not _channels(recipient, rider)[1]:
        return None
    state = goals.progress(goal, recipient, now)
    if not _still_holds(notice, state, now.astimezone(rider_zone(rider)).date()):
        return None
    return json.dumps({'title': TITLES[notice.event], 'body': line(goal, notice.event, state['current'], recipient),
                       'url': goal_path(goal, recipient), 'tag': f'surgeiq-goal-{goal.pk}-{notice.event}'})
