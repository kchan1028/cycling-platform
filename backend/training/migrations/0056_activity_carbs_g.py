from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0055_athlete_setting_history'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='carbs_g',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
    ]
