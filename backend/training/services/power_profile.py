"""Where a rider is relatively strong or limited across 5 s, 1, 5 and 20-minute power.

Built only from the best efforts already saved on each ride. Each duration's best
is divided by the rider's own 20-minute best and compared with an even shape
(EVEN_SHAPE), then with the average of the rider's own durations, so a strength
or limiter means "stronger or weaker than your other durations", never a ranking
against other riders. Weight cancels out of the shape; W/kg is shown beside each
effort from the weight in force on its day.
"""
from datetime import timedelta

from training.services.challenges import athlete_zone
from training.services.performance import effort_weight, ride_power_bests
from training.services.trends import cycling_rides

# (seconds, label, what the duration mostly tests)
DURATIONS = (
    (5, '5 s', 'sprint'),
    (60, '1 min', 'anaerobic capacity'),
    (300, '5 min', 'VO2max'),
    (1200, '20 min', 'threshold'),
)
ANCHOR = 1200
# Power at each duration as a multiple of 20-minute power for a rider with no clear
# strength: an app-defined reference shape, not a category table.
EVEN_SHAPE = {5: 3.9, 60: 1.95, 300: 1.12, 1200: 1.0}
# A duration this far above or below the rider's own average (percent) is a strength or limiter.
MARGIN_PCT = 10
# Float slack, so a value exactly on the margin (110.0 computed as 109.99999999999999) counts.
TOLERANCE = 1e-9
WINDOW_DAYS = 90
WINDOWS = 4  # the last 360 days, in 90-day blocks like the power curve
MIN_RIDES = 3  # rides with power in a block before its shape is judged
MIN_DURATIONS = 3  # 20 minutes and at least two of the shorter durations

PROFILE_TYPES = {
    'sprinter': 'Sprinter',
    'time_trial': 'Time trial or climbing',
    'all_rounder': 'All-rounder',
}


def _shape(bests, rides_with_power):
    """Each duration relative to the rider's own average (100), the strengths and
    limiters, and a profile type; or why the block can't be judged."""
    if rides_with_power < MIN_RIDES:
        return {'judged': False, 'reason': 'few_rides'}
    if ANCHOR not in bests:
        return {'judged': False, 'reason': 'no_20_min'}
    if len(bests) < MIN_DURATIONS:
        return {'judged': False, 'reason': 'few_durations'}
    anchor = bests[ANCHOR][0]
    index = {seconds: bests[seconds][0] / (anchor * EVEN_SHAPE[seconds]) for seconds in bests}
    mean = sum(index.values()) / len(index)
    # Classified on the exact values; rounded only for display, so 109.7 is never a strength.
    exact = {seconds: 100 * value / mean for seconds, value in index.items()}
    strengths = [s for s, value in exact.items() if value >= 100 + MARGIN_PCT - TOLERANCE]
    limiters = [s for s, value in exact.items() if value <= 100 - MARGIN_PCT + TOLERANCE]
    relative = {seconds: round(value) for seconds, value in exact.items()}
    short = max((exact[s] for s in (5, 60) if s in exact), default=0)
    sustained = max(exact[s] for s in (300, 1200) if s in exact)
    # The lean follows whichever group holds the strongest duration; a tie between them leans neither way.
    if (not strengths and not limiters) or abs(short - sustained) <= TOLERANCE:
        kind = 'all_rounder'
    else:
        kind = 'sprinter' if short > sustained else 'time_trial'
    return {'judged': True, 'relative': relative, 'strengths': sorted(strengths), 'limiters': sorted(limiters),
            'type': kind, 'type_label': PROFILE_TYPES[kind]}


def power_profile_shape(athlete, now, ride_type='all', windows=WINDOWS):
    """The profile for each of the last `windows` blocks of WINDOW_DAYS, newest first, with
    the efforts each rests on. windows=1 reads only the latest block's rides."""
    span = timedelta(days=WINDOW_DAYS)
    seconds_list = [seconds for seconds, _, _ in DURATIONS]
    blocks = [{'bests': {}, 'rides': 0, 'rides_with_power': 0} for _ in range(windows)]
    rides = (cycling_rides(athlete, ride_type)
             .filter(started_at__lte=now, started_at__gt=now - windows * span)
             .values_list('id', 'name', 'started_at', 'best_efforts', 'power_bests'))
    for ride_id, name, started, efforts, power_bests in rides.iterator():
        block = blocks[min(int((now - started) / span), windows - 1)]
        block['rides'] += 1
        bests = ride_power_bests(efforts, power_bests, seconds_list)
        block['rides_with_power'] += bool(bests)
        for seconds, watts in bests.items():
            if seconds not in block['bests'] or watts > block['bests'][seconds][0]:
                block['bests'][seconds] = (watts, ride_id, name, started)

    zone = athlete_zone(athlete)
    weight_on = effort_weight(athlete)
    labels = {seconds: (label, tests) for seconds, label, tests in DURATIONS}

    def effort(seconds, best):
        watts, ride_id, name, started = best
        weight = weight_on(started)
        return {'seconds': seconds, 'duration': labels[seconds][0], 'tests': labels[seconds][1],
                'watts': round(watts), 'w_kg': round(watts / weight, 1) if weight else None, 'weight_kg': weight,
                'ride_id': ride_id, 'ride': name, 'date': started.astimezone(zone).date().isoformat()}

    periods = []
    for number, block in enumerate(blocks):
        end = now - number * span
        periods.append({
            'start': (end - span).astimezone(zone).date().isoformat(),
            'end': end.astimezone(zone).date().isoformat(),
            'rides': block['rides'],
            'rides_with_power': block['rides_with_power'],
            'efforts': [effort(s, block['bests'][s]) for s in seconds_list if s in block['bests']],
            **_shape(block['bests'], block['rides_with_power']),
        })
    return {
        'durations': [{'seconds': s, 'duration': label, 'tests': tests} for s, label, tests in DURATIONS],
        'even_shape': [{'seconds': s, 'ratio': EVEN_SHAPE[s]} for s in seconds_list],
        'margin_pct': MARGIN_PCT,
        'min_rides': MIN_RIDES,
        'window_days': WINDOW_DAYS,
        'periods': periods,
    }


def weakest_first(period):
    """A judged block's limiters, the weakest (lowest relative) first."""
    return sorted(period['limiters'], key=lambda s: (period['relative'][s], s))


def team_profile(athlete, now):
    """The latest block's profile for the coach's team table: {'judged': True, 'type', 'type_label',
    'limiters': [{'seconds', 'duration'}] weakest first} or {'judged': False, 'reason'}."""
    latest = power_profile_shape(athlete, now, windows=1)['periods'][0]
    if not latest['judged']:
        return {'judged': False, 'reason': latest['reason']}
    labels = {seconds: label for seconds, label, _ in DURATIONS}
    return {'judged': True, 'type': latest['type'], 'type_label': latest['type_label'],
            'limiters': [{'seconds': s, 'duration': labels[s]} for s in weakest_first(latest)]}


def plan_limiter(athlete, now):
    """The duration weekly plans lean toward: the weakest limiter in the latest block of
    the profile (all rides), as {'seconds', 'duration', 'tests', 'relative'}; None when
    the block has too little data to judge or no limiter."""
    latest = power_profile_shape(athlete, now)['periods'][0]
    if not latest['judged'] or not latest['limiters']:
        return None
    seconds = weakest_first(latest)[0]
    label, tests = next((label, tests) for s, label, tests in DURATIONS if s == seconds)
    return {'seconds': seconds, 'duration': label, 'tests': tests, 'relative': latest['relative'][seconds]}
