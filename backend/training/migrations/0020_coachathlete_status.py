from django.db import migrations, models


class Migration(migrations.Migration):
    """Adds invitation status. Existing coach/athlete links are kept as 'active'
    so no current relationship breaks; new links start as 'pending'."""

    dependencies = [
        ('training', '0019_backfill_workout_structure'),
    ]

    operations = [
        migrations.AddField(
            model_name='coachathlete',
            name='status',
            field=models.CharField(choices=[('pending', 'Pending'), ('active', 'Active')], default='active', max_length=10),
        ),
        migrations.AlterField(
            model_name='coachathlete',
            name='status',
            field=models.CharField(choices=[('pending', 'Pending'), ('active', 'Active')], default='pending', max_length=10),
        ),
    ]
