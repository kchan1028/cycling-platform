import json
import re

from django.db import migrations, models

# Sentences only the app writes, in full so that a rider's own "RPE 5–6/10" or "(80% FTP)" doesn't count.
NOTE_WORDING = re.compile(r'bpm \(from your (?:heart-rate|Strava HR) zones\)|from your (?:Profile|This Week|Strava) FTP of \d+ W|'
                          r'Pacing plan for .*?: about \d+ min at [\d.]+ W average|'
                          r'Current FTP is \d+ W and weekly availability is about|'
                          r'Readiness and fatigue suggest reducing intensity today\.|'
                          r'Readiness is high and fatigue is controlled, making today suitable for quality intensity\.|'
                          r'Current load supports productive endurance without adding excessive fatigue\.')
# A step's instruction: how to ride it, the effort and then the figure, all as the planner words them. A rider may write
# the last two alone.
STEP_WORDING = re.compile(r'(?:Even pacing|Steady; flat or rolling terrain|Hard but controlled; opens the legs|Spin 85–95 rpm, no efforts|'
                          r'Sit in on climbs; stay under the top of the range except brief efforts and skip the final surge|'
                          r'Smooth, relaxed upper body; same effort, faster legs|Hard from the start and hold it to the end|'
                          r'All-out from a rolling start, seated or standing)\. RPE '
                          r'(?:1–2/10|2–3/10|3–4/10|3–5/10, harder only on short efforts|5–6/10|6–7/10|7–8/10|8–9/10|9/10|10/10, all-out)'
                          r'\. (?:HR (?:<|\d+–)\d+ bpm\.|'
                          r'Power (?:<|\d+–)\d+ W \([^)]*% FTP\))|\d+ W on [+-][\d.]+% for [\d.]+ km, about \d+ min')

# The first and last step the planner gives its rides (a recovery spin has neither), as (kind, label, instruction).
PLANNER_ENDS = [('warmup', 'Warm-up', 'Build gradually. RPE 2–3/10.'), ('cooldown', 'Cool-down', 'Spin easy.')]


def _objects(value):
    """The objects in a list. Steps saved before they were checked can be anything."""
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def _object(value):
    return value if isinstance(value, dict) else {}


def _target_types(steps):
    types, left = set(), list(steps)
    while left:   # a repeat has steps, and before they were checked any step could
        step = left.pop()
        types.add(str(_object(step.get('target')).get('type')))
        left += _objects(step.get('steps'))
    return types


def _written_by_app(version):
    """Whether these notes and steps (a workout, or a kept copy of one) hold the app's own sentences. A summary such as
    '2 × 20 min @ 147–163 bpm' doesn't count, even beside a matching target: a rider may write both."""
    structure = version.get('structure') or {}
    steps = _objects(_object(structure).get('steps'))
    ends = [(step.get('kind'), step.get('label'), step.get('instruction')) for step in (steps[:1] + steps[-1:])]
    if ends == PLANNER_ENDS and _target_types(steps) & {'hr_bpm', 'power_watts'}:
        return True   # by feel or share of FTP they hold nothing of the rider's
    text = f"{version.get('notes') or ''}\n{json.dumps(structure, ensure_ascii=False)}"   # either may be pasted into the other
    text = ' '.join(re.sub(r'\\[nrt]', ' ', text).split())   # however it's spaced or wrapped, also in the JSON
    return bool(NOTE_WORDING.search(text) or STEP_WORDING.search(text))


def mark_existing_copies(apps, schema_editor):
    """Copies made before this column existed say nothing about where they came from except in their wording. The
    version a coach published or Wahoo was sent can still have it after the workout itself was rewritten."""
    for model, kept in (('Workout', ('assigned_snapshot', 'wahoo_sent_snapshot')), ('SavedWorkout', ())):
        rows = apps.get_model('training', model).objects
        fields = ['pk', 'name', 'notes', 'structure', *kept] + (['plan'] if model == 'Workout' else [])
        found = []
        for row in rows.only(*fields).iterator(chunk_size=500):
            plan = getattr(row, 'plan', None) or {}
            if plan.get('session_type') or plan.get('race_pacing_event'):
                continue   # known by its plan
            versions = [{'notes': row.notes, 'structure': row.structure}, *(getattr(row, field) or {} for field in kept)]
            # Copying a pacing plan to another day left an empty plan; a workout someone built has none at all.
            pacing_copy = getattr(row, 'plan', None) == {}   # whatever its name and notes are now
            # A library entry has no plan field, but keeps the name race pacing gave it unless the rider changed it.
            # One a rider named that way counts too, as the policies say: with watts in it, deleting is the safer mistake.
            if model == 'SavedWorkout' and row.name.startswith('Race pacing: '):
                pacing_copy = 'power_watts' in _target_types(_objects(_object(row.structure).get('steps')))
            if pacing_copy or any(_written_by_app(version) for version in versions):
                found.append(row.pk)
        for start in range(0, len(found), 500):
            rows.filter(pk__in=found[start:start + 500]).update(from_plan=True)


class Migration(migrations.Migration):
    dependencies = [('training', '0100_strava_purged_at')]

    operations = [
        migrations.AddField('athlete', 'figure_deletions', models.PositiveIntegerField(default=0)),
        migrations.AddField('workout', 'from_plan', models.BooleanField(default=False)),
        migrations.AddField('workout', 'figures_removed', models.BooleanField(default=False)),
        migrations.AddField('savedworkout', 'from_plan', models.BooleanField(default=False)),
        migrations.RunPython(mark_existing_copies, migrations.RunPython.noop),
    ]
