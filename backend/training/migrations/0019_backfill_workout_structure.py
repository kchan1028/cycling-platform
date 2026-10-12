"""Fills the canonical `structure` on existing templates, plan items and
workouts. Additive only: rows that already have a structure are skipped, and
legacy `steps`/`notes` are left untouched.

- Templates/plan items: converted from their explicit step-builder `steps`, or
  from `notes` when every line is an unambiguous step.
- Workouts: from `notes` only when every line is an unambiguous step.
Anything else stays null and reports "Needs workout structure" in the app.

Uses the live normalizer (training.services.workout_structure) so migrated and
read-time results are identical; it only reads plain field values.
"""
from django.db import migrations


def backfill(apps, schema_editor):
    from training.services.workout_structure import normalize, structure_of

    def fill(model, **names):
        for row in model.objects.filter(structure__isnull=True).iterator():
            normalized = normalize(
                name=getattr(row, names['name']), workout_type=row.workout_type, notes=row.notes,
                builder_steps=getattr(row, 'steps', None), duration_minutes=row.duration_minutes,
            )
            structure = structure_of(normalized)
            if structure:
                row.structure = structure
                row.save(update_fields=['structure'])

    fill(apps.get_model('training', 'WorkoutTemplate'), name='title')
    fill(apps.get_model('training', 'WorkoutTemplateGroupItem'), name='title')
    fill(apps.get_model('training', 'Workout'), name='name')


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0018_template_structure'),
    ]

    operations = [
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
