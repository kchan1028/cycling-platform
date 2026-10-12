"""Data-driven weekly planning, kept out of views and React.

    Strava data (Activity rows + Athlete.training_zones)
      -> metrics.py   training metrics per week and per window      [calculated]
      -> state.py     athlete state: FTP status, assessments         [calculated + coach]
      -> planner.py   objective, day layout, load checks, notes      [coach]
      -> sessions.py  structured workouts in the canonical format    [coach]
      -> persist.py   TrainingWeek + Workout rows; edits; planned vs completed
      -> exporters    (training.services.exporters) FIT/ZWO/ERG for the device

Every value shown to the athlete carries a provenance: 'strava' (as reported),
'calculated' (derived here from Strava values) or 'coach' (an interpretation).
Nothing is invented: a missing input becomes a data gap, not a default.
"""
GENERATOR_VERSION = '1'
