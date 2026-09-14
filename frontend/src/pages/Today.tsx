import type {Athlete, Dashboard, Ride, Workout} from '../types/types';
import React, {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {BrainCircuit, ChevronRight, RefreshCw, Upload, Zap} from 'lucide-react';
import {dateKey} from '../utils/calendarDates';
import {apiFetch, API_BASE} from '../api';

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

export default function Today({
 athlete, state, recommendation, api, activities, strava,
 onConnectStrava, onSyncStrava, onDisconnectStrava,
 setWorkouts, setCalendarDate, setDeviceSyncStatus, loadDashboard,
}: {
 athlete: Athlete;
 state: Dashboard['state'];
 recommendation: Dashboard['recommendation'];
 api: string;
 activities: Ride[];
 strava: StravaStatus;
 onConnectStrava: () => void;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
 setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>;
 setCalendarDate: (date: Date) => void;
 setDeviceSyncStatus: (status: string) => void;
 loadDashboard: () => void;
}) {
 const navigate = useNavigate();
 const [startingWorkout, setStartingWorkout] = useState(false);
 const [startWorkoutError, setStartWorkoutError] = useState('');

 const handleStartWorkout = async () => {
  if (startingWorkout) return;
  setStartingWorkout(true);
  setStartWorkoutError('');
  try {
   const today = new Date();
   const scheduledDate = dateKey(today);
   const recommended = recommendation.workout;
   const current = await apiFetch(API_BASE + '/workouts/').then(response => response.json());
   const existing = current.find(workout =>
    workout.scheduled_date === scheduledDate &&
    workout.name === recommended.name &&
    workout.workout_type === recommended.workout_type &&
    workout.duration_minutes === recommended.duration_minutes &&
    workout.target_intensity === recommended.target_intensity
   );
   let calendarWorkouts = current;
   if (!existing) {
    const saved = await apiFetch(API_BASE + '/workouts/', {
     method: 'POST',
     headers: {'Content-Type': 'application/json'},
     body: JSON.stringify({
      ...recommended,
      scheduled_date: scheduledDate,
      status: 'planned',
      notes: recommendation.reasons.join('\n'),
     }),
    }).then(response => response.json());
    calendarWorkouts = [...current, saved];
   }
   setWorkouts(calendarWorkouts);
   setCalendarDate(today);
   setDeviceSyncStatus(existing ? 'Today’s recommended workout is already on your calendar.' : 'Today’s recommended workout was added to your calendar.');
   navigate('/calendar');
   loadDashboard();
  } catch (error) {
   setStartWorkoutError('Unable to add workout: ' + error.message);
  } finally {
   setStartingWorkout(false);
  }
 };

 return (
  <>
   <header><div><span className="kicker">Adaptive cycling coach</span><h1>Good morning, {athlete.name.split(' ')[0]}.</h1><p>Here’s what your training data says you should do today.</p></div><span className="api">{api}</span></header>
   <section className="stats"><Card label="Readiness" value={`${state.readiness}/100`} sub="Ready to train"/><Card label="FTP" value={`${athlete.ftp} W`} sub="Current threshold"/><Card label="Fitness" value={state.chronic_load} sub="Chronic load"/><Card label="Form" value={state.form} sub="Fitness − fatigue"/></section>
   <section className="grid">
    <article className="today"><div className="row"><div><span className="kicker">Today’s recommendation</span><h2>{recommendation.workout.name}</h2></div><div className="score">{Math.round(recommendation.workout.target_intensity*100)}<small>% FTP</small></div></div><div className="meta"><span>{recommendation.workout.duration_minutes} min</span><span>{recommendation.workout.workout_type}</span></div><div className="workout"><div className="bar warm"></div><div className="bar tempo"></div><div className="bar hard"></div><div className="bar easy"></div><div className="bar hard"></div><div className="bar easy"></div><div className="bar hard"></div><div className="bar cool"></div></div><button onClick={handleStartWorkout} disabled={startingWorkout || api !== 'Live API'}>{startingWorkout ? 'Adding to calendar…' : 'Start workout'} <ChevronRight size={18}/></button>{startWorkoutError && <p role="alert" className="profile-error">{startWorkoutError}</p>}</article>
    <article className="coach"><BrainCircuit/><span className="kicker">AI coach</span><h3>Why this workout?</h3>{recommendation.reasons.map(x=><p key={x}>{x}</p>)}<div className="prompt">Ask: “Can I go harder today?”</div></article>
   </section>
   <section className="lower">
    <article><span className="kicker">Training load</span><h3>Fitness vs fatigue</h3><div className="load"><div><strong>{state.chronic_load}</strong><span>Fitness</span></div><div><strong>{state.acute_load}</strong><span>Fatigue</span></div><div><strong>{state.form}</strong><span>Form</span></div></div></article>
    <article>
     <span className="kicker">Import rides</span>
     <h3>Connect your training data</h3>
     <p>Connect Strava to automatically sync your activities and training load.</p>
     {strava.msg && <p style={{color:'#9cff78', fontSize:'13px', margin:'8px 0'}}>{strava.msg}</p>}
     <div style={{display:'flex', gap:'10px', marginTop:'12px', flexWrap:'wrap'}}>
      {strava.connected ? (
       <>
        <button className="outline" onClick={onSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
         <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> {strava.syncing ? 'Syncing…' : 'Sync Strava Activities'}
        </button>
        <button onClick={onDisconnectStrava} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
       </>
      ) : (
       <button onClick={onConnectStrava} style={{background:'#fc4c02', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Zap size={17}/> Connect Strava
       </button>
      )}
      <button className="outline"><Upload size={17}/> Upload FIT file</button>
     </div>
    </article>
   </section>

   {activities.length > 0 && (
    <section style={{marginTop:'25px'}}>
     <article style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <span className="kicker">Recent rides</span>
        <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>Synced Activities ({activities.length})</h3>
       </div>
       <button onClick={() => navigate('/activities')} style={{background:'#1d2636', color:'#8ecbff', border:'1px solid #252e3e', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', fontWeight:600}}>View All Activities &rarr;</button>
      </div>
      <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
       {activities.slice(0, 3).map(act=>(
        <div key={act.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'12px 18px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <div>
          <div style={{display:'flex', alignItems:'center', gap:'8px', marginBottom:'2px'}}>
           <strong style={{fontSize:'16px', color:'#f5f7fb'}}>{act.name || `Activity #${act.id}`}</strong>
           <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
          </div>
          <small style={{color:'#828d9d'}}>{new Date(act.started_at).toLocaleDateString()} • {Math.round(act.duration_seconds/60)} mins • {act.distance_km} km</small>
         </div>
         <div style={{display:'flex', gap:'20px', textAlign:'right'}}>
          <div><small style={{color:'#828d9d', display:'block'}}>Avg Power</small><strong>{act.avg_power ? `${Math.round(act.avg_power)} W` : '—'}</strong></div>
          <div><small style={{color:'#828d9d', display:'block'}}>NP</small><strong>{act.normalized_power ? `${Math.round(act.normalized_power)} W` : '—'}</strong></div>
          <div><small style={{color:'#828d9d', display:'block'}}>Avg Cadence</small><strong>{act.avg_cadence ? `${Math.round(act.avg_cadence)} rpm` : '—'}</strong></div>
          <div><small style={{color:'#828d9d', display:'block'}}>Training Load</small><strong style={{color:'#8ecbff'}}>{act.training_load} TSS</strong></div>
         </div>
        </div>
       ))}
      </div>
     </article>
    </section>
   )}
  </>
 );
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
