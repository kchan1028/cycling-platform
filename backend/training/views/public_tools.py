"""Public, no-account endpoints for the public site's tools. Stateless: the
posted workout is validated, converted and returned — never stored."""
import re

from django.http import HttpResponse
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from training.services.exporters import blocking, fit
from training.services.workout_structure import StructureError, validate_structure


class PublicToolThrottle(AnonRateThrottle):
    rate = '30/min'


@api_view(['POST'])
@authentication_classes([])      # no session: nothing account-related happens here
@permission_classes([AllowAny])
@throttle_classes([PublicToolThrottle])
def public_fit_workout(request):
    """POST {name, structure, preview?} -> FIT workout file, or its workout_step
    messages as JSON when preview is true (used by the FIT guide)."""
    data = request.data if isinstance(request.data, dict) else {}
    name = str(data.get('name') or 'Workout').strip()[:40] or 'Workout'
    try:
        structure = validate_structure(data.get('structure'))
    except StructureError as exc:
        return Response({'detail': str(exc)}, status=400)

    workout = {'name': name, 'description': '', 'sport': 'cycling', 'scheduled_date': None, **structure}
    issues = fit.check(workout)
    if blocking(issues):
        return Response({'detail': ' '.join(i['message'] for i in blocking(issues)), 'issues': issues}, status=422)
    if data.get('preview'):
        return Response({'steps': fit.build_steps(workout), 'issues': issues})

    response = HttpResponse(fit.render(workout), content_type=fit.CONTENT_TYPE)
    slug = re.sub(r'[^A-Za-z0-9]+', '-', name).strip('-').lower() or 'workout'
    response['Content-Disposition'] = f'attachment; filename="{slug}.fit"'
    return response
