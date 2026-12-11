from django.db import migrations

# Django cascades deletes in Python, so a note inserted while a ride is being
# deleted would be missed and fail the delete. On PostgreSQL the database
# cascades too, so that late note goes with the ride.
DB_CASCADE = '''
DO $$
DECLARE fk text;
BEGIN
  SELECT conname INTO fk FROM pg_constraint
   WHERE conrelid = 'training_ridefeedback'::regclass AND contype = 'f'
     AND confrelid = 'training_activity'::regclass;
  EXECUTE format('ALTER TABLE training_ridefeedback DROP CONSTRAINT %I', fk);
  ALTER TABLE training_ridefeedback ADD CONSTRAINT training_ridefeedback_activity_db_cascade
    FOREIGN KEY (activity_id) REFERENCES training_activity (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
END $$;
'''


# Back to a plain deferred foreign key, as Django creates it.
NO_DB_CASCADE = '''
ALTER TABLE training_ridefeedback DROP CONSTRAINT training_ridefeedback_activity_db_cascade;
ALTER TABLE training_ridefeedback ADD CONSTRAINT training_ridefeedback_activity_id_fk_training_activity_id
  FOREIGN KEY (activity_id) REFERENCES training_activity (id) DEFERRABLE INITIALLY DEFERRED;
'''


def remove_db_cascade(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        schema_editor.execute(NO_DB_CASCADE, params=None)


def add_db_cascade(apps, schema_editor):
    if schema_editor.connection.vendor == 'postgresql':
        schema_editor.execute(DB_CASCADE, params=None)


class Migration(migrations.Migration):
    # Separate from 0031: Django adds that migration's foreign keys only when it ends.
    dependencies = [('training', '0031_ride_feedback')]
    operations = [migrations.RunPython(add_db_cascade, remove_db_cascade)]
