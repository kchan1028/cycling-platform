import type {Ride, Workout} from '../types/types';
import React from 'react';
import {XCircle} from 'lucide-react';
import {useDialog} from '../hooks/useDialog';
import {formatRideDuration} from '../sections/TrainingCalendar';

// Details of an imported ride, opened from the calendar. Values come straight
// from the import; a metric the ride didn't record (null) is left out, never
// estimated. Planned workouts are listed for context only: nothing here claims
// this ride was one of them.
export default function RideDetailModal({ride, planned, onClose}: {ride: Ride; planned: Workout[]; onClose: () => void}) {
 const dialogRef = useDialog(true, onClose);
 const started = new Date(ride.started_at);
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

    <div style={{marginTop:'16px', borderTop:'1px solid #252e3e', paddingTop:'14px'}}>
     <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Planned that day</span>
     {planned.length === 0
      ? <p style={{margin:'6px 0 0', color:'#c7cedb', fontSize:'13px'}}>Nothing was planned for this day.</p>
      : (
       <ul style={{margin:'6px 0 0', paddingLeft:'18px', color:'#c7cedb', fontSize:'13px', lineHeight:1.6}}>
        {planned.map(workout => (
         <li key={workout.id}>
          {workout.name} ({workout.workout_type}, {workout.duration_minutes} min){workout.status === 'completed' ? ', marked completed' : ''}
         </li>
        ))}
       </ul>
      )}
    </div>
   </div>
  </div>
 );
}
