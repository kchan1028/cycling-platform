"""A coach's private profile of one athlete: goals, limiters, injury history and
notes. Only that coach reads or writes it, and only while the link is active;
the athlete and other coaches never see it."""
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.models import CoachAthlete
from training.views.coach import _coach_or_none

FIELDS = tuple(CoachAthlete.PROFILE_LIMITS)


class ProfileInput(serializers.Serializer):
    goals = serializers.CharField(allow_blank=True, max_length=CoachAthlete.PROFILE_LIMITS['goals'], trim_whitespace=True)
    limiters = serializers.CharField(allow_blank=True, max_length=CoachAthlete.PROFILE_LIMITS['limiters'], trim_whitespace=True)
    injury_history = serializers.CharField(allow_blank=True, max_length=CoachAthlete.PROFILE_LIMITS['injury_history'],
                                           trim_whitespace=True)
    notes = serializers.CharField(allow_blank=True, max_length=CoachAthlete.PROFILE_LIMITS['notes'], trim_whitespace=True)
    # The version the form loaded (null before the first save), so a save from a stale tab is refused.
    expected_updated_at = serializers.DateTimeField(allow_null=True)


def _link(coach, athlete_id, lock=False):
    links = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active')
    return (links.select_for_update() if lock else links).first()


@api_view(['GET', 'PUT'])
def athlete_profile(request, athlete_id):
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts keep athlete profiles.'}, status=403)
    if request.method == 'GET':
        link = _link(coach, athlete_id)
        return Response(link.profile()) if link else Response({'detail': 'You do not coach this athlete.'}, status=404)

    data = ProfileInput(data=request.data)
    data.is_valid(raise_exception=True)
    values = data.validated_data
    with transaction.atomic():
        link = _link(coach, athlete_id, lock=True)
        if not link:
            return Response({'detail': 'You do not coach this athlete.'}, status=404)
        if values['expected_updated_at'] != link.profile_updated_at:
            return Response({'detail': 'This profile changed in another window. Reload it before saving.',
                             'profile': link.profile()}, status=409)
        for field in FIELDS:
            setattr(link, field, values[field])
        link.profile_updated_at = timezone.now()
        link.save(update_fields=[*FIELDS, 'profile_updated_at'])
    return Response(link.profile())
