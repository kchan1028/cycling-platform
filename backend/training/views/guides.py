"""Read marks for the in-app guides, kept on the rider's account so they follow
the rider to every device."""
import re

from django.db import transaction
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete

# An in-app guide slug ("set-ftp") or a public guide path ("/guides/ftp-test").
# The six in-app setup guides (frontend/src/pages/learn/guideContent.ts) by slug,
# and public guides by path.
IN_APP_GUIDES = {'bring-in-rides', 'set-ftp', 'read-today', 'plan-week', 'send-to-device', 'read-a-ride'}
PUBLIC_GUIDE = re.compile(r'^/guides/[a-z0-9][a-z0-9-]{0,79}/$')


def _is_guide_key(key):
    return isinstance(key, str) and (key in IN_APP_GUIDES or bool(PUBLIC_GUIDE.match(key)))
# Far more than the guides there are. A full account keeps its marks: new ones are
# saved while there is room and refused (409) once there is none, never by dropping old ones.
MAX_MARKS = 500


@api_view(['POST'])
def mark_read(request):
    """Adds the guides in `keys` to the rider's read marks; returns every mark."""
    keys = request.data.get('keys') if isinstance(request.data, dict) else None
    if not isinstance(keys, list) or not keys or len(keys) > MAX_MARKS \
            or not all(_is_guide_key(key) for key in keys):
        return Response({'detail': 'Send the guides read as a list of guide keys.'}, status=400)
    athlete = current_athlete(request)
    with transaction.atomic():
        # Locked so two tabs marking different guides at once both keep their mark.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        marks = [key for key in (locked.guides_read or []) if isinstance(key, str)]
        added = [key for key in dict.fromkeys(keys) if key not in marks]
        room = MAX_MARKS - len(marks)
        if added and room <= 0:
            return Response({'detail': 'This account keeps no more guide marks.'}, status=409)
        added = added[:room]   # as many as fit; the browser keeps the rest
        if added:
            locked.guides_read = marks + added
            locked.save(update_fields=['guides_read'])
    return Response({'guides_read': locked.guides_read or []})
