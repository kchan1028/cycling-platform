"""The rider's own benchmarks (services/benchmarks.py): the ones they can pick, and every attempt at one."""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.services.benchmarks import KINDS, benchmark_options, benchmark_progress

CONSENT_NEEDED = 'Turn on training data consent in My profile to see your benchmarks.'


@api_view(['GET'])
def benchmarks(request):
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    return Response({'benchmarks': benchmark_options(athlete)})


@api_view(['GET'])
def benchmark_detail(request, kind):
    athlete = current_athlete(request)
    if not athlete.has_health_consent:
        return Response({'detail': CONSENT_NEEDED}, status=403)
    key = request.query_params.get('key', '').strip()
    if kind not in KINDS or not key:
        return Response({'detail': 'Choose a climb, route or saved interval.'}, status=400)
    progress = benchmark_progress(athlete, kind, key)
    if progress is None:
        return Response({'detail': 'No counted rides have this benchmark.'}, status=404)
    return Response(progress)
