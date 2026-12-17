"""A coach's short note on the athlete's goal or power profile limiter, as the rider and their active coaches see it
(views/coach_explanations.py writes it)."""
from training.models import CoachExplanation


def explanation(athlete, topic, viewer):
    """The note on one topic with who wrote it and when, or None. by_you tells the coach who wrote it apart."""
    note = CoachExplanation.objects.filter(athlete=athlete, topic=topic).select_related('written_by').first()
    if not note:
        return None
    return {'body': note.body, 'by': note.written_by.name if note.written_by else None,
            'by_you': note.written_by_id == viewer.pk, 'updated_at': note.updated_at.isoformat()}
