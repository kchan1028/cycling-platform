from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0017_workout_structure'),
    ]

    operations = [
        migrations.AddField(
            model_name='workouttemplate',
            name='structure',
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='workouttemplategroupitem',
            name='structure',
            field=models.JSONField(blank=True, null=True),
        ),
    ]
