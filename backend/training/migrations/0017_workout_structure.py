from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0016_eventparticipant'),
    ]

    operations = [
        migrations.AddField(
            model_name='workout',
            name='structure',
            field=models.JSONField(blank=True, null=True),
        ),
    ]
