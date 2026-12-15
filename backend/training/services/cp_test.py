"""The critical power test: a scheduled workout with two all-out efforts (3 and 12 minutes). When the ride that
completed it has measured power, critical power (CP) and W′ are fitted from those two efforts alone, using the
work-time model (work = W′ + CP × time). The rider accepts the result, or sends it to their coach for approval,
and an accepted test is then used instead of the fit from the last 90 days' efforts while it's recent."""
import hashlib
import json
import uuid

from django.utils import timezone

from training.models import Workout

from .best_efforts import recorded_effort
from .challenges import athlete_zone
from .season_analysis import FIT_PERIOD

SHORT, LONG = 180, 720                        # the two all-out efforts, in seconds
MARKER = {'cp_test': 1}                       # Workout.plan of a scheduled test
W_PRIME_RANGE = (2_000, 60_000)               # joules: outside this the efforts weren't all-out or were mis-recorded


def _step(kind, label, seconds, target, instruction=''):
    return {'kind': kind, 'label': label, 'instruction': instruction, 'duration': {'type': 'time', 'seconds': seconds},
            'target': target, 'cadence': None, 'ramp': False}


EASY = {'type': 'power_ftp', 'low': 50, 'high': 60}
ALL_OUT = {'type': 'none'}
STRUCTURE = {'version': 1, 'steps': [
    _step('warmup', 'Warm-up', 900, EASY, 'Easy, with three 10-second spin-ups in the last five minutes.'),
    _step('work', '3 min all-out', SHORT, ALL_OUT, 'Start hard and hold the highest power you can for the whole 3 minutes.'),
    _step('recovery', 'Recover', 1200, EASY, 'Spin easy until you feel ready for the long effort.'),
    _step('work', '12 min all-out', LONG, ALL_OUT, 'Pace evenly at the highest power you can hold for 12 minutes.'),
    _step('cooldown', 'Cool-down', 600, EASY),
]}
MINUTES = sum(step['duration']['seconds'] for step in STRUCTURE['steps']) // 60


def schedule(athlete, day, assigned_by=None):
    """A critical power test on `day` in the rider's calendar."""
    return Workout.objects.create(
        athlete=athlete, scheduled_date=day, name='Critical power test', workout_type='Test', duration_minutes=MINUTES,
        target_intensity=0.75, structure=STRUCTURE, plan=dict(MARKER), status='planned',
        notes='Two all-out efforts: 3 minutes, then 12 minutes after 20 minutes easy. Ride it with a power meter.',
        assigned_by=assigned_by)


def tests(athlete):
    return athlete.workouts.filter(is_draft=False, plan__cp_test=1).select_related('completed_activity').order_by('-scheduled_date', '-id')


def listed(athlete, today, recent=5):
    """The ridden tests (newest first, up to `recent`) and then the ones coming up (soonest first), so scheduling
    several can't push a ridden test's result out of view, and missed ones don't crowd out new ones."""
    ridden = list(tests(athlete).filter(completed_activity__isnull=False)[:recent])
    upcoming = list(tests(athlete).filter(completed_activity__isnull=True, scheduled_date__gte=today)
                    .order_by('scheduled_date', 'id')[:recent])
    return ridden + upcoming


def result(workout):
    """{status, ...} for a scheduled test. Statuses: 'not_ridden', 'no_power' (no measured power, or efforts missing),
    'too_short' (no 12-minute effort), 'not_separate' (the best 3 minutes lie inside the best 12, or where they lie
    isn't recorded: one effort, not two), 'not_all_out' (the efforts don't fit a CP and W′), and 'fitted' with
    cp_watts, w_prime_joules, the two efforts and a revision. `date` is the day the test was ridden."""
    ride = workout.completed_activity
    ridden_on = ride.started_at.astimezone(athlete_zone(workout.athlete)).date() if ride else workout.scheduled_date
    base = {'workout_id': workout.id, 'date': ridden_on.isoformat(), 'ride_id': ride.id if ride else None}
    if ride is None:
        return {**base, 'status': 'not_ridden'}
    if ride.avg_power_source == 'estimated':
        return {**base, 'status': 'no_power'}
    if ride.started_at < timezone.now() - FIT_PERIOD:
        return {**base, 'status': 'expired'}   # older than the 90 days a test is used for
    short = recorded_effort(ride.best_efforts, ride.power_bests, 'power', SHORT)
    long = recorded_effort(ride.best_efforts, ride.power_bests, 'power', LONG)
    if not short:
        return {**base, 'status': 'no_power'}
    if not long or (ride.duration_seconds or 0) < LONG:
        return {**base, 'status': 'too_short'}
    starts = (short.get('offset_seconds'), long.get('offset_seconds'))
    if None in starts or not (starts[0] + SHORT <= starts[1] or starts[1] + LONG <= starts[0]):
        return {**base, 'status': 'not_separate'}
    p_short, p_long = short['value'], long['value']
    cp = (p_long * LONG - p_short * SHORT) / (LONG - SHORT)
    w_prime = (p_short - cp) * SHORT
    if p_short <= p_long or cp <= 0 or not W_PRIME_RANGE[0] <= w_prime <= W_PRIME_RANGE[1]:
        return {**base, 'status': 'not_all_out', 'three_minute_watts': round(p_short), 'twelve_minute_watts': round(p_long)}
    fitted = {**base, 'status': 'fitted', 'tested_at': ride.started_at.isoformat(), 'cp_watts': round(cp), 'w_prime_joules': round(w_prime),
              'three_minute_watts': round(p_short), 'twelve_minute_watts': round(p_long)}
    fitted['revision'] = hashlib.sha256(json.dumps(fitted, sort_keys=True).encode()).hexdigest()[:16]
    return fitted


def model_from(fitted):
    return {key: fitted[key] for key in ('cp_watts', 'w_prime_joules', 'ride_id', 'workout_id', 'tested_at', 'revision')} | {
        'tested_on': fitted['date']}


def proposal_from(fitted, link_ids):
    return {**model_from(fitted), 'id': uuid.uuid4().hex,
            'sent_at': timezone.now().isoformat(), 'link_ids': link_ids}


def current_model(athlete, today):
    """The accepted test while it's still in use (taken within the last 90 days), else None."""
    tested = athlete.tested_power_model
    if not tested:
        return None
    from datetime import datetime
    started = datetime.fromisoformat(tested['tested_at'])
    return tested if timezone.now() - FIT_PERIOD <= started <= timezone.now() else None


def pending_proposal(athlete, coach=None):
    """The test result waiting for a coach, while a coaching link it was sent through (or `coach`'s) is active."""
    proposal = athlete.power_model_proposal
    if not proposal:
        return None
    links = athlete.coaches.filter(status='active', pk__in=proposal.get('link_ids') or [])
    if coach:
        links = links.filter(coach=coach)
    return proposal if links.exists() else None
