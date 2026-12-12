from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0035_activity_best_efforts'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity', name='is_indoor',
            field=models.BooleanField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='activity', name='is_race',
            field=models.BooleanField(default=False),
        ),
    ]
