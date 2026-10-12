from django.db.models import Q

from ..models import Event


def matched_announcements_for(athlete):
    """Announcement events that belong on this athlete's own calendar: their
    home_location matches the announcement's target location, or they've
    explicitly joined it (e.g. found it via Browse Events from elsewhere)."""
    qs = Event.objects.filter(visibility='announcement')
    home_location = athlete.home_location.strip()
    if home_location:
        qs = qs.filter(Q(location__iexact=home_location) | Q(participants__athlete=athlete))
    else:
        qs = qs.filter(participants__athlete=athlete)
    return qs.distinct().order_by('event_date', 'id')
