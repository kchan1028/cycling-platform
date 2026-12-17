"""A coach's follow-up queue: what to look at across their active athletes, by athlete.

Items come from the same rules as the daily coach email and the team table, over the
last FOLLOW_UP_DAYS finished days (check-ins: today too):
- check-in flags, from the day each appeared (health data: only with the athlete's consent),
- key sessions scheduled and not ridden: a hard session, or one this coach assigned,
- key sessions ridden with work well below target (ride data: only with consent).
Each coach marks items reviewed for themselves (FollowUpReview); nothing else changes.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Q

from training.models import Athlete, CoachAthlete, FollowUpReview
from .challenges import athlete_today
from .check_in_flags import flag_starts
from .team_workout_quality import missed_key_sessions, workout_quality

FOLLOW_UP_DAYS = 14
# Items that rest on health data: check-ins and ride grades.
HEALTH_KEYS = ('check_in:', 'below_target:')


def _item(key, kind, day, text, ride_id=None):
    return {'key': key, 'kind': kind, 'date': day if isinstance(day, str) else day.isoformat(),
            'text': text, 'ride_id': ride_id}


def athlete_items(athlete, coach):
    """This athlete's items for this coach, newest first, without review state."""
    today = athlete_today(athlete)
    first = today - timedelta(days=FOLLOW_UP_DAYS)
    items = []
    if athlete.has_health_consent:
        items += [_item(f"check_in:{flag['kind']}:{day.isoformat()}", 'check_in', day, flag['message'])
                  for day, flag in flag_starts(athlete, first, today)]
        quality = workout_quality(athlete, coach, today, days=FOLLOW_UP_DAYS)
        for row in quality['under_target']:
            metric = 'power' if row['metric'] == 'power' else 'heart rate'
            items.append(_item(f"below_target:{row['workout_id']}", 'below_target', row['date'],
                               f"{row['workout']}: {row['below_percent']}% of work time below the {metric} target.",
                               ride_id=row['ride_id']))
    items += [_item(f'missed:{w.id}', 'missed', w.scheduled_date, f'Missed {w.name} ({w.duration_minutes} min).')
              for w in missed_key_sessions(athlete, coach, first, today - timedelta(days=1))]
    return sorted(items, key=lambda item: item['date'], reverse=True)


def queue(coach, labels):
    """[{athlete, items}] for the coach's active athletes with something in the queue, by name.
    Each item carries reviewed_at: when this coach marked it reviewed, or None while open."""
    links = CoachAthlete.objects.filter(coach=coach, status='active').select_related('athlete') \
        .prefetch_related('follow_up_reviews').order_by('athlete__name')
    groups = []
    for link in links:
        athlete = link.athlete
        reviewed = {review.key: review.reviewed_at.isoformat() for review in link.follow_up_reviews.all()}
        items = [item | {'reviewed_at': reviewed.get(item['key'])} for item in athlete_items(athlete, coach)]
        if items:
            groups.append({'athlete': {'id': athlete.id, 'label': labels.get(athlete.id, athlete.name)}, 'items': items})
    return groups


def mark(link, key, reviewed):
    """Marks one of the athlete's current items reviewed, or reopens it. Returns the item, or None
    when the key isn't in the queue now (marking only; reopening always succeeds)."""
    if not reviewed:
        link.follow_up_reviews.filter(key=key).delete()
        return {'key': key, 'reviewed_at': None}
    with transaction.atomic():
        # Locked as consent withdrawal locks it, so a mark checked against data that is being
        # deleted can't be saved after that deletion's clean-up (forget_health_reviews).
        athlete = Athlete.objects.select_for_update().get(pk=link.athlete_id)
        if key not in {item['key'] for item in athlete_items(athlete, link.coach)}:
            return None
        review, _ = link.follow_up_reviews.get_or_create(key=key)
    return {'key': key, 'reviewed_at': review.reviewed_at.isoformat()}


def forget_health_reviews(athlete):
    """Every coach's marks on this athlete's check-in and ride items, deleted with that data
    when the athlete withdraws consent."""
    on_health_data = Q()
    for prefix in HEALTH_KEYS:
        on_health_data |= Q(key__startswith=prefix)
    FollowUpReview.objects.filter(link__athlete=athlete).filter(on_health_data).delete()
