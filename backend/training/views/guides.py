"""Read marks for the in-app guides, kept on the rider's account so they follow
the rider to every device, and the setup steps worked out on the server."""
import json
from pathlib import Path

from django.db import transaction
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import Athlete
from training.services import setup_steps

# The guides Learn can mark read: the in-app setup guides by slug and the library's
# public guides by path. Kept in step with frontend/src/pages/learn/guideContent.ts
# by a frontend unit test (guideCatalog.test.ts), so an account only ever holds real guides.
_CATALOG = json.loads((Path(__file__).resolve().parent.parent / 'guide_catalog.json').read_text())
GUIDE_KEYS = frozenset(_CATALOG['in_app']) | frozenset(_CATALOG['library'])


@api_view(['POST'])
def mark_read(request):
    """Adds the guides in `keys` to the rider's read marks; returns every mark."""
    keys = request.data.get('keys') if isinstance(request.data, dict) else None
    if not isinstance(keys, list) or not keys or len(keys) > len(GUIDE_KEYS) \
            or not all(isinstance(key, str) and key in GUIDE_KEYS for key in keys):
        return Response({'detail': 'Send the guides read as a list of guide keys.'}, status=400)
    athlete = current_athlete(request)
    with transaction.atomic():
        # Locked so two tabs marking different guides at once both keep their mark.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        marks = [key for key in (locked.guides_read or []) if isinstance(key, str)]
        added = [key for key in dict.fromkeys(keys) if key not in marks]
        if added:
            locked.guides_read = marks + added
            locked.save(update_fields=['guides_read'])
    return Response({'guides_read': locked.guides_read or []})


@api_view(['GET'])
def setup_status(request):
    """The setup steps worked out on the server ({'done', 'power_profile'}, services/setup_steps.py)."""
    return Response(setup_steps.status(current_athlete(request)))
