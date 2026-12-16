"""A rider's zip of FIT files being imported in batches (services/fit_archive.py), and its report."""
from django.db import models


class FitArchiveImport(models.Model):
    """One uploaded zip of FIT files. Its files are imported a batch at a time; the rows stay as the report
    until the rider dismisses it or starts another import. A rider has at most one running at a time."""
    class Status(models.TextChoices):
        RUNNING = 'running', 'Running'
        DONE = 'done', 'Done'
        STOPPED = 'stopped', 'Stopped'

    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='fit_archive_imports')
    archive_name = models.CharField(max_length=255)
    keep_files = models.BooleanField(default=False)   # keep each imported file with its ride
    status = models.CharField(max_length=7, choices=Status.choices, default=Status.RUNNING)
    stop_reason = models.CharField(max_length=255, blank=True)
    ignored_entries = models.PositiveIntegerField(default=0)   # entries in the zip that aren't .fit files
    # A batch request holds this lease, so two tabs can't import the same files at once; it lapses if the
    # request dies, so the next request resumes.
    working_until = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)


class FitArchiveFile(models.Model):
    """One .fit entry of an archive: waiting with its bytes (gzip-compressed), or its outcome once imported.
    The bytes are cleared when the file has been handled."""
    class Status(models.TextChoices):
        PENDING = 'pending', 'Waiting'
        IMPORTED = 'imported', 'Imported'
        REVIEW = 'review', 'Imported, overlaps a ride on file'
        SKIPPED = 'skipped', 'Skipped'

    archive = models.ForeignKey(FitArchiveImport, on_delete=models.CASCADE, related_name='files')
    name = models.CharField(max_length=255)
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    reason = models.CharField(max_length=255, blank=True)   # why it was skipped, or why the file wasn't kept
    activity = models.ForeignKey('Activity', null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    data = models.BinaryField(default=bytes)

    class Meta:
        ordering = ['id']
