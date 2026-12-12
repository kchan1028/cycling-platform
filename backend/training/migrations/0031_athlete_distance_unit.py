from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0030_workout_assigned_by'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='distance_unit',
            field=models.CharField(choices=[('km', 'Kilometers'), ('mi', 'Miles')], default='km', max_length=2),
        ),
    ]
