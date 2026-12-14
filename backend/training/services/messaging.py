"""The accepted relationships and audiences that can access each message."""
from django.db.models import Q

from training.models import CoachAthlete, TeamAnnouncement


def links_for(viewer):
    owned = Q(athlete=viewer)
    if viewer.role == 'coach':
        owned |= Q(coach=viewer)
    return CoachAthlete.objects.filter(owned, status='active', coach__role='coach')


def announcements_for(viewer):
    allowed = Q(recipients__in=links_for(viewer).filter(athlete=viewer))
    if viewer.role == 'coach':
        allowed |= Q(coach=viewer)
    return TeamAnnouncement.objects.filter(allowed).distinct()
