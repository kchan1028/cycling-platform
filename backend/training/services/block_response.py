"""Training dose against fitness response, week by week, so a rider can see when fitness moved after a block.

Each week (Monday to Sunday in the rider's time zone) has its riding hours, training load and high-intensity share
(the dose), the rolling best 5 and 20-minute power and the rolling Efficiency Factor on steady rides at its end (the
response), and the plan's block and objective for it. A response value is left out (None) when too few rides in its
window support it. It shows timing, not cause: nothing here links a block to a change.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from statistics import mean

from training.services import analysis_rules as rules
from training.services.activity_load import unique_activity_loads
from training.services.aerobic_progress import ROLLING_DAYS, steady_reason
from training.services.best_efforts import _number
from training.services.coaching import season
from training.services.coaching.metrics import week_start_of
from training.services.coaching.planner import OBJECTIVES
from training.services.season_analysis import season_load
from training.services.trends import cycling_rides
from training.services.weekly_zone_time import BANDS, MAX_WEEKS, weekly_zone_seconds, zone_split

WEEKS = MAX_WEEKS
POWER_DURATIONS = (300, 1200)
POWER_WINDOW = timedelta(days=rules.BLOCK_RESPONSE_POWER_DAYS)
EF_WINDOW = timedelta(days=ROLLING_DAYS)
BLOCK_LABELS = {key: label for _, key, label, _, _ in season.BLOCKS}


def _plan(week):
    """The plan's mark for a week: its objective, the season block it fell in and whether it was a recovery week."""
    if week is None:
        return None
    block = (week.analysis or {}).get('season')
    key = block.get('block') if isinstance(block, dict) else None
    return {'objective': week.objective, 'label': OBJECTIVES.get(week.objective, (week.objective,))[0],
            'block': BLOCK_LABELS.get(key), 'recovery': week.objective == 'recovery'}


def rolling_best(rides, seconds, start, end):
    """The best average power for `seconds` in rides from `start` up to (not including) `end`, with its ride and the
    ride's day, or None when fewer than BLOCK_RESPONSE_MIN_POWER_RIDES rides in that window have one."""
    window = [ride for ride in rides if start <= ride['at'] < end and seconds in ride['power']]
    if len(window) < rules.BLOCK_RESPONSE_MIN_POWER_RIDES:
        return None, len(window)
    best = max(window, key=lambda ride: ride['power'][seconds])
    return {'watts': round(best['power'][seconds]), 'ride_id': best['id'], 'date': best['date']}, len(window)


def rolling_efficiency(rides, start, end):
    """The average Efficiency Factor of steady rides from `start` up to (not including) `end`, or None with too few."""
    window = [ride['ef'] for ride in rides if start <= ride['at'] < end]
    if len(window) < rules.BLOCK_RESPONSE_MIN_STEADY_RIDES:
        return None, len(window)
    return round(mean(window), 2), len(window)


def read_rides(athlete, begin, now, zone, ride_type):
    """What the weekly values are worked out from: (day, seconds) for each ride from `begin`, and, reaching back a
    rolling window further, the rides with a best 5 or 20-minute power and the steady rides of each setting."""
    rows = cycling_rides(athlete, ride_type).filter(
        started_at__gte=begin - max(POWER_WINDOW, EF_WINDOW), started_at__lte=now,
    ).order_by('started_at', 'pk').values_list(
        'started_at', 'training_load', 'pk', 'sport_type', 'is_indoor', 'duration_seconds', 'avg_power',
        'normalized_power', 'avg_hr', 'avg_power_source', 'best_efforts')

    ridden, powered, steady = [], [], {'outdoor': [], 'indoor': []}
    # A ride imported twice (Strava and a FIT file) counts once, as in the season load.
    for started, _, pk, sport, indoor, duration, power, normalized, heart, source, efforts in unique_activity_loads(rows):
        efforts = efforts if isinstance(efforts, dict) else {}
        day = started.astimezone(zone).date()
        if started >= begin:
            ridden.append((day, duration if _number(duration) else 0))
        bests = efforts.get('power') if source != 'estimated' else None
        if isinstance(bests, dict):
            values = {seconds: (bests.get(str(seconds)) or {}).get('value') for seconds in POWER_DURATIONS
                      if isinstance(bests.get(str(seconds)), dict)}
            values = {seconds: watts for seconds, watts in values.items() if _number(watts)}
            if values:
                powered.append({'id': pk, 'at': started, 'date': day.isoformat(), 'power': values})
        if not steady_reason(duration, power, normalized, heart, source, efforts):
            setting = 'indoor' if sport == 'VirtualRide' or indoor else 'outdoor'
            steady[setting].append({'at': started, 'ef': normalized / heart})
    return ridden, powered, steady


def efficiency_setting(steady, begin, ride_type):
    """One Efficiency Factor line, never indoor and outdoor mixed: the chosen ride type's, or with all rides the
    setting with more steady rides from `begin`."""
    return ride_type if ride_type in steady else max(
        ('outdoor', 'indoor'), key=lambda name: sum(ride['at'] >= begin for ride in steady[name]))


def block_response(athlete, today, now, zone, ride_type='all', weeks=WEEKS):
    """The last `weeks` weeks, oldest first and ending with the current one, of dose and response."""
    first = week_start_of(today) - timedelta(weeks=weeks - 1)
    starts = [first + timedelta(weeks=index) for index in range(weeks)]
    begin = datetime.combine(first, time.min, zone)
    ridden, powered, steady = read_rides(athlete, begin, now, zone, ride_type)
    hours = defaultdict(float)
    rides_in_week = defaultdict(int)
    for day, seconds in ridden:
        hours[week_start_of(day)] += seconds
        rides_in_week[week_start_of(day)] += 1
    setting = efficiency_setting(steady, begin, ride_type)

    # The season load's recorded load, strength sessions included with all rides, as on the fitness chart.
    load = defaultdict(float)
    for day in season_load(athlete, today, now, zone, until=today, start=first, ride_type=ride_type)['days']:
        load[week_start_of(date.fromisoformat(day['date']))] += day['recorded']

    zones = weekly_zone_seconds(athlete, first, weeks, zone, ride_type, until=now)
    # High-intensity share from power zone time when any week has it, else from heart-rate zone time.
    metric = 'power' if zones['power']['rides'] else 'heart_rate'
    plans = {week.week_start: week for week in athlete.training_weeks.filter(
        week_start__gte=first, week_start__lte=starts[-1]).only('week_start', 'objective', 'analysis')}

    result = []
    for index, start in enumerate(starts):
        # Each week's windows end at the next Monday's midnight, the same boundary its hours use.
        end = datetime.combine(start + timedelta(weeks=1), time.min, zone)
        split = zone_split(zones[metric]['weeks'][index], metric)
        best, power_rides = {}, {}
        for seconds in POWER_DURATIONS:
            best[str(seconds)], power_rides[str(seconds)] = rolling_best(powered, seconds, end - POWER_WINDOW, end)
        ef, ef_rides = rolling_efficiency(steady[setting], end - EF_WINDOW, end)
        result.append({
            'start': start.isoformat(), 'rides': rides_in_week[start],
            'hours': round(hours[start] / 3600, 2), 'load': round(load[start]),
            'high_pct': round(split['high'] * 100, 1) if split else None,
            'best_power': best, 'power_rides': power_rides, 'ef': ef, 'ef_rides': ef_rides,
            'plan': _plan(plans.get(start)),
        })
    return {
        'today': today.isoformat(), 'weeks': result, 'ef_setting': setting, 'high_metric': metric,
        'rule_confirmed': rules.confirmed('block_response'),
        'rule': {'power_days': rules.BLOCK_RESPONSE_POWER_DAYS, 'ef_days': ROLLING_DAYS,
                 'min_power_rides': rules.BLOCK_RESPONSE_MIN_POWER_RIDES,
                 'min_steady_rides': rules.BLOCK_RESPONSE_MIN_STEADY_RIDES,
                 'high_zones': [position + 1 for position in BANDS[metric]['high']]},
    }
