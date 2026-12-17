"""Admin-only status of the scheduled background jobs (services/scheduler.py)."""
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import JobRun
from training.services import scheduler

RECENT_RUNS = 50


@api_view(['GET'])
def scheduled_jobs_view(request):
    athlete = current_athlete(request)
    if not athlete or athlete.role != 'admin':
        return Response({'detail': 'Only admin accounts can see the background jobs.'}, status=403)
    data = scheduler.status(timezone.now())
    runs = JobRun.objects.all()
    if request.query_params.get('job') in scheduler.JOBS:
        runs = runs.filter(job=request.query_params['job'])
    if request.query_params.get('outcome') in dict(JobRun.OUTCOMES):
        runs = runs.filter(outcome=request.query_params['outcome'])
    data['runs'] = list(runs.values('id', 'job', 'started_at', 'finished_at', 'outcome', 'output', 'error',
                                    'alerted', 'alert_due')[:RECENT_RUNS])
    return Response(data)
