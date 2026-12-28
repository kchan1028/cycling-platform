from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0099_rider_heart_rate_zones')]

    operations = [
        migrations.AddField('athlete', 'strava_purged_at', models.DateTimeField(blank=True, null=True)),
    ]
