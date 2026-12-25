"""Typed models for the weekly planner. Plain dataclasses so the pipeline can
run (and be tested) without the database; persist.py maps them to models."""
from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from typing import Literal, Optional

Source = Literal['strava', 'calculated', 'coach']

RIDE_SPORTS = {'Ride', 'VirtualRide', 'GravelRide', 'MountainBikeRide', 'EMountainBikeRide', 'Velomobile', 'Handcycle'}
RUN_SPORTS = {'Run', 'TrailRun', 'VirtualRun'}
STRENGTH_SPORTS = {'WeightTraining', 'Workout', 'Crossfit', 'Yoga', 'Pilates'}
# Recorded and shown, but too light to add training load, so they never raise fitness or fatigue.
NO_LOAD_SPORTS = {'Yoga'}

# Planned-session kinds the generator and the editor understand.
SessionType = Literal['rest', 'recovery', 'endurance', 'endurance_cadence', 'long_controlled',
                      'tempo', 'sweet_spot', 'threshold', 'vo2', 'anaerobic', 'sprint', 'ftp_test']
Objective = Literal['rebuild_consistency', 'aerobic_base', 'resume_intensity', 'threshold_development',
                    'vo2_development', 'race_preparation', 'recovery', 'maintain', 'progressive_overload']


@dataclass
class Sourced:
    """A value with where it came from and, for interpretations, the evidence."""
    label: str
    value: object
    source: Source
    detail: str = ''

    def as_dict(self):
        return asdict(self)


@dataclass
class ActivityRecord:
    """A completed activity as reported by Strava (or uploaded)."""
    id: Optional[int]
    strava_id: Optional[int]
    name: str
    sport_type: str
    started_at: datetime
    moving_seconds: int
    distance_m: float = 0
    elevation_m: Optional[float] = None
    avg_watts: Optional[float] = None
    avg_hr: Optional[float] = None
    max_hr: Optional[float] = None
    avg_cadence: Optional[float] = None
    relative_effort: Optional[int] = None
    power_bests: dict = field(default_factory=dict)
    description: str = ''

    @property
    def day(self) -> date:
        return self.started_at.date()

    @property
    def is_ride(self):
        return self.sport_type in RIDE_SPORTS


@dataclass
class Zones:
    """Strava training zones. Absent values stay None."""
    ftp: Optional[int] = None
    ftp_is_estimated: Optional[bool] = None
    ftp_unchanged_since: Optional[date] = None
    hr_zones: Optional[list] = None   # [[min, max|None], ...] five zones
    hr_zone_source: str = ''
    ftp_source: str = ''              # whose FTP: 'this_week', 'profile' or 'strava'


@dataclass
class WeekSummary:
    """Training metrics for one Monday-Sunday week (all calculated)."""
    start: date
    ride_seconds: int = 0
    rides: int = 0
    ride_days: int = 0
    weekday_ride_days: int = 0
    distance_km: float = 0
    elevation_m: float = 0
    elevation_known: bool = True
    longest_ride_seconds: int = 0
    hard_days: int = 0
    easy_rides: int = 0
    run_seconds: int = 0
    strength_sessions: int = 0

    @property
    def ride_hours(self):
        return self.ride_seconds / 3600


@dataclass
class IntensityTarget:
    """How a step's intensity is expressed: % FTP, HR bpm, or RPE only."""
    mode: Literal['power', 'hr', 'rpe']
    low: Optional[float] = None
    high: Optional[float] = None
    rpe: str = ''

    def canonical(self):
        if self.mode == 'power':
            return {'type': 'power_ftp', 'low': self.low, 'high': self.high}
        if self.mode == 'hr':
            return {'type': 'hr_bpm', 'low': self.low, 'high': self.high}
        return {'type': 'none'}


@dataclass
class AthleteState:
    as_of: date
    zones: Zones
    ftp_status: Literal['current', 'possibly_stale', 'estimated', 'missing']
    target_mode: Literal['power', 'hr', 'rpe']
    assessments: dict           # key -> Sourced (value is the rating)
    snapshot: dict              # 'last_8_weeks' / 'last_7_days' -> [Sourced]
    observations: list          # [Sourced] neutral observations, never diagnoses
    data_gaps: list             # [str]
    facts: dict                 # numbers the planner reasons from


@dataclass
class PlannedSession:
    day: date
    session_type: str
    title: str
    workout_type: str
    duration_minutes: int
    hard: bool
    purpose: str
    why: str
    guidance: dict              # {'power': str, 'hr': str, 'rpe': str, 'talk': str, 'terrain': str}
    params: dict                # inputs to sessions.build(), so edits can rebuild the structure
    structure: Optional[dict]   # canonical structure; None for rest days
    limiter: str = ''           # why the session trains the rider's power-profile limiter, when it does
    limiter_how: str = ''       # how that session was chosen, with the rider's numbers


@dataclass
class LoadCheck:
    label: str
    planned: str
    recent: str
    change: str
    status: Literal['ok', 'watch', 'spike']
    note: str = ''


@dataclass
class TrainingWeekPlan:
    week_start: date
    objective: str
    objective_label: str
    objective_reason: str
    target_minutes: int
    sessions: list              # [PlannedSession], one or more per day
    load_checks: list           # [LoadCheck]
    coach_notes: dict           # objective, hardest, recovery, watch, change_triggers
    state: AthleteState
    kept: list = field(default_factory=list)   # the rider's own rides the plan was built around
    own_schedule: list = field(default_factory=list)   # all own workouts generation depended on
    season_applied: bool = False   # the season block chose this week's objective
    hours_limit: Optional[float] = None   # riding hours the rider said they have this week
    done_minutes: int = 0   # generated rides already done that a rebuild keeps
    test_note: Optional[str] = None   # why an asked-for FTP test isn't in the week
    done_days: set = field(default_factory=set)   # their dates (the save keeps those days as they are)
    own_sessions: list = field(default_factory=list)   # the rider's own rides, for notes and checks only
