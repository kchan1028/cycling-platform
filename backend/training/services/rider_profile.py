"""The rider profile on five axes, compared across periods and with what the rider's own races demanded.

Four axes are best 5 s, 1, 5 and 20-minute power in W/kg, each from the weight in force on the
effort's day. The fifth is durability: the best 20-minute power after 2,000 kJ of work as a share
of the same set of rides' best fresh 20 minutes, counting only rides that saved both. Each axis comes from the best efforts already
saved on each ride; an axis with no effort is left empty with the reason, never estimated.

The weakest axis is named by the power profile's own limiter rule (power_profile.judge_shape),
over the same last-90-day block weekly plans use, so the two screens never disagree.
"""
from datetime import timedelta

from training.services import analysis_rules as rules
from training.services.challenges import athlete_zone
from training.services.performance import _power_best, effort_weight, ride_power_bests
from training.services.power_profile import DURATIONS, judge_shape, weakest_first
from training.services.trends import cycling_rides

# The durability axis: best 20-minute power after this much work (kJ), as a share of fresh.
DURABILITY_KJ = 2000
DURABILITY_SECONDS = 1200
SECONDS = [seconds for seconds, _, _ in DURATIONS]
WINDOW_DAYS = rules.PROFILE_WINDOW_DAYS

SERIES = (
    ('recent', 'Last 90 days'),
    ('previous', 'The 90 days before'),
    ('all_time', 'All-time best'),
    ('races', 'Your races'),
)


def _bucket():
    # bests: the highest watts (for the limiter rule and fresh durability); w_kg: the highest W/kg, each
    # from that day's weight, since a higher-watt effort at a heavier weight can be the lower W/kg.
    return {'bests': {}, 'w_kg': {}, 'after': None, 'rides': 0, 'rides_with_power': 0}


def _add(bucket, weight_on, ride_id, name, started, efforts, power_bests):
    efforts = efforts if isinstance(efforts, dict) else {}
    bests = ride_power_bests(efforts, power_bests, SECONDS)
    bucket['rides'] += 1
    bucket['rides_with_power'] += bool(bests)
    for seconds, watts in bests.items():
        if seconds not in bucket['bests'] or watts > bucket['bests'][seconds][0]:
            bucket['bests'][seconds] = (watts, ride_id, name, started)
        weight = weight_on(started)
        if weight and (seconds not in bucket['w_kg'] or watts / weight > bucket['w_kg'][seconds][0] / bucket['w_kg'][seconds][4]):
            bucket['w_kg'][seconds] = (watts, ride_id, name, started, weight)
    after_kj = efforts.get('after_kj')
    watts = _power_best(after_kj, DURABILITY_SECONDS, str(DURABILITY_KJ), allow_zero=True) \
        if isinstance(after_kj, dict) else None
    # Only from a ride with its own fresh 20-minute best at least as high, so the share of the set's
    # best fresh 20 minutes is never worked out against a missing or inconsistent baseline.
    fresh = bests.get(DURABILITY_SECONDS)
    if watts is not None and fresh is not None and watts <= fresh \
            and (bucket['after'] is None or watts > bucket['after'][0]):
        bucket['after'] = (watts, ride_id, name, started)


def _axes(bucket, zone):
    def day(started):
        return started.astimezone(zone).date().isoformat()

    axes = []
    for seconds, label, tests in DURATIONS:
        axis = {'axis': str(seconds), 'label': label, 'tests': tests}
        best = bucket['bests'].get(seconds)
        if best is None:
            axes.append({**axis, 'value': None, 'reason': 'no_effort'})
            continue
        if seconds in bucket['w_kg']:
            watts, ride_id, name, started, weight = bucket['w_kg'][seconds]
            axes.append({**axis, 'value': round(watts / weight, 1), 'reason': None, 'watts': round(watts),
                         'weight_kg': weight, 'ride_id': ride_id, 'ride': name, 'date': day(started)})
            continue
        # No effort for this duration has a weight on its day: show the best watts and say why there's no W/kg.
        watts, ride_id, name, started = best
        axes.append({**axis, 'value': None, 'reason': 'no_weight', 'watts': round(watts), 'weight_kg': None,
                     'ride_id': ride_id, 'ride': name, 'date': day(started)})

    axis = {'axis': 'durability', 'label': 'Durability', 'tests': f'20 min after {DURABILITY_KJ:,} kJ'}
    fresh = bucket['bests'].get(DURABILITY_SECONDS, (None,))[0]
    if bucket['after'] is None or not fresh:
        axes.append({**axis, 'value': None, 'reason': 'no_effort'})
    else:
        watts, ride_id, name, started = bucket['after']
        axes.append({**axis, 'value': round(100 * watts / fresh), 'reason': None, 'watts': round(watts),
                     'fresh_watts': round(fresh), 'ride_id': ride_id, 'ride': name, 'date': day(started)})
    return axes


def _weakest(recent):
    """The weakest axis by the power profile's limiter rule, or why there is none."""
    judged = judge_shape(recent['bests'], recent['rides_with_power'])
    if not judged['judged']:
        return {'judged': False, 'reason': judged['reason'], 'rides_with_power': recent['rides_with_power']}
    if not judged['limiters']:
        return {'judged': True, 'axis': None}
    seconds = weakest_first(judged)[0]
    label, tests = next((label, tests) for s, label, tests in DURATIONS if s == seconds)
    return {'judged': True, 'axis': str(seconds), 'label': label, 'tests': tests, 'relative': judged['relative'][seconds]}


def rider_profile(athlete, now, race_type='all', ride_type='all'):
    """Each series' five axes (last 90 days, the 90 before, all-time and the rider's races of
    `race_type`, all or one of RACE_TYPES, and `ride_type`: all, indoor or outdoor) and the weakest
    axis over the last 90 days. `untyped_races` counts the races of `ride_type` with no race type set,
    which only "all" includes."""
    span = timedelta(days=WINDOW_DAYS)
    buckets = {key: _bucket() for key, _ in SERIES}
    zone = athlete_zone(athlete)
    weight_on = effort_weight(athlete)
    fields = ('id', 'name', 'started_at', 'best_efforts', 'power_bests')
    # A ride dated after now (a wrong device clock) is left out, as in the power profile.
    for ride in cycling_rides(athlete, 'all').filter(started_at__lte=now).values_list(*fields).iterator():
        started = ride[2]
        _add(buckets['all_time'], weight_on, *ride)
        if started > now - span:
            _add(buckets['recent'], weight_on, *ride)
        elif started > now - 2 * span:
            _add(buckets['previous'], weight_on, *ride)
    races = cycling_rides(athlete, ride_type).filter(started_at__lte=now, is_race=True)
    untyped = races.filter(race_type='').count()
    if race_type != 'all':
        races = races.filter(race_type=race_type)
    for ride in races.values_list(*fields).iterator():
        _add(buckets['races'], weight_on, *ride)

    series = []
    for key, label in SERIES:
        bucket = buckets[key]
        entry = {'key': key, 'label': label, 'rides': bucket['rides'], 'rides_with_power': bucket['rides_with_power'],
                 'axes': _axes(bucket, zone)}
        if key in ('recent', 'previous'):
            end = now if key == 'recent' else now - span
            entry['start'] = (end - span).astimezone(zone).date().isoformat()
            entry['end'] = end.astimezone(zone).date().isoformat()
        series.append(entry)
    return {
        'series': series,
        'weakest': _weakest(buckets['recent']),
        'race_type': race_type,
        'ride_type': ride_type,
        'untyped_races': untyped,
        'durability_kj': DURABILITY_KJ,
        'window_days': WINDOW_DAYS,
        'min_rides': rules.PROFILE_MIN_RIDES,
        'margin_pct': rules.PROFILE_MARGIN_PCT,
        # The limiter rule's values are the power profile's, with whether the owner has confirmed them.
        'rule_confirmed': rules.confirmed('power_profile'),
        'weight_confirmed': athlete.performance_data_confirmed,
    }
