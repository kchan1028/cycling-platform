"""The rider's original FIT file for a ride, kept privately when they ask, so ride analysis (the timeline,
saved intervals and sensor corrections) reopens from it on later visits without uploading it again. Stored
gzip-compressed in the database, within a per-rider cap; deleted with the ride."""
import gzip
import hashlib
from datetime import timedelta

from django.db import transaction
from django.db.models import Sum

from training.models import Activity, Athlete, SavedRecording

from .activity_matching import DUPLICATE_WINDOW, _sport_family
from .fit_import import FitImportError, _sport_type, _summary

MAX_STORED_BYTES = 100 * 1024 * 1024   # compressed, per rider
MIN_OVERLAP = 0.5                      # of the shorter of file and ride, for a file attached to a ride


class RecordingError(ValueError):
    """The file can't be kept, with a plain message."""


def _matches(ride, data, digest):
    """Whether the file is a recording of this ride: the very file it was imported from, or (for a ride from
    Strava or Wahoo) a recording that starts within a couple of minutes of it or overlaps half of it."""
    if ride.source_file_sha256:
        return digest == ride.source_file_sha256
    try:
        sessions, *_ = _summary(data)
    except FitImportError as exc:
        raise RecordingError(str(exc)) from exc
    session = next((s for s in sessions if s.get('sport') == 'cycling'), sessions[0])
    if _sport_family(_sport_type(session)) != _sport_family(ride.sport_type):
        return False   # a run or swim recorded at the same time isn't this ride
    started = session.get('start_time')
    # Elapsed time, pauses included, so a ride with a long stop still covers the time it spans.
    seconds = session.get('total_elapsed_time') or session.get('total_timer_time') or 0
    if started is None or not isinstance(seconds, (int, float)):
        return False
    if abs(started - ride.started_at) <= DUPLICATE_WINDOW:
        return True
    overlap = (min(started + timedelta(seconds=seconds), ride.started_at + timedelta(seconds=ride.duration_seconds))
               - max(started, ride.started_at)).total_seconds()
    return overlap / max(1, min(seconds, ride.duration_seconds)) >= MIN_OVERLAP


def keep(ride, data, filename):
    """Keeps `data` as the ride's original FIT recording (replacing one kept before), or RecordingError."""
    digest = hashlib.sha256(data).hexdigest()
    if not _matches(ride, data, digest):
        raise RecordingError('That FIT file isn’t a recording of this ride.')
    stored = gzip.compress(data, mtime=0)
    with transaction.atomic():
        # The athlete row lock orders this with consent changes and other uploads, so the cap holds.
        athlete = Athlete.objects.select_for_update().get(pk=ride.athlete_id)
        if not athlete.has_health_consent:
            raise RecordingError('Turn on consent for training and heart-rate data in Profile before keeping ride files.')
        if not Activity.objects.filter(pk=ride.pk).exists():
            raise RecordingError('Ride not found.')
        used = (SavedRecording.objects.filter(activity__athlete=athlete).exclude(activity=ride)
                .aggregate(total=Sum('stored_bytes'))['total'] or 0)
        if used + len(stored) > MAX_STORED_BYTES:
            raise RecordingError('Your saved ride files are full (100 MB). Remove some before keeping another.')
        SavedRecording.objects.update_or_create(activity=ride, defaults={
            'filename': (filename or 'ride.fit')[-255:], 'sha256': digest, 'size_bytes': len(data),
            'stored_bytes': len(stored), 'data': stored})


def load(ride):
    """(file as uploaded, filename) of the ride's kept FIT file, read together, or None."""
    saved = SavedRecording.objects.filter(activity=ride).only('data', 'filename').first()
    return (gzip.decompress(bytes(saved.data)), saved.filename) if saved else None


def data_for(ride):
    """The ride's kept FIT file as uploaded, or None."""
    kept = load(ride)
    return kept[0] if kept else None


def summary(ride):
    """{filename, sha256, size_bytes, created_at} of the kept file, or None."""
    saved = SavedRecording.objects.filter(activity=ride).defer('data').first()
    return {'filename': saved.filename, 'sha256': saved.sha256, 'size_bytes': saved.size_bytes,
            'created_at': saved.created_at.isoformat()} if saved else None


def remove(ride):
    """Deletes the kept file; True if there was one."""
    return SavedRecording.objects.filter(activity=ride).delete()[0] > 0
