from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0027_wahoo_connect'),
    ]

    operations = [
        migrations.AddField(
            model_name='activity',
            name='workout_match_manual',
            field=models.BooleanField(default=False),
        ),
    ]
