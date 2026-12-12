from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0041_event_priority_end_date'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='plan_ftp',
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
    ]
