from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0054_activity_avg_power_source'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='carbs_g',
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
    ]
