from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0100_strava_purged_at')]

    operations = [
        migrations.AddField('workout', 'from_plan', models.BooleanField(default=False)),
        migrations.AddField('savedworkout', 'from_plan', models.BooleanField(default=False)),
    ]
