"""Season blocks counted back from the rider's A-race date (Profile).

Each week falls in a block, and the block sets the week's objective, which in
turn sets the weekly volume target and how many hard sessions it holds
(planner.OBJECTIVES). Safety comes first: a week that has to absorb a spike
or rebuild consistency keeps that objective whatever the block.

    weeks to race   block   objective
    11 or more      base    aerobic_base           1 hard, volume up
    5-10            build   threshold_development  2 hard
    2-4             peak    vo2_development        2 hard
    0-1             taper   race_preparation       reduced volume
"""
from dataclasses import dataclass

BLOCKS = (
    # (from weeks to race, key, label, objective, what the block is for)
    (11, 'base', 'Base', 'aerobic_base', 'build aerobic volume with one hard session a week'),
    (5, 'build', 'Build', 'threshold_development', 'raise threshold with two hard sessions a week'),
    (2, 'peak', 'Peak', 'vo2_development', 'sharpen with race-like efforts while volume holds'),
    (0, 'taper', 'Taper', 'race_preparation', 'cut volume so you arrive fresh'),
)


@dataclass
class Block:
    key: str
    label: str
    objective: str
    weeks_to_race: int
    purpose: str


def block_for(race_in_days):
    """The block a week starting `race_in_days` before the A race falls in,
    or None without an upcoming race."""
    if race_in_days is None or race_in_days < 0:
        return None
    weeks = race_in_days // 7
    for start, key, label, objective, purpose in BLOCKS:
        if weeks >= start:
            return Block(key, label, objective, weeks, purpose)
    return None
