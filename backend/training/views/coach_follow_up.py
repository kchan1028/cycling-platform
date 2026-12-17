"""A coach's follow-up queue (services/coach_follow_up.py): read it, mark items reviewed or reopen them."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.models import CoachAthlete
from training.services import coach_follow_up
from training.views.coach import _coach_or_none, athlete_labels


@api_view(['GET', 'POST'])
def follow_up(request):
    """GET: the queue, by athlete. POST {athlete_id, key, reviewed}: marks one item reviewed
    (true) or reopens it (false), for this coach only."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Only coach accounts have a follow-up queue.'}, status=403)
    if request.method == 'GET':
        return Response({'days': coach_follow_up.FOLLOW_UP_DAYS,
                         'athletes': coach_follow_up.queue(coach, athlete_labels(coach))})

    data = request.data if isinstance(request.data, dict) else {}
    athlete_id, key, reviewed = data.get('athlete_id'), data.get('key'), data.get('reviewed')
    if type(athlete_id) is not int or not isinstance(key, str) or type(reviewed) is not bool:
        return Response({'detail': 'Send athlete_id, key and reviewed (true or false).'}, status=400)
    # Only an accepted (active) link grants a coach any access to the athlete.
    link = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active') \
        .select_related('athlete', 'coach').first()
    if not link:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    item = coach_follow_up.mark(link, key, reviewed)
    if item is None:
        return Response({'detail': 'That item is no longer in the queue.'}, status=404)
    return Response(item)
