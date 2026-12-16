"""Ride history import from a zip of FIT files: the rider uploads the zip, the page imports it a batch at a
time and shows progress, then the report stays until the rider dismisses it (services/fit_archive.py)."""
from django.shortcuts import get_object_or_404
from rest_framework.decorators import api_view
from rest_framework.response import Response

from training.auth import current_athlete
from training.models import FitArchiveImport
from training.services import fit_archive
from training.services.fit_import import ConsentRequired


@api_view(['GET', 'POST'])
def fit_archive_imports(request):
    """GET: the rider's latest import, or null. POST (file, keep_files): starts importing a zip."""
    athlete = current_athlete(request)
    if request.method == 'GET':
        job = athlete.fit_archive_imports.order_by('-created_at', '-id').first()
        return Response({'import': fit_archive.report(job) if job else None})
    if not athlete.has_health_consent:
        return Response({'detail': fit_archive.CONSENT_MESSAGE}, status=403)
    upload = request.FILES.get('file')
    if not upload:
        return Response({'detail': 'Attach a .zip of FIT files as file.'}, status=400)
    if not upload.name.lower().endswith('.zip'):
        return Response({'detail': 'Only .zip files are accepted. Upload a single ride as a .FIT file instead.'}, status=400)
    keep = str(request.data.get('keep_files', '')).lower() in ('1', 'true')
    try:
        job = fit_archive.start(athlete, upload, upload.name, keep_files=keep)
    except ConsentRequired as exc:
        return Response({'detail': str(exc)}, status=403)
    except fit_archive.ArchiveError as exc:
        return Response({'detail': str(exc)}, status=400)
    return Response({'import': fit_archive.report(job)}, status=201)


@api_view(['POST'])
def continue_fit_archive_import(request, pk):
    """Imports the next batch of files and returns the progress."""
    job = get_object_or_404(FitArchiveImport, pk=pk, athlete=current_athlete(request))
    fit_archive.run_batch(job)
    return Response({'import': fit_archive.report(job)})


@api_view(['POST', 'DELETE'])
def fit_archive_import(request, pk):
    """POST: stops a running import (its report stays). DELETE: dismisses the report, stopping it if running."""
    job = get_object_or_404(FitArchiveImport, pk=pk, athlete=current_athlete(request))
    if request.method == 'DELETE':
        job.delete()
        return Response(status=204)
    fit_archive.stop(job)
    return Response({'import': fit_archive.report(job)})
