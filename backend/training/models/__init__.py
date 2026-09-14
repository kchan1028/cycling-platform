from django.conf import settings
from django.db import models


class Athlete(models.Model):
    user=models.OneToOneField(settings.AUTH_USER_MODEL,on_delete=models.CASCADE,null=True,blank=True,related_name="athlete")
    name=models.CharField(max_length=120)
    role=models.CharField(max_length=10,default='athlete',choices=[('athlete','Athlete'),('coach','Coach')])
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
    is_draft=models.BooleanField(default=False)

class WorkoutTemplate(models.Model):
    title=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    notes=models.TextField(blank=True)
    steps=models.JSONField(default=list, blank=True)
    order=models.PositiveIntegerField(default=0)

    class Meta:
        ordering=['order','id']

    def __str__(self):
        return self.title


class WorkoutTemplateGroup(models.Model):
    key=models.SlugField(max_length=48,unique=True)
    name=models.CharField(max_length=160)
    description=models.TextField(blank=True)
    order=models.PositiveIntegerField(default=0)
    created_by=models.ForeignKey(Athlete,on_delete=models.CASCADE,null=True,blank=True,related_name='created_template_groups')

    class Meta:
        ordering=['order','id']

    def __str__(self):
        return self.name


class WorkoutTemplateGroupItem(models.Model):
    group=models.ForeignKey(WorkoutTemplateGroup,on_delete=models.CASCADE,related_name='items')
    day_offset=models.PositiveSmallIntegerField(default=0)
    title=models.CharField(max_length=160)
    workout_type=models.CharField(max_length=80)
    duration_minutes=models.PositiveIntegerField(default=60)
    target_intensity=models.FloatField(default=.65)
    notes=models.TextField(blank=True)
    steps=models.JSONField(default=list, blank=True)
    order=models.PositiveIntegerField(default=0)

    class Meta:
        ordering=['group','order','day_offset']

    def __str__(self):
        return f'{self.group.name}: {self.title}'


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


class CoachAthlete(models.Model):
    coach=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='coached_athletes')
    athlete=models.ForeignKey(Athlete,on_delete=models.CASCADE,related_name='coaches')
    created_at=models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints=[models.UniqueConstraint(fields=['coach','athlete'],name='unique_coach_athlete')]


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
