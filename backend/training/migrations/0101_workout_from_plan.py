import json
import re

from django.db import migrations, models

# Wording only the app writes: in a planned session's notes and steps, and in a race pacing plan's.
APP_WORDING = re.compile(r'from your heart-rate zones|from your (?:Profile|This Week|Strava) FTP|Pacing plan for |'
                         r'\bHR (?:<|\d+–)\d+ bpm\.|% FTP\)|'
                         r'\d+ W on [+-][\d.]+% for [\d.]+ km, about \d+ min')
# A planned step rates its effort with an en dash. Only steps count: riders type ratings in notes.
STEP_WORDING = re.compile(r'\bRPE \d–\d/10\b')


def mark_existing_copies(apps, schema_editor):
    """Copies made before this column existed say nothing about where they came from except in their wording."""
    for model in ('Workout', 'SavedWorkout'):
        rows = apps.get_model('training', model).objects
        fields = ['pk', 'name', 'notes', 'structure'] + (['plan'] if model == 'Workout' else [])
        found = []
        for row in rows.only(*fields).iterator(chunk_size=500):
            plan = getattr(row, 'plan', None) or {}
            if plan.get('session_type') or plan.get('race_pacing_event'):
                continue   # known by its plan
            steps = json.dumps(row.structure, ensure_ascii=False)
            if (row.name.startswith('Race pacing: ') or APP_WORDING.search(f'{row.notes}\n{steps}')
                    or STEP_WORDING.search(steps)):
                found.append(row.pk)
        for start in range(0, len(found), 500):
            rows.filter(pk__in=found[start:start + 500]).update(from_plan=True)


class Migration(migrations.Migration):
    dependencies = [('training', '0100_strava_purged_at')]

    operations = [
        migrations.AddField('workout', 'from_plan', models.BooleanField(default=False)),
        migrations.AddField('savedworkout', 'from_plan', models.BooleanField(default=False)),
        migrations.RunPython(mark_existing_copies, migrations.RunPython.noop),
    ]
