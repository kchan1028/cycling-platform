"""Recorded training load (rides and strength sessions), calendar projections and
rider-specific power estimates."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone as utc_timezone
from math import exp, isfinite, sqrt
from statistics import mean
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from training.models import Activity
from training.services import analysis_rules as rules

from .activity_load import unique_activity_loads
from .best_efforts import MAX_SAMPLE_GAP, pause_check
from .trends import cycling_rides
from training.services.coaching.types import NO_LOAD_SPORTS, STRENGTH_SPORTS
from training.services.race_calendar import goal_race_date
from training.services.rider_heart_rate_zones import threshold_hr

FIT_DURATIONS = (180, 300, 600, 1200)
FIT_PERIOD = timedelta(days=90)
DAY = timedelta(days=1)
# Strength sessions carry no power, so their load is time at an effort: a
# session at RPE 6.5 (moderate) scores like an hour at 0.65 of FTP, about 42 an hour.
STRENGTH_INTENSITY = 0.65


def strength_load(minutes, intensity=None):
    effort = intensity if positive(intensity) else STRENGTH_INTENSITY
    return minutes / 60 * effort ** 2 * 100


def planned_load(minutes, intensity, workout_type):
    """Training load of a planned session: hours x intensity squared x 100 (the
    TSS formula on its target intensity); strength at its own effort."""
    if workout_type.lower() == 'strength':
        return strength_load(minutes, intensity)
    return minutes / 60 * intensity ** 2 * 100 if positive(intensity) and positive(minutes) else 0


def strength_days(athlete, first, until, zone):
    """(day, load, seconds) for each recorded strength session from `first` up to `until`; load is 0 for
    NO_LOAD_SPORTS, whose time still counts."""
    rows = athlete.activities.filter(sport_type__in=STRENGTH_SPORTS, started_at__gte=first, started_at__lt=until, duplicate_of__isnull=True)
    for sport, started, seconds, rpe, hr, power, normalized in rows.values_list(
            'sport_type', 'started_at', 'duration_seconds', 'rpe', 'avg_hr', 'avg_power', 'normalized_power').iterator():
        if positive(seconds):
            # The rider's RPE sets the effort only for a session recorded without sensors.
            rated = positive(rpe) and not any(positive(value) for value in (hr, power, normalized))
            load = 0 if sport in NO_LOAD_SPORTS else strength_load(seconds / 60, rpe / 10 if rated else None)
            yield started.astimezone(zone).date(), load, seconds


def positive(value):
    return type(value) in (int, float) and isfinite(value) and value > 0


def rider_zone(athlete):
    try:
        return ZoneInfo(athlete.timezone or 'UTC')
    except (ValueError, ZoneInfoNotFoundError):
        return utc_timezone.utc


def fit_power_model(rides, start, end):
    """Fit P = CP + W′ / t to the best measured watts at each duration."""
    winners = {}
    for ride_id, started, cached in rides:
        if not start <= started < end or not isinstance(cached, dict):
            continue
        power = cached.get('power')
        if not isinstance(power, dict):
            continue
        for seconds in FIT_DURATIONS:
            point = power.get(str(seconds))
            watts = point.get('value') if isinstance(point, dict) else None
            if positive(watts) and (seconds not in winners or watts > winners[seconds]['watts']):
                winners[seconds] = {'seconds': seconds, 'watts': watts, 'ride_id': ride_id}

    efforts = [winners[seconds] for seconds in FIT_DURATIONS if seconds in winners]
    result = {'cp_watts': None, 'w_prime_joules': None, 'efforts': efforts, 'status': 'insufficient_efforts'}
    if len(efforts) < 3 or efforts[0]['seconds'] > 300 or efforts[-1]['seconds'] < 600:
        return result

    inverse_time = [1 / effort['seconds'] for effort in efforts]
    watts = [effort['watts'] for effort in efforts]
    middle_x, middle_y = mean(inverse_time), mean(watts)
    w_prime = sum((x - middle_x) * (y - middle_y) for x, y in zip(inverse_time, watts)) / sum(
        (x - middle_x) ** 2 for x in inverse_time
    )
    cp = middle_y - w_prime * middle_x
    error = sqrt(mean(((cp + w_prime * x - y) / y) ** 2 for x, y in zip(inverse_time, watts)))
    if not 0 < cp < min(watts) or w_prime <= 0 or error > 0.05:
        return {**result, 'status': 'poor_fit'}

    return {**result, 'status': 'estimated', 'cp_watts': round(cp, 1), 'w_prime_joules': round(w_prime)}


def power_model(athlete, start, end, rides=None):
    """The rider's CP and W′ for the window from `start` to `end`: their accepted critical power test when it was
    taken in that window (status 'tested'), else the fit from the window's best measured efforts. `rides` (from
    measured_efforts, covering the window) saves the query when fitting many windows."""
    tested = athlete.tested_power_model
    if tested:
        taken = datetime.fromisoformat(tested['tested_at'])   # the test ride's start: compared as a moment, not a date
        if start <= taken <= end:
            return {'status': 'tested', 'cp_watts': tested['cp_watts'], 'w_prime_joules': tested['w_prime_joules'],
                    'tested_on': tested['tested_on']}
    return fit_power_model(measured_efforts(athlete, start, end) if rides is None else rides, start, end)


def measured_efforts(athlete, start, end, ride_type='all'):
    return cycling_rides(athlete, ride_type).filter(
        started_at__gte=start, started_at__lt=end, best_efforts__isnull=False,
    ).order_by('started_at', 'pk').values_list('pk', 'started_at', 'best_efforts')


def month_ends(today, now, zone):
    """(day, moment) for the end of each of the last 11 months, oldest first, then (today, now)."""
    last_month = today.replace(day=1) - DAY
    days = []
    for _ in range(11):
        days.append(last_month)
        last_month = last_month.replace(day=1) - DAY
    return [(day, datetime.combine(day + DAY, time.min, zone)) for day in reversed(days)] + [(today, now)]


def estimates(athlete, today, now, zone, ride_type='all'):
    # Month-end points can use only the 90 days before their own date.
    ends = month_ends(today, now, zone)
    rides = list(measured_efforts(athlete, ends[0][1] - FIT_PERIOD, now, ride_type))
    return [{'date': day.isoformat(), **fit_power_model(rides, end - FIT_PERIOD, end)} for day, end in ends]


def heart_rate_threshold(athlete):
    # The lower bound of the rider's recorded fifth HR zone is the boundary
    # above threshold. Use it only when the provider gave an actual range.
    entered = threshold_hr(athlete)
    if entered:
        return entered   # the rider's own number, not worked back from a zone
    zones = (athlete.training_zones or {}).get('hr_zones')
    try:
        lower = zones[4][0]
        return lower if 60 <= lower <= 230 else None
    except (IndexError, KeyError, TypeError):
        return None


def rpe_load(minutes, rpe):
    """Session-RPE load: time at an effort of RPE/10, on the same scale as power load."""
    return minutes / 60 * (rpe / 10) ** 2 * 100


def ride_load(seconds, power, normalized, heart_rate, saved, hr_threshold, rpe=None):
    """Return load and whether it was calculated without power."""
    load, source = _ride_load_source(seconds, power, normalized, heart_rate, saved, hr_threshold, rpe)
    return load, source != 'power'


def _ride_load_source(seconds, power, normalized, heart_rate, saved, hr_threshold, rpe):
    if not positive(power) and not positive(normalized) and positive(heart_rate) and hr_threshold:
        return seconds / 3600 * min(heart_rate / hr_threshold, 1.5) ** 2 * 100, 'heart_rate'
    if not positive(power) and not positive(normalized) and not positive(heart_rate) and positive(rpe) and positive(seconds):
        return rpe_load(seconds / 60, rpe), 'rpe'
    return (saved if positive(saved) else 0), 'power' if positive(power) or positive(normalized) else 'duration'


def planned_workouts(athlete, today, end, pending_today=False):
    """The published sessions a projection counts, after today (from today with `pending_today`) and before
    `end`: still planned, not matched to a ride (that ride is in the recorded load) and not rest days."""
    after = {'scheduled_date__gte' if pending_today else 'scheduled_date__gt': today}
    return athlete.workouts.filter(
        scheduled_date__lt=max(end, today + DAY), is_draft=False, status='planned',
        completed_activity__isnull=True, **after,
    ).exclude(workout_type__iexact='Rest')


def season_load(athlete, today, now, zone, until=None, start=None, pending_today=False, *, ride_type='all', hours=False,
                sessions=None):
    """Daily fitness and fatigue from recorded load, then planned sessions
    projected to the goal race, or to `until` instead when given. `start`: the first
    day returned (default 1 January). `pending_today`: today's sessions not yet
    ridden count too (a week's projection); `recorded` on each day is what was ridden. `hours`: also return the
    hours recorded each day from `start` to today, keyed by date, rides without load included. `sessions`:
    (date, minutes, intensity, workout_type) rows to project instead of the saved plan (a preview of changes,
    from `planned_workouts` over the same dates); projected even when none has a load."""
    start = start or today.replace(month=1, day=1)
    # Warm up the 42-day average using the previous year of rides.
    warmup = start - timedelta(days=365)
    threshold = heart_rate_threshold(athlete)
    actual, planned = defaultdict(float), defaultdict(float)
    sources = defaultdict(lambda: defaultdict(float))
    power_rides = estimated_rides = 0
    rows = cycling_rides(athlete, ride_type).filter(
        started_at__gte=datetime.combine(warmup, time.min, zone), started_at__lte=now,
    ).values_list('started_at', 'duration_seconds', 'avg_power', 'normalized_power', 'avg_hr', 'training_load', 'rpe', 'avg_power_source', 'source')
    ride_loads = (
        (started, *_ride_load_source(seconds, power, normalized, hr, saved, threshold, rpe), power_source, provider, seconds)
        for started, seconds, power, normalized, hr, saved, rpe, power_source, provider in rows.iterator()
    )
    moving = defaultdict(float)   # seconds recorded each day, rides without load included
    for started, load, source, power_source, provider, seconds in unique_activity_loads(ride_loads):
        day = started.astimezone(zone).date()
        if positive(seconds):
            moving[day] += seconds
        if load <= 0:
            continue
        actual[day] += load
        if day >= start:
            power_rides += int(source == 'power')
            estimated_rides += int(source != 'power')
            if source == 'power':
                if power_source == Activity.PowerSource.ESTIMATED:
                    source = 'estimated_power'
                elif power_source == Activity.PowerSource.MEASURED or provider == 'fit':
                    source = 'measured_power'
                else:
                    source = 'unknown_power'
            sources[day][source] += load
    strength_sessions = 0
    if ride_type == 'all':
        for day, load, seconds in strength_days(athlete, datetime.combine(warmup, time.min, zone), now, zone):
            moving[day] += seconds
            if load <= 0:
                continue
            actual[day] += load
            if day >= start:
                sources[day]['strength'] += load
                strength_sessions += 1

    race = goal_race_date(athlete, today) if ride_type == 'all' else None
    end = max(today, race) if race and race <= today + timedelta(days=365) else today
    if until:
        end = max(today, until)   # a fixed window (a week): later sessions don't change it
    race_date = race.isoformat() if race and start <= race <= end else None
    previewing = sessions is not None
    if not previewing and (end > today or pending_today):
        sessions = planned_workouts(athlete, today, end, pending_today).values_list(
            'scheduled_date', 'duration_minutes', 'target_intensity', 'workout_type')
    for day, minutes, intensity, workout_type in sessions or ():
        load = planned_load(minutes, intensity, workout_type)
        if load > 0:   # a session with no load doesn't make a projection
            planned[day] += load

    # Race-morning form excludes the race itself. Without a starting load or
    # future published sessions there's no plan-based projection (a preview's sessions always project).
    can_project = bool(actual and (planned or previewing and end > today))
    fitness = fatigue = 0
    points = []
    if actual:
        day = min(actual)
        while day <= (end if can_project else today):
            recorded = day <= today
            pending = planned.get(day, 0) if day == today else 0   # only with pending_today
            load = actual[day] + pending if recorded else planned[day]
            if recorded or day != end:
                fitness += (load - fitness) / 42
                fatigue += (load - fatigue) / 7
            if day >= start:
                day_sources = dict(sources.get(day, {}))
                planned_input = pending if recorded else planned[day] if day != end else 0
                if planned_input:
                    day_sources['planned'] = planned_input
                points.append({'date': day.isoformat(), 'fitness': round(fitness, 1), 'fatigue': round(fatigue, 1),
                               'form': round(fitness - fatigue, 1), 'projected': not recorded or pending > 0,
                               'load': round(load, 1), 'recorded': round(actual[day], 1) if recorded else 0,
                               'load_sources': {source: round(value, 1) for source, value in day_sources.items()}})
            day += DAY

    recorded_hours = {day.isoformat(): round(seconds / 3600, 4) for day, seconds in moving.items()
                      if start <= day <= today} if hours else None
    return {'days': points, 'race_date': race_date, 'projected_form': points[-1]['form'] if can_project else None,
            'power_rides': power_rides, 'estimated_rides': estimated_rides, 'strength_sessions': strength_sessions,
            **({'hours': recorded_hours} if hours else {})}


def ride_power_model(athlete, started_at):
    """The CP and W′ in force when a ride started (power_model over the FIT_PERIOD before it), or None without one."""
    if not started_at:
        return None
    estimate = power_model(athlete, started_at - FIT_PERIOD, started_at)
    return estimate if estimate['status'] in ('estimated', 'tested') else None


def w_prime_track(spans, cp, capacity):
    """W′ balance (joules) at the end of each (start, end, watts) span, from `capacity` joules of W′ above `cp`.
    Skiba et al. (2012) exponential reconstitution, its time constant set by the ride's average power below CP.
    Missing spans do not count as recovery. Negative balances are kept as a model deficit."""
    below_seconds = sum(end - start for start, end, power in spans if power < cp)
    below_work = sum(power * (end - start) for start, end, power in spans if power < cp)
    tau = 546 * exp(-0.01 * (cp - below_work / below_seconds)) + 316 if below_seconds else None
    spent = 0
    balances = []
    for start, end, power in spans:
        seconds = end - start
        if tau:
            spent *= exp(-seconds / tau)
        spent += max(0, power - cp) * seconds
        balances.append(capacity - spent)
    return balances


def power_spans(samples, pauses):
    """(start, end, watts) for each valid power reading in (second, values) samples, values[0] being power."""
    paused = pause_check(pauses)
    return [(start, end, values[0]) for (start, values), (end, _) in zip(samples, samples[1:])
            if 0 < end - start <= MAX_SAMPLE_GAP and values[0] is not None and not paused(start, end)]


def modeled_balance(ride, samples, pauses, bucket_seconds, count, model=False):
    """Return the bucketed balance or the reason the recording has no estimate. `model` is the ride's
    ride_power_model when already looked up."""
    spans = power_spans(samples, pauses)
    if not spans:
        return None, 'no_power'

    estimate = ride_power_model(ride.athlete, ride.started_at) if model is False else model
    if not estimate:
        return None, 'no_cp_fit'
    cp, capacity = estimate['cp_watts'], estimate['w_prime_joules']
    if not any(power > cp for _, _, power in spans):
        return None, 'never_above_cp'

    buckets = [None] * count
    for (start, end, power), joules in zip(spans, w_prime_track(spans, cp, capacity)):
        balance = round(joules / 1000, 2)
        index = min(count - 1, int(end / bucket_seconds))
        buckets[index] = balance if buckets[index] is None else min(buckets[index], balance)

    return {'capacity_kj': capacity / 1000, 'cp_watts': cp, 'minimum_kj': min(b for b in buckets if b is not None),
            'buckets': buckets}, None


# Fitness rising faster than this in a week is a steep ramp, at risk of overreaching (the top of the ramp band).
STEEP_RAMP = rules.RAMP_BAND_HIGH


def steep_ramp(ramp):
    """Whether a week's change in fitness is a steep ramp: This Week's warning and the consistency chart."""
    return ramp is not None and ramp > STEEP_RAMP


def week_load(athlete, week_start, today, now, zone):
    """This week's training load and fitness: planned load of its sessions,
    load done so far, fitness at its start and end (recorded, then projected
    from the plan) and the change, with `steep` above STEEP_RAMP."""
    week_end = week_start + timedelta(days=6)
    sessions = athlete.workouts.filter(scheduled_date__gte=week_start, scheduled_date__lte=week_end, is_draft=False) \
        .exclude(workout_type__iexact='Rest').values_list('duration_minutes', 'target_intensity', 'workout_type')
    planned = sum(planned_load(minutes or 0, intensity, workout_type) for minutes, intensity, workout_type in sessions)
    # Projected through Sunday: the season loop leaves out the last day's planned load, so it runs one day further.
    season = season_load(athlete, today, now, zone, until=week_end + DAY, start=week_start - DAY, pending_today=True)
    days = {point['date']: point for point in season['days']}
    before, after = days.get((week_start - DAY).isoformat()), days.get(week_end.isoformat())
    in_week = [point for point in season['days'] if week_start.isoformat() <= point['date'] <= week_end.isoformat()]
    done = sum(point['recorded'] for point in in_week)
    # Riding that starts this week starts from no fitness.
    start_fitness = before['fitness'] if before else 0.0 if after else None
    ramp = round(after['fitness'] - start_fitness, 1) if after else None
    return {'planned': round(planned), 'done': round(done), 'ramp': ramp, 'steep': steep_ramp(ramp), 'steep_limit': STEEP_RAMP,
            'fitness_start': start_fitness, 'fitness_end': after['fitness'] if after else None,
            'projected': any(point['projected'] for point in in_week)}
