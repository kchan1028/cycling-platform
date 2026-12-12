from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('training', '0031_athlete_distance_unit'),
        ('training', '0036_activity_ride_flags'),
    ]

    operations = [
        migrations.AddField(
            model_name='athlete',
            name='weight_unit',
            field=models.CharField(choices=[('kg', 'Kilograms'), ('lb', 'Pounds')], default='kg', max_length=2),
        ),
    ]
