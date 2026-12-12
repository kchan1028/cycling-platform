from datetime import timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db import transaction
from django.utils import timezone

from ..models import Challenge, ChallengeRegistration, Workout
from .gamification import TRACKS


def rider_today(zone_name):
    """Today's date in the rider's IANA time zone (sent by their browser), or UTC."""
    try:
        zone = ZoneInfo(zone_name) if isinstance(zone_name, str) and zone_name else dt_timezone.utc
    except (ValueError, ZoneInfoNotFoundError):
        zone = dt_timezone.utc
    return timezone.now().astimezone(zone).date()


class ChallengeEnded(ValueError):
    pass


def create_challenge(athlete, data):
    return Challenge.objects.create(creator=athlete, **data)


def set_registration(event, athlete, *, joining, today):
    with transaction.atomic():
        event = Challenge.objects.select_for_update().get(pk=event.pk)
        if joining:
            if event.ends_on < today:
                raise ChallengeEnded('This challenge has ended.')
            ChallengeRegistration.objects.get_or_create(challenge=event, athlete=athlete, defaults={'joined_on': today})
        else:
            event.registrations.filter(athlete=athlete).delete()
    return event


def challenge_summary(event, athlete, today):
    return {
        'id': event.pk, 'name': event.name, 'description': event.description,
        'track': event.track, 'starts_on': event.starts_on, 'ends_on': event.ends_on,
        'status': 'upcoming' if today < event.starts_on else 'ended' if today > event.ends_on else 'active',
        'participant_count': event.registrations.count(),
        'registered': event.registrations.filter(athlete=athlete).exists(),
        'is_creator': event.creator_id == athlete.pk,
    }


# The furthest-ahead time zone in use (UTC+14): its date is the latest date anywhere.
LATEST_UTC_OFFSET = timedelta(hours=14)


def latest_date_anywhere():
    return (timezone.now() + LATEST_UTC_OFFSET).date()


def challenge_leaderboard(event, athlete):
    # Scored up to the latest date anywhere, not the viewer's date, so every
    # viewer sees the same standings and nobody's completed ride is cut off.
    today = latest_date_anywhere()
    participants = list(event.registrations.select_related('athlete').order_by('joined_at', 'pk'))
    # Publish only display names and challenge scores, never private profile or ride data.
    types = {kind: key for key, _, kinds, _ in TRACKS for kind in kinds if event.track in ('all', key)}
    rows = Workout.objects.filter(
        athlete_id__in=[p.athlete_id for p in participants], completion_confirmed=True,
        status='completed', duration_minutes__gt=0, workout_type__in=types,
        scheduled_date__gte=event.starts_on,
        scheduled_date__lte=min(event.ends_on, today),
    ).values('athlete_id', 'scheduled_date', 'workout_type')
    joined = {p.athlete_id: max(event.starts_on, p.joined_on or p.joined_at.date()) for p in participants}
    scores = {p.athlete_id: set() for p in participants}
    for row in rows:
        if row['scheduled_date'] >= joined[row['athlete_id']]:
            scores[row['athlete_id']].add((row['scheduled_date'], types[row['workout_type']]))
    entries = [{
        'registration_id': p.pk, 'name': p.athlete.name,
        'is_you': p.athlete_id == athlete.pk,
        'xp': len(scores[p.athlete_id]) * 25,
    } for p in participants]
    entries.sort(key=lambda row: -row['xp'])
    for index, entry in enumerate(entries):
        entry['rank'] = index + 1 if index == 0 or entry['xp'] != entries[index - 1]['xp'] else entries[index - 1]['rank']
    return entries
