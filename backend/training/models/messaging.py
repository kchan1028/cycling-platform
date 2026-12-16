"""Messages and opt-in deliveries for accepted coaching relationships."""
from django.db import models

from training.fields import EncryptedTextField


class CoachNote(models.Model):
    link = models.ForeignKey('CoachAthlete', on_delete=models.CASCADE, related_name='messages')
    from_coach = models.BooleanField()
    body = models.TextField(max_length=2000)
    client_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['link', '-id'], name='coach_note_thread_latest')]
        constraints = [models.UniqueConstraint(fields=['link', 'from_coach', 'client_id'], name='coach_note_client_id')]


class TeamAnnouncement(models.Model):
    coach = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='team_announcements')
    recipients = models.ManyToManyField('CoachAthlete', related_name='team_announcements', blank=True)
    body = models.TextField(max_length=2000)
    client_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['coach', 'client_id'], name='team_announcement_client_id')]


class MessagePushSubscription(models.Model):
    athlete = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='message_push_subscriptions')
    fingerprint = models.CharField(max_length=64, unique=True)
    endpoint = EncryptedTextField()
    p256dh = models.CharField(max_length=90)
    auth = EncryptedTextField()
    created_at = models.DateTimeField(auto_now_add=True)


class MessagePushDelivery(models.Model):
    """One browser alert waiting to go out for a coaching update, workout, bike service or goal progress notice."""
    KINDS = [('message', 'Coaching update'), ('workout_today', "Today's workout"),
             ('workout_tomorrow', "Tomorrow's workout"), ('bike_service', 'Bike service reminder'),
             ('goal', 'Goal progress')]
    link = models.ForeignKey('CoachAthlete', on_delete=models.CASCADE, null=True, blank=True)
    workout = models.ForeignKey('Workout', on_delete=models.CASCADE, null=True, blank=True)
    bike_service_notice = models.ForeignKey('BikeServiceNotice', on_delete=models.CASCADE, null=True, blank=True)
    goal_notice = models.ForeignKey('GoalNotice', on_delete=models.CASCADE, null=True, blank=True)
    kind = models.CharField(max_length=16, choices=KINDS, default='message')
    subscription = models.ForeignKey(MessagePushSubscription, on_delete=models.CASCADE)
    next_attempt_at = models.DateTimeField(db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    attempts = models.PositiveSmallIntegerField(default=0)


class MessageRead(models.Model):
    """How far one person has read a thread, or team announcements when link is empty."""
    viewer = models.ForeignKey('Athlete', on_delete=models.CASCADE, related_name='message_reads')
    link = models.ForeignKey('CoachAthlete', on_delete=models.CASCADE, related_name='message_reads',
                             null=True, blank=True)
    last_read_id = models.PositiveBigIntegerField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['viewer', 'link'], name='one_thread_read_per_viewer'),
            models.UniqueConstraint(fields=['viewer'], condition=models.Q(link__isnull=True),
                                    name='one_announcement_read_per_viewer'),
        ]
