from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0040_athlete_plan_preferences'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='ftp_from_rider',
            field=models.BooleanField(default=False),
        ),
    ]
