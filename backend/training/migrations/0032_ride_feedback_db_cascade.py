from django.db import migrations

# Django cascades deletes in Python, so a note inserted while its ride or its
# coach's account is being deleted would be missed and fail that delete. On
# PostgreSQL the database cascades too, so the late note goes with it.
KEYS = [('activity_id', 'training_activity'), ('coach_id', 'training_athlete')]


def _replace_key(schema_editor, column, target, on_delete):
    schema_editor.execute(f'''
DO $$
DECLARE fk text;
BEGIN
  SELECT c.conname INTO fk FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
   WHERE c.conrelid = 'training_ridefeedback'::regclass AND c.contype = 'f' AND a.attname = '{column}';
  EXECUTE format('ALTER TABLE training_ridefeedback DROP CONSTRAINT %I', fk);
  ALTER TABLE training_ridefeedback ADD CONSTRAINT training_ridefeedback_{column}_fk
    FOREIGN KEY ({column}) REFERENCES {target} (id) {on_delete} DEFERRABLE INITIALLY DEFERRED;
END $$;
''', params=None)


def add_db_cascade(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        for column, target in KEYS:
            _replace_key(schema_editor, column, target, 'ON DELETE CASCADE')


def remove_db_cascade(apps, schema_editor):
    # Back to plain deferred keys, as Django creates them.
    if schema_editor.connection.vendor == 'postgresql':
        for column, target in KEYS:
            _replace_key(schema_editor, column, target, '')


class Migration(migrations.Migration):
    # Separate from 0031: Django adds that migration's foreign keys only when it ends.
    dependencies = [('training', '0031_ride_feedback')]
    operations = [migrations.RunPython(add_db_cascade, remove_db_cascade)]
