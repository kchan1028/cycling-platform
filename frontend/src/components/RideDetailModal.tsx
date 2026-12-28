import {formatDistance, useDistanceUnit} from '../utils/distance';
import type {LoadStatus, Ride, Workout} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link, useLocation} from 'react-router-dom';
import {isCyclingRide} from '../utils/rideFormat';
import {XCircle} from 'lucide-react';
import {useDialog} from '../hooks/useDialog';
import {dateKey} from '../utils/calendarDates';
import {formatRideDuration} from '../sections/TrainingCalendar';
import LoadError from './LoadError';
import RideIntervalAnalysis from './RideIntervalAnalysis';
import './rideDetails.css';

// Details of an imported ride, opened from the calendar. Values come straight
// from the import. Only an explicit activity link qualifies for comparison.
export default function RideDetailModal({ride, workouts, workoutsStatus, workoutsLoaded, onRetryWorkouts, onMatch, onClose}: {
 ride: Ride;
 workouts: Workout[];
 workoutsStatus: LoadStatus;
 workoutsLoaded: boolean;
 onRetryWorkouts: () => void;
 onMatch: (workoutId: number | null) => Promise<void>;
 onClose: () => void;
}) {
 const distanceUnit = useDistanceUnit();
 const location = useLocation();
 const dialogRef = useDialog(true, onClose);
 const started = new Date(ride.started_at);
 const rideDate = dateKey(started);
 const matchedWorkout = workouts.find(workout => workout.completed_activity === ride.id);
 const matchedDate = matchedWorkout?.scheduled_date ?? rideDate;
 const matchedSelection = matchedWorkout ? String(matchedWorkout.id) : '';
 const [workoutDate, setWorkoutDate] = useState(matchedDate);
 const [selection, setSelection] = useState(matchedSelection);
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const options = workouts.filter(workout => workout.scheduled_date === workoutDate
  && workout.workout_type !== 'Strength' && workout.workout_type !== 'Rest'
  && (workout.completed_activity == null || workout.completed_activity === ride.id));

 useEffect(() => {
  setWorkoutDate(matchedDate);
  setSelection(matchedSelection);
 }, [matchedDate, matchedSelection]);

 async function saveMatch(workoutId: number | null) {
  setSaving(true);
  setError('');
  try {
   await onMatch(workoutId);
  } catch (err) {
   setError(err.message);
  } finally {
   setSaving(false);
  }
 }
 const otherPlanned = workouts.filter(workout => workout.scheduled_date === rideDate && workout.id !== matchedWorkout?.id);
 const differenceMinutes = Math.round(ride.duration_seconds / 60) - (matchedWorkout?.duration_minutes ?? 0);
 const stats: [string, string][] = [
  ['Duration', formatRideDuration(ride.duration_seconds)],
  ['Distance', ride.distance_km != null ? formatDistance(ride.distance_km, distanceUnit, 1, 1) : ''],
  ['Avg power', ride.avg_power != null ? `${Math.round(ride.avg_power)} W` : ''],
  ['Normalized power', ride.normalized_power != null ? `${Math.round(ride.normalized_power)} W` : ''],
  ['Avg heart rate', ride.avg_hr != null ? `${Math.round(ride.avg_hr)} bpm` : ''],
  ['Avg cadence', ride.avg_cadence != null ? `${Math.round(ride.avg_cadence)} rpm` : ''],
  ['Training load', ride.training_load != null ? `${Math.round(ride.training_load)} TSS` : ''],
 ].filter((stat): stat is [string, string] => !!stat[1]);

 return (
  <div className="ride-detail-overlay">
   <div ref={dialogRef} className="ride-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="ride-detail-title" tabIndex={-1}>
    <div className="ride-detail-heading">
     <div>
      <span className="kicker">{ride.source === 'strava' ? 'Strava ride' : ride.source === 'wahoo' ? 'Wahoo ride' : 'Ride'}</span>
      <h3 id="ride-detail-title" style={{margin:'4px 0 2px', fontSize:'22px', color:'#f5f7fb'}}>{ride.name || `Activity #${ride.id}`}</h3>
      <p style={{margin:0, color:'#828d9d', fontSize:'13px'}}>
       {started.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'})} at {started.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}
      </p>
     </div>
     <button type="button" className="ride-detail-close" aria-label="Close" onClick={onClose}>
      <XCircle size={22}/>
     </button>
    </div>

    <div className="ride-detail-content">
     <dl className="ride-detail-stats">
      {stats.map(([label, value]) => (
       <div key={label} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'12px'}}>
        <dt style={{color:'#828d9d', fontSize:'11px', textTransform:'uppercase', fontWeight:700}}>{label}</dt>
        <dd style={{margin:'4px 0 0', color:'#f5f7fb', fontSize:'18px', fontWeight:700}}>{value}</dd>
       </div>
      ))}
     </dl>
     {isCyclingRide(ride) && (
      <Link className="ride-analysis-link" to={`/activities/${ride.id}`} state={{from: location.pathname}}>Open ride analysis</Link>
     )}

     {!!ride.coach_feedback?.length && (
      <section aria-labelledby="ride-feedback-title" style={{marginTop:'16px', background:'#171e2c', border:'1px solid #3a3320', borderRadius:'12px', padding:'12px'}}>
       <h4 id="ride-feedback-title" style={{margin:'0 0 8px', fontSize:'14px'}}>Coach feedback</h4>
       {ride.coach_feedback.map(note => (
        <blockquote key={note.id} style={{margin:'0 0 8px', color:'#e6eaf2', fontSize:'14px', whiteSpace:'pre-wrap'}}>
         {note.body}
         <footer style={{marginTop:'4px', color:'#828d9d', fontSize:'12px'}}>{note.coach_name}, {new Date(note.created_at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}</footer>
        </blockquote>
       ))}
      </section>
     )}

     {matchedWorkout && (
      <section aria-labelledby="ride-comparison-title" style={{marginTop:'16px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'12px'}}>
       <h4 id="ride-comparison-title" style={{margin:'0 0 6px', fontSize:'14px'}}>Planned vs. actual</h4>
       <p style={{margin:'0 0 8px', color:'#c7cedb', fontSize:'13px'}}>{matchedWorkout.name}</p>
       <dl style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(112px, 1fr))', gap:'8px', margin:0, fontSize:'13px'}}>
        <div><dt>Planned duration</dt><dd style={{margin:0, fontWeight:700}}>{formatRideDuration(matchedWorkout.duration_minutes * 60)}</dd></div>
        <div><dt>Actual duration</dt><dd style={{margin:0, fontWeight:700}}>{formatRideDuration(ride.duration_seconds)}</dd></div>
        <div><dt>Time difference</dt><dd style={{margin:0, fontWeight:700}}>{differenceMinutes === 0 ? 'On target' : `${Math.abs(differenceMinutes)} min ${differenceMinutes > 0 ? 'longer' : 'shorter'}`}</dd></div>
       </dl>
      </section>
     )}

     {/* Until the workouts load, an empty list doesn't mean nothing was planned. */}
     {workoutsStatus === 'error' && <LoadError onRetry={onRetryWorkouts}
      message={workoutsLoaded ? 'Your workouts couldn’t be refreshed, so the ones here may be out of date.' : 'Your workouts couldn’t be loaded, so this ride can’t be matched to one yet.'}/>}
     {!workoutsLoaded && workoutsStatus === 'loading' && <p role="status">Loading your workouts…</p>}

     {workoutsLoaded && <details className="ride-detail-disclosure" open={!matchedWorkout}>
      <summary tabIndex={0}>{matchedWorkout ? 'Edit workout match' : 'Workout match'}</summary>
      <form onSubmit={event => {
       event.preventDefault();
       if (!saving && options.some(workout => String(workout.id) === selection)) void saveMatch(Number(selection));
      }}>
       <label htmlFor="ride-match-date">Workout date</label>
       <input id="ride-match-date" type="date" value={workoutDate} disabled={saving}
        onChange={event => {
         setWorkoutDate(event.target.value);
         setSelection('');
        }}
        style={{width:'100%', padding:'8px', border:'1px solid #313b4c', borderRadius:'8px', background:'#171e2c', color:'#f5f7fb', colorScheme:'dark'}}/>
       <label htmlFor="ride-match-workout">Cycling workout</label>
       <select id="ride-match-workout" value={selection} onChange={event => setSelection(event.target.value)}
        disabled={saving || options.length === 0}
        style={{width:'100%', padding:'8px', border:'1px solid #313b4c', borderRadius:'8px', background:'#171e2c', color:'#f5f7fb'}}>
        <option value="">{options.length ? 'Choose a workout' : 'No available workouts on this date'}</option>
        {options.map(workout => <option key={workout.id} value={workout.id}>{workout.name} ({workout.duration_minutes} min)</option>)}
       </select>
       {error && <p role="alert" style={{margin:0, color:'#ff9090'}}>{error}</p>}
       <div style={{display:'flex', flexWrap:'wrap', gap:'8px'}}>
        <button type="submit" disabled={saving || !selection || Number(selection) === matchedWorkout?.id}>
         {matchedWorkout ? 'Update match' : 'Link workout'}
        </button>
        {matchedWorkout && (
         <button type="button" className="outline" disabled={saving} onClick={() => void saveMatch(null)}>Remove match</button>
        )}
       </div>
      </form>
     </details>}

     {matchedWorkout && <RideIntervalAnalysis key={matchedWorkout.id} rideId={ride.id} workoutId={matchedWorkout.id} canAnalyzeStrava={ride.source === 'strava' || !!ride.strava_id}/>}

     {workoutsLoaded && (!matchedWorkout || otherPlanned.length > 0) && (
      <div style={{marginTop:'16px', borderTop:'1px solid #252e3e', paddingTop:'14px'}}>
       <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{matchedWorkout ? 'Also planned that day' : 'Planned that day'}</span>
       {otherPlanned.length === 0
        ? <p style={{margin:'6px 0 0', color:'#c7cedb', fontSize:'13px'}}>Nothing was planned for this day.</p>
        : (
         <ul style={{margin:'6px 0 0', paddingLeft:'18px', color:'#c7cedb', fontSize:'13px', lineHeight:1.6}}>
          {otherPlanned.map(workout => (
           <li key={workout.id}>
            {workout.name} ({workout.workout_type}, {workout.duration_minutes} min){workout.status === 'completed' ? ', marked completed' : ''}
           </li>
          ))}
         </ul>
        )}
      </div>
     )}
    </div>
   </div>
  </div>
 );
}
