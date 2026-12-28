from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('training', '0098_check_in_weight')]

    operations = [
        migrations.AddField('heartratezonesetting', 'rider_entered', models.BooleanField(default=False)),
    ]
