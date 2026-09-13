from django.db import models
from django.conf import settings


class Athlete(models.Model):
    user=models.OneToOneField(settings.AUTH_USER_MODEL,on_delete=models.CASCADE,null=True,blank=True,related_name="athlete")
    name=models.CharField(max_length=120)
    gender = models.CharField(
        max_length=24, blank=True, default='',
        choices=[('woman', 'Woman'), ('man', 'Man'), ('nonbinary', 'Non-binary'),
                 ('self_described', 'Self-described'), ('undisclosed', 'Prefer not to say')],
    )
    performance_data_confirmed = models.BooleanField(default=False)
    ftp=models.PositiveIntegerField(default=250)
    weight_kg=models.FloatField(default=75)
    weekly_hours=models.FloatField(default=8)
    primary_goal=models.CharField(max_length=120,default='Road racing')
    a_race_date=models.DateField(null=True,blank=True)
    strava_athlete_id=models.BigIntegerField(null=True,blank=True,unique=True)
    strava_access_token=models.CharField(max_length=255,null=True,blank=True)
    strava_refresh_token=models.CharField(max_length=255,null=True,blank=True)
    strava_token_expires_at=models.DateTimeField(null=True,blank=True)

class Activity(models.Model):
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='activities')
    strava_id=models.BigIntegerField(null=True,blank=True,unique=True)
    name=models.CharField(max_length=255,default='Cycling Activity')
    started_at=models.DateTimeField()
    duration_seconds=models.PositiveIntegerField()
    distance_km=models.FloatField(default=0)
    avg_power=models.FloatField(null=True,blank=True)
    normalized_power=models.FloatField(null=True,blank=True)
    avg_hr=models.FloatField(null=True,blank=True)
    avg_cadence=models.FloatField(null=True,blank=True)
    training_load=models.FloatField(default=0)
    source=models.CharField(max_length=32,default='fit')

class Workout(models.Model):
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='workouts')
    scheduled_date=models.DateField()
    name=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    status=models.CharField(max_length=32,default='planned')
    completion_confirmed=models.BooleanField(default=False)
    notes=models.TextField(blank=True)

class DailyState(models.Model):
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='daily_states')
    date=models.DateField()
    acute_load=models.FloatField(default=0)
    chronic_load=models.FloatField(default=0)
    form=models.FloatField(default=0)
    readiness=models.PositiveIntegerField(default=75)
    sleep_score=models.PositiveIntegerField(null=True,blank=True)
    workout_completion=models.FloatField(default=1)

    class Meta:
        unique_together=('athlete','date')


class Challenge(models.Model):
    creator = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='created_challenges')
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, max_length=2000)
    track = models.CharField(max_length=20)
    starts_on = models.DateField()
    ends_on = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)


class ChallengeRegistration(models.Model):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name='registrations')
    athlete = models.ForeignKey(Athlete, on_delete=models.CASCADE, related_name='challenge_registrations')
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['challenge', 'athlete'], name='unique_challenge_registration')]
