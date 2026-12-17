"""An active coach writes or clears the short note on an athlete's goal or power profile limiter. The limiter note
needs the athlete's training data consent, as the power profile does; the goal note needs a goal. A save carries
the version it was made from (and, for the goal note, the goal's revision), so one from an older copy (two
coaches at once, or a goal changed since) is refused."""
from django.db import transaction
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.models import Athlete, CoachExplanation, PerformanceGoal
from training.services import goals
from training.services.coach_explanations import explanation
from training.views.coach import _coach_or_none, _coached_athlete_or_none, _link_still_active


class ExplanationInput(serializers.Serializer):
    # Blank clears the note.
    body = serializers.CharField(allow_blank=True, max_length=CoachExplanation.MAX_LENGTH, trim_whitespace=True)
    # The note's updated_at when the form opened; null when there was none.
    expected_updated_at = serializers.CharField(allow_null=True, max_length=40)
    # For the goal note: the goal's revision the coach saw, so a note isn't saved onto a goal set since.
    goal_revision = serializers.CharField(required=False, allow_null=True, max_length=32)


@api_view(['PUT'])
def coach_explanation(request, athlete_id, topic):
    """PUT {body, expected_updated_at, goal_revision (goal note)}: saves the note (a blank body removes it) and returns {note}."""
    if topic not in dict(CoachExplanation.TOPICS):
        return Response({'detail': 'Unknown note.'}, status=404)
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coaches can write this note.'}, status=403)
    if not _coached_athlete_or_none(coach, athlete_id):
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    form = ExplanationInput(data=request.data)
    form.is_valid(raise_exception=True)
    body, expected = form.validated_data['body'], form.validated_data['expected_updated_at']
    with transaction.atomic():
        # The athlete row lock orders this with a goal removal, so a note never outlives its goal.
        athlete = Athlete.objects.select_for_update().get(pk=athlete_id)
        if not _link_still_active(coach, athlete):
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        if topic == 'limiter' and not athlete.has_health_consent:
            return Response({'detail': 'This athlete hasn’t given training data consent, so their power profile '
                                       'isn’t shared.'}, status=403)
        if topic == 'goal':
            goal = PerformanceGoal.objects.filter(athlete=athlete).first()
            if not goal or goals.revision(goal) != form.validated_data.get('goal_revision'):
                return Response({'detail': 'The goal was changed or removed since you opened the note. It now shows the '
                                           'latest goal; write the note again if it still fits.'}, status=409)
        note = CoachExplanation.objects.filter(athlete=athlete, topic=topic).first()
        if (note.updated_at.isoformat() if note else None) != (expected or None):
            return Response({'detail': 'This note was changed by another coach. It now shows the latest version; '
                                       'change it again if you still need to.',
                             'note': explanation(athlete, topic, coach)}, status=409)
        if not body:
            if note:
                note.delete()
        else:
            note = note or CoachExplanation(athlete=athlete, topic=topic)
            note.body, note.written_by = body, coach
            note.save()
    return Response({'note': explanation(athlete, topic, coach)})
