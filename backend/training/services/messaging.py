"""The accepted relationships and audiences that can access each message."""
from django.db import IntegrityError, transaction
from django.db.models import Count, F, OuterRef, Q, Subquery, Value
from django.db.models.functions import Coalesce

from training.models import CoachAthlete, CoachNote, MessageRead, TeamAnnouncement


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


def _others(viewer):
    """Messages the viewer did not send. A coach's own notes and an athlete's own replies are excluded."""
    return Q(from_coach=True, link__coach_id=viewer.pk) | Q(from_coach=False, link__athlete_id=viewer.pk)


def thread_unread_counts(viewer, links):
    link_ids = [link.pk for link in links]
    if not link_ids:
        return {}
    cursor = MessageRead.objects.filter(viewer=viewer, link_id=OuterRef('link_id')).values('last_read_id')[:1]
    rows = (CoachNote.objects.filter(link_id__in=link_ids).exclude(_others(viewer))
            .annotate(cursor=Coalesce(Subquery(cursor), Value(0)))
            .filter(pk__gt=F('cursor'))
            .values('link_id').annotate(total=Count('pk')))
    counts = {link_id: 0 for link_id in link_ids}
    counts.update({row['link_id']: row['total'] for row in rows})
    return counts


def announcements_unread(viewer):
    cursor = MessageRead.objects.filter(viewer=viewer, link__isnull=True).values_list('last_read_id', flat=True).first() or 0
    return announcements_for(viewer).exclude(coach=viewer).filter(pk__gt=cursor).count()


def mark_read(viewer, link, latest_id):
    """Advance one person's cursor. Opening the latest page is what marks those messages read."""
    if not latest_id:
        return
    with transaction.atomic():
        try:
            row, created = MessageRead.objects.get_or_create(viewer=viewer, link=link, defaults={'last_read_id': latest_id})
        except IntegrityError:
            row = MessageRead.objects.get(viewer=viewer, link=link)
            created = False
        if not created and row.last_read_id < latest_id:
            MessageRead.objects.filter(pk=row.pk, last_read_id__lt=latest_id).update(last_read_id=latest_id)
