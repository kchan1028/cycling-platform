import {useEffect, useId, useState} from 'react';
import {getSavedWorkouts, type SavedWorkout} from '../../api/workouts';

const durationRanges = [
 {label: 'Up to 45 min', min: 0, max: 45},
 {label: '46–90 min', min: 46, max: 90},
 {label: 'Over 90 min', min: 91, max: Infinity},
];

export default function WorkoutLibraryPicker({revision, onSelect}: {
 revision: number;
 onSelect: (workout: SavedWorkout) => void;
}) {
 const filterId = useId();
 const [workouts, setWorkouts] = useState<SavedWorkout[] | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [search, setSearch] = useState('');
 const [type, setType] = useState('');
 const [duration, setDuration] = useState('');

 useEffect(() => {
  let active = true;
  setError('');
  getSavedWorkouts().then(items => {
   if (active) setWorkouts(items);
  }).catch(error => {
   if (active) setError(error.message);
  });
  return () => { active = false; };
 }, [attempt, revision]);

 if (error) return <div className="workout-library-error">
  <p role="alert">Couldn’t load your workouts. {error}</p>
  <button type="button" className="outline" onClick={() => setAttempt(attempt + 1)}>Retry</button>
 </div>;
 if (!workouts) return <p role="status">Loading saved workouts…</p>;
 if (!workouts.length) return <p>Save a workout from your calendar or the builder to find it here.</p>;

 const types = [...new Set(workouts.map(workout => workout.workout_type))].sort();
 const range = durationRanges.find(range => range.label === duration);
 const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
 const matches = workouts.filter(workout =>
  terms.every(term => workout.name.toLowerCase().includes(term)) &&
  (!type || workout.workout_type === type) &&
  (!range || (workout.duration_minutes >= range.min && workout.duration_minutes <= range.max))
 );

 return <>
  <div className="workout-library-filters">
   <div>
    <label htmlFor={filterId + '-name'}>Search by name</label>
    <input id={filterId + '-name'} type="search" value={search} onChange={event => setSearch(event.target.value)}/>
   </div>
   <div>
    <label htmlFor={filterId + '-type'}>Workout type</label>
    <select id={filterId + '-type'} value={type} onChange={event => setType(event.target.value)}>
     <option value="">All types</option>
     {types.map(type => <option key={type}>{type}</option>)}
    </select>
   </div>
   <div>
    <label htmlFor={filterId + '-duration'}>Duration</label>
    <select id={filterId + '-duration'} value={duration} onChange={event => setDuration(event.target.value)}>
     <option value="">Any duration</option>
     {durationRanges.map(range => <option key={range.label}>{range.label}</option>)}
    </select>
   </div>
  </div>
  {matches.length ? (
   <ul className="workout-library-results" aria-label="Saved workouts">
    {matches.map(workout => <li key={workout.id}>
     <button type="button" className="outline" onClick={() => onSelect(workout)}>
      <strong>{workout.name}</strong>
      <span>{workout.workout_type} · {workout.duration_minutes} min</span>
     </button>
    </li>)}
   </ul>
  ) : <p role="status">No saved workouts match your filters.</p>}
 </>;
}
