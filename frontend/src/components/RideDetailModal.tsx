import type {Ride, Workout} from '../types/types';
import React, {useState} from 'react';
import {XCircle} from 'lucide-react';
import {useDialog} from '../hooks/useDialog';
import {dateKey} from '../utils/calendarDates';
import {formatRideDuration} from '../sections/TrainingCalendar';
import RideIntervalAnalysis from './RideIntervalAnalysis';

// Details of an imported ride, opened from the calendar. Values come straight
// from the import. Only an explicit activity link qualifies for comparison.
export default function RideDetailModal({ride, matchedWorkout, matchCandidates, planned, onMatch, onClose}: {
 ride: Ride;
 matchedWorkout?: Workout;
 matchCandidates: Workout[];
 planned: Workout[];
 onMatch: (workoutId: number | null) => Promise<void>;
 onClose: () => void;
}) {
 const dialogRef = useDialog(true, onClose);
 const started = new Date(ride.started_at);
 const [workoutDate, setWorkoutDate] = useState(matchedWorkout?.scheduled_date ?? dateKey(started));
 const [selection, setSelection] = useState(matchedWorkout ? String(matchedWorkout.id) : '');
 const [saving, setSaving] = useState(false);
 const [error, setError] = useState('');
 const options = matchCandidates.filter(workout => workout.scheduled_date === workoutDate);

 async function saveMatch(workoutId: number | null) {
  setSaving(true);
  setError('');
  try {
   await onMatch(workoutId);
   setSelection(workoutId === null ? '' : String(workoutId));
  } catch (err) {
   setError(err.message);
  } finally {
   setSaving(false);
  }
 }
 const otherPlanned = planned.filter(workout => workout.id !== matchedWorkout?.id);
 const differenceMinutes = Math.round(ride.duration_seconds / 60) - (matchedWorkout?.duration_minutes ?? 0);
 const stats: [string, string][] = [
  ['Duration', formatRideDuration(ride.duration_seconds)],
  ['Distance', ride.distance_km != null ? `${ride.distance_km.toFixed(1)} km` : ''],
  ['Avg power', ride.avg_power != null ? `${Math.round(ride.avg_power)} W` : ''],
  ['Normalized power', ride.normalized_power != null ? `${Math.round(ride.normalized_power)} W` : ''],
  ['Avg heart rate', ride.avg_hr != null ? `${Math.round(ride.avg_hr)} bpm` : ''],
  ['Avg cadence', ride.avg_cadence != null ? `${Math.round(ride.avg_cadence)} rpm` : ''],
  ['Training load', ride.training_load != null ? `${Math.round(ride.training_load)} TSS` : ''],
 ].filter((stat): stat is [string, string] => !!stat[1]);

 return (
  <div style={{position:'fixed', inset:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:'16px'}}>
   <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="ride-detail-title" tabIndex={-1}
    style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'560px', width:'100%', maxHeight:'92vh', overflowY:'auto'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'start', gap:'12px', marginBottom:'16px'}}>
     <div>
      <span className="kicker">{ride.source === 'strava' ? 'Strava ride' : 'Ride'}</span>
      <h3 id="ride-detail-title" style={{margin:'4px 0 2px', fontSize:'22px', color:'#f5f7fb'}}>{ride.name}</h3>
      <p style={{margin:0, color:'#828d9d', fontSize:'13px'}}>
       {started.toLocaleDateString(undefined, {weekday: 'long', day: 'numeric', month: 'long'})} at {started.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}
      </p>
     </div>
     <button type="button" aria-label="Close" onClick={onClose} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
      <XCircle size={22}/>
     </button>
    </div>

    <dl style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(140px, 1fr))', gap:'10px', margin:0}}>
     {stats.map(([label, value]) => (
      <div key={label} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'12px'}}>
       <dt style={{color:'#828d9d', fontSize:'11px', textTransform:'uppercase', fontWeight:700}}>{label}</dt>
       <dd style={{margin:'4px 0 0', color:'#f5f7fb', fontSize:'18px', fontWeight:700}}>{value}</dd>
      </div>
     ))}
    </dl>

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

    <form onSubmit={event => {
     event.preventDefault();
     if (!saving && options.some(workout => String(workout.id) === selection)) void saveMatch(Number(selection));
    }} style={{display:'grid', gap:'8px', marginTop:'16px'}}>
     <h4 style={{margin:0, fontSize:'14px'}}>Workout match</h4>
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

    {matchedWorkout && <RideIntervalAnalysis key={matchedWorkout.id} rideId={ride.id} workoutId={matchedWorkout.id} canAnalyzeStrava={ride.source === 'strava'}/>}

    {(!matchedWorkout || otherPlanned.length > 0) && (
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
 );
}
