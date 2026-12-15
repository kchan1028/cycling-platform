"""Calendar subscription links: a rider's own plan, or a coached athlete's for their coach, and the public
feed calendar apps fetch with the link's token (no sign-in, as calendar servers can't sign in)."""
from django.http import HttpResponse
from django.urls import reverse
from django.views.decorators.http import require_GET
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import CalendarFeed, CoachAthlete
from training.services import calendar_feed
from training.views.coach import _coach_or_none


def _manage(request, viewer, athlete, link=None):
    if request.method == 'POST':
        token = calendar_feed.issue(viewer, athlete, link)
        url = request.build_absolute_uri(reverse('calendar-feed', args=[token]))
        # The link is shown only now: the server keeps just its digest.
        return Response({'active': True, 'url': url, 'webcal_url': 'webcal://' + url.split('://', 1)[1]}, status=201)
    if request.method == 'DELETE':
        calendar_feed.remove(viewer, athlete)
        return Response({'active': False})
    feed = CalendarFeed.objects.filter(viewer=viewer, athlete=athlete).first()
    return Response({'active': bool(feed), 'created_at': feed.created_at.isoformat() if feed else None})


@api_view(['GET', 'POST', 'DELETE'])
def my_calendar_feed(request):
    """GET: whether the rider has a feed link. POST: a new link (any earlier one stops working). DELETE: turn it off."""
    athlete = current_athlete(request)
    return _manage(request, athlete, athlete)


@api_view(['GET', 'POST', 'DELETE'])
def coached_calendar_feed(request, athlete_id):
    """The same for a coach subscribing to an athlete they coach; the link stops when the coaching ends."""
    coach = _coach_or_none(request)
    if not coach:
        return Response({'detail': 'Coach access required.'}, status=403)
    link = CoachAthlete.objects.filter(coach=coach, athlete_id=athlete_id, status='active').select_related('athlete').first()
    if not link:
        return Response({'detail': 'You do not coach this athlete.'}, status=404)
    return _manage(request, coach, link.athlete, link)


@require_GET
def public_calendar_feed(request, token):
    # A plain Django view: calendar apps ask for text/calendar, which the API's content negotiation would refuse,
    # and the token in the link is the only credential.
    feed = calendar_feed.feed_for(token)
    if feed is None:
        return HttpResponse('Calendar not found.', status=404, content_type='text/plain; charset=utf-8')
    response = HttpResponse(calendar_feed.render(feed), content_type='text/calendar; charset=utf-8')
    response['Cache-Control'] = 'private, max-age=900'
    response['X-Robots-Tag'] = 'noindex'
    return response
