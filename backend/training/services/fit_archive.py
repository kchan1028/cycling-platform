"""Ride history import from a zip of FIT files, such as a Garmin Connect or Wahoo account export.

The upload is checked and unpacked at once: only .fit entries are kept (gzip-compressed, never written to
disk under names from the archive), one level of nested zips is opened (Garmin puts its files in zips inside
the export), and entry count, entry size and total unpacked size are capped, so a zip bomb is refused. The
files are then imported a batch at a time (`run_batch`), each with the same checks as a single FIT upload
(`fit_import.import_activity`). A file that overlaps a ride already on file is imported anyway and so lands in
the duplicate review, where the rider decides; the report says which files did that and why others were
skipped."""
import gzip
import hashlib
import time
import zipfile
import zlib
from datetime import timedelta
from pathlib import PurePosixPath
from tempfile import SpooledTemporaryFile

from django.db import transaction
from django.utils import timezone

from training.models import Activity, Athlete, FitArchiveFile, FitArchiveImport

from . import saved_recordings
from .duplicate_rides import probable
from .fit_import import ConsentRequired, FitImportError, import_activity

MAX_ARCHIVE_BYTES = 200 * 1024 * 1024        # the zip as uploaded
MAX_FILES = 1000                             # .fit entries in one zip
MAX_FILE_BYTES = 10 * 1024 * 1024            # one FIT file, the same limit as a single upload
MAX_UNPACKED_BYTES = 500 * 1024 * 1024       # every entry read, nested zips included
MAX_ENTRIES = 20000                          # entries of any kind, nested zips included
MAX_DIRECTORY_BYTES = 4 * 1024 * 1024        # one zip's central directory, loaded into memory to open it
FILES_PER_INSERT = 50                        # files held in memory at once while saving them
BATCH_SECONDS = 8                            # one request imports files for about this long
LEASE = timedelta(minutes=2)                 # longer than a batch; a dead request's lease lapses after it
CONSENT_MESSAGE = 'Turn on consent for training and heart-rate data in Profile before importing rides.'


class ArchiveError(Exception):
    """The zip can't be imported, with a plain message. Not a ValueError, so the handlers for unreadable
    entries (which catch ValueError) never swallow it."""


class _TooBig(Exception):
    pass


TOO_BIG = 'That zip unpacks to more than 500 MB. Split it into smaller zips.'
TOO_MANY = 'That zip has too many files in it. Split it into smaller zips.'
# Stored and deflated entries decompress at most a chunk at a time; bzip2 and LZMA readers can expand far more
# per read than asked for, so their entries aren't opened.
BOUNDED_METHODS = (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
UNREADABLE = (RuntimeError, NotImplementedError, zipfile.BadZipFile, zlib.error, OSError, EOFError, ValueError)


CHUNK = 1024 * 1024


class _Budget:
    """What may still be unpacked across the whole upload, nested zips included. Every chunk read is charged,
    whether or not the entry turns out to be usable, so damaged or oversized entries can't unpack more."""
    def __init__(self):
        self.bytes, self.entries = MAX_UNPACKED_BYTES, MAX_ENTRIES

    def spend(self, size):
        self.bytes -= size
        if self.bytes < 0:
            raise ArchiveError(TOO_BIG)


def _read(archive, info, limit, budget):
    """The entry's bytes, read in chunks so a size the zip lies about can't exceed `limit` or the budget."""
    out = SpooledTemporaryFile(max_size=MAX_FILE_BYTES)
    read = 0
    try:
        with archive.open(info) as entry:
            while True:
                # Charged before reading: a chunk that unpacks and then fails its CRC check still counts.
                budget.spend(CHUNK)
                chunk = entry.read(CHUNK)
                budget.bytes += CHUNK - len(chunk)
                if not chunk:
                    break
                read += len(chunk)
                if read > limit:
                    raise _TooBig
                out.write(chunk)
    except BaseException:
        out.close()
        raise
    out.seek(0)
    return out


def _open(source, budget):
    """A ZipFile, after checking from the end record alone that its directory is small enough to load: zipfile
    reads every entry header into memory when it opens a file. Uses zipfile's own end-record reader, which
    also understands zip64."""
    end = zipfile._EndRecData(source)
    if end is None:
        raise zipfile.BadZipFile
    if end[zipfile._ECD_ENTRIES_TOTAL] > budget.entries or end[zipfile._ECD_SIZE] > MAX_DIRECTORY_BYTES:
        raise ArchiveError(TOO_MANY)
    source.seek(0)
    archive = zipfile.ZipFile(source)
    # The end record's count can understate the directory; charge the entries actually listed.
    budget.entries -= len(archive.infolist())
    if budget.entries < 0:
        archive.close()
        raise ArchiveError(TOO_MANY)
    return archive


def _entries(upload, store):
    """[(name, sha256 | None, (offset, length) | None, skip reason)] for the .fit entries, and how many other
    entries were ignored. Each usable file is written gzip-compressed to `store` as soon as it's read, so
    at most one unpacked file is in memory at a time. Raises ArchiveError for a file that isn't a zip or a
    zip over the limits."""
    found, ignored, budget = [], 0, _Budget()

    def walk(archive, nested):
        nonlocal ignored
        for info in archive.infolist():
            if info.is_dir():
                continue
            name = PurePosixPath(info.filename.replace('\\', '/')).name[:255]
            lower = name.lower()
            if lower.endswith('.zip') and not nested:
                if info.compress_type not in BOUNDED_METHODS:
                    ignored += 1
                    continue
                try:
                    inner = _read(archive, info, MAX_UNPACKED_BYTES, budget)
                except _TooBig:
                    raise ArchiveError(TOO_BIG)
                except UNREADABLE:   # encrypted, unsupported or damaged
                    ignored += 1
                    continue
                with inner:
                    try:
                        with _open(inner, budget) as child:
                            walk(child, True)
                    except UNREADABLE:
                        ignored += 1
                continue
            if not lower.endswith('.fit'):
                ignored += 1
                continue
            if len(found) >= MAX_FILES:
                raise ArchiveError(f'That zip has more than {MAX_FILES:,} FIT files. Split it into smaller zips.')
            if info.flag_bits & 0x1:
                found.append((name, None, None, 'The file is password-protected.'))
                continue
            if info.compress_type not in BOUNDED_METHODS:
                found.append((name, None, None, 'The file is compressed in a way this import doesn’t support. '
                                          'Zip it again with standard compression.'))
                continue
            try:
                data = _read(archive, info, MAX_FILE_BYTES, budget)
            except _TooBig:
                found.append((name, None, None, 'The file is larger than 10 MB, the limit for one ride file.'))
                continue
            except UNREADABLE:
                found.append((name, None, None, 'The file is damaged in the zip and couldn’t be unpacked.'))
                continue
            with data:
                raw = data.read()
            packed = gzip.compress(raw, compresslevel=1, mtime=0)
            found.append((name, hashlib.sha256(raw).hexdigest(), (store.tell(), len(packed)), ''))
            store.write(packed)

    try:
        with _open(upload, budget) as archive:
            walk(archive, False)
    except UNREADABLE:
        raise ArchiveError('That file isn’t a zip archive. Choose a .zip of .FIT files.')
    if not found:
        raise ArchiveError('That zip has no .FIT files in it.')
    return found, ignored


def start(athlete, upload, filename, keep_files=False):
    """Unpacks the zip into a new import (replacing the rider's last finished report), or ArchiveError."""
    if upload.size > MAX_ARCHIVE_BYTES:
        raise ArchiveError('That zip is larger than 200 MB. Split it into smaller zips.')
    with SpooledTemporaryFile(max_size=MAX_FILE_BYTES) as store:
        entries, ignored = _entries(upload, store)
        return _create(athlete, filename, keep_files, ignored, entries, store)


def _create(athlete, filename, keep_files, ignored, entries, store):
    """Saves the import and its files, reading each file's compressed bytes back from `store` a batch at a time."""
    seen = set()
    with transaction.atomic():
        # The athlete row lock orders this with consent changes and other uploads, so one import runs at a time.
        locked = Athlete.objects.select_for_update().get(pk=athlete.pk)
        if not locked.has_health_consent:
            raise ConsentRequired(CONSENT_MESSAGE)
        if locked.fit_archive_imports.filter(status=FitArchiveImport.Status.RUNNING).exists():
            raise ArchiveError('A ride history import is already running. Wait for it to finish or stop it first.')
        locked.fit_archive_imports.all().delete()
        job = FitArchiveImport.objects.create(athlete=locked, archive_name=(filename or 'rides.zip')[-255:],
                                              keep_files=keep_files, ignored_entries=ignored)
        for first in range(0, len(entries), FILES_PER_INSERT):
            rows = []
            for name, digest, place, reason in entries[first:first + FILES_PER_INSERT]:
                if digest is not None and digest in seen:
                    place, reason = None, 'The same file appears earlier in this zip.'
                seen.add(digest)
                data = b''
                if place is not None:
                    store.seek(place[0])
                    data = store.read(place[1])
                rows.append(FitArchiveFile(
                    archive=job, name=name or 'ride.fit', reason=reason, data=data,
                    status=FitArchiveFile.Status.PENDING if place else FitArchiveFile.Status.SKIPPED))
            FitArchiveFile.objects.bulk_create(rows)
    return job


def _claim(job):
    """Takes the batch lease; False if another request holds it."""
    now = timezone.now()
    return FitArchiveImport.objects.filter(
        pk=job.pk, status=FitArchiveImport.Status.RUNNING,
    ).exclude(working_until__gt=now).update(working_until=now + LEASE) == 1


def _overlaps_a_ride(ride):
    """Whether the new ride overlaps another of the rider's records, so the duplicate review lists the pair."""
    near = (Activity.objects.filter(athlete_id=ride.athlete_id, duplicate_of__isnull=True,
                                    started_at__gte=ride.started_at - timedelta(days=2),
                                    started_at__lte=ride.started_at + timedelta(seconds=ride.duration_seconds or 0,
                                                                                minutes=2))
            .exclude(pk=ride.pk))
    return any(probable(ride, other) for other in near)


class _Cancelled(Exception):
    pass


def _import_one(job, athlete, item):
    """Imports one waiting file and records its outcome, together, so a request that dies mid-file leaves it
    waiting. Raises _Cancelled (rolled back) if the rider stopped the import meanwhile."""
    data = gzip.decompress(bytes(item.data))
    reason, activity = '', None
    with transaction.atomic():
        try:
            activity, outcome = import_activity(athlete, data, item.name, force=True)
        except ConsentRequired:
            raise
        except FitImportError as exc:
            status, reason = FitArchiveFile.Status.SKIPPED, str(exc)[:255]
        else:
            if outcome == 'same_file':
                status, reason = FitArchiveFile.Status.SKIPPED, 'This ride is already on file (the same file was imported before).'
            else:
                status = FitArchiveFile.Status.REVIEW if _overlaps_a_ride(activity) else FitArchiveFile.Status.IMPORTED
                if job.keep_files:
                    try:
                        saved_recordings.keep(activity, data, item.name)
                    except saved_recordings.RecordingError as exc:
                        reason = f'The ride is imported, but the file wasn’t kept: {exc}'[:255]
        updated = FitArchiveFile.objects.filter(pk=item.pk, status=FitArchiveFile.Status.PENDING).update(
            status=status, reason=reason, activity=activity, data=b'')
        if not updated:
            raise _Cancelled


def _stop(job, reason):
    job.files.filter(status=FitArchiveFile.Status.PENDING).update(
        status=FitArchiveFile.Status.SKIPPED, reason='Not imported: the import stopped.', data=b'')
    FitArchiveImport.objects.filter(pk=job.pk).update(
        status=FitArchiveImport.Status.STOPPED, stop_reason=reason[:255], finished_at=timezone.now(), working_until=None)


def run_batch(job, seconds=BATCH_SECONDS):
    """Imports waiting files for about `seconds` (at least one), then returns. Does nothing if another request
    is importing this archive's files right now. Finishes the import when no file is left."""
    if not _claim(job):
        return
    deadline = time.monotonic() + seconds
    try:
        while True:
            item = job.files.filter(status=FitArchiveFile.Status.PENDING).only('id', 'name', 'data').first()
            if item is None:
                FitArchiveImport.objects.filter(pk=job.pk, status=FitArchiveImport.Status.RUNNING).update(
                    status=FitArchiveImport.Status.DONE, finished_at=timezone.now())
                return
            athlete = Athlete.objects.get(pk=job.athlete_id)   # current FTP and zones for the ride's efforts
            try:
                _import_one(job, athlete, item)
            except ConsentRequired:
                _stop(job, CONSENT_MESSAGE)
                return
            except _Cancelled:
                return
            if time.monotonic() >= deadline:
                return
    finally:
        FitArchiveImport.objects.filter(pk=job.pk).update(working_until=None)


def stop(job):
    """The rider stopped the import: files not yet imported are listed as not imported."""
    if job.status == FitArchiveImport.Status.RUNNING:
        _stop(job, 'You stopped the import.')


def report(job):
    """What the page shows: progress counts and each handled file's outcome, or None if the import was
    deleted meanwhile (dismissed, replaced, or consent withdrawn)."""
    try:
        job.refresh_from_db(fields=['status', 'stop_reason', 'finished_at'])
    except FitArchiveImport.DoesNotExist:
        return None
    counts = {status: 0 for status in FitArchiveFile.Status.values}
    files = []
    for item in job.files.select_related('activity').defer('data'):
        counts[item.status] += 1
        if item.status != FitArchiveFile.Status.PENDING:
            ride = item.activity
            files.append({'name': item.name, 'status': item.status, 'reason': item.reason,
                          'activity': {'id': ride.id, 'name': ride.name, 'started_at': ride.started_at.isoformat()}
                          if ride else None})
    return {
        'id': job.id, 'archive_name': job.archive_name, 'status': job.status, 'stop_reason': job.stop_reason,
        'keep_files': job.keep_files, 'created_at': job.created_at.isoformat(),
        'finished_at': job.finished_at.isoformat() if job.finished_at else None,
        'total': sum(counts.values()), 'remaining': counts['pending'], 'imported': counts['imported'],
        'review': counts['review'], 'skipped': counts['skipped'], 'ignored_entries': job.ignored_entries,
        'files': files,
    }
