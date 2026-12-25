from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0096_yoga_adds_no_load')]
    operations = [
        migrations.AddField('dailycheckin', 'weight_kg',
                            models.DecimalField(blank=True, decimal_places=2, max_digits=5, null=True)),
    ]
