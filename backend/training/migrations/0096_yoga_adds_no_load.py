from django.db import migrations


def clear_yoga_load(apps, schema_editor):
    # New imports save 0 (NO_LOAD_SPORTS); this corrects the time-based estimate saved on earlier ones.
    apps.get_model('training', 'Activity').objects.filter(sport_type='Yoga').exclude(training_load=0).update(training_load=0)


class Migration(migrations.Migration):
    dependencies = [('training', '0095_account_invites')]
    # Nothing to undo: the old value was only an estimate from the session's length.
    operations = [migrations.RunPython(clear_yoga_load, migrations.RunPython.noop)]
