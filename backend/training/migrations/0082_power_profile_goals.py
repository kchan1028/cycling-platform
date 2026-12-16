
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('training', '0081_strava_ride_queue'),
    ]

    operations = [
        migrations.AlterField(
            model_name='performancegoal',
            name='metric',
            field=models.CharField(choices=[('ftp', 'FTP'), ('wkg', 'W/kg'), ('cp', 'Critical power'), ('p5', 'Best 5 s power'), ('p60', 'Best 1 min power'), ('p300', 'Best 5 min power'), ('p1200', 'Best 20 min power'), ('w5', 'Best 5 s W/kg'), ('w60', 'Best 1 min W/kg'), ('w300', 'Best 5 min W/kg'), ('w1200', 'Best 20 min W/kg')], max_length=5),
        ),
    ]
