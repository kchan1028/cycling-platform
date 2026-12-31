import BusyButton from '../components/BusyButton';
import AsyncButton from '../components/AsyncButton';
import {formatDistance} from '../utils/distance';
import type {Athlete, CalendarEvent, Dashboard, DashboardWarning, LoadStatus, Ride, Workout} from '../types/types';
import React, {useRef, useState} from 'react';
import {greeting} from '../utils/greeting';
import {formFinding} from '../utils/chartFindings';
import {Link, useNavigate} from 'react-router-dom';
import {BrainCircuit, CalendarDays, ChevronRight, Megaphone, RefreshCw, Upload, Users, XCircle, Zap} from 'lucide-react';
import {dateKey, formatDay} from '../utils/calendarDates';
import {apiFetch, API_BASE} from '../api';
import {joinEvent, leaveEvent} from '../api/events';
import {uploadFitActivity} from '../api/dashboard';
import {AI_COACH_ENABLED, EVENTS_ENABLED, STRAVA_ENABLED} from '../features';
import WorkoutStepChart from '../components/workout/WorkoutStepChart';
import DeviceConnection from '../components/DeviceConnection';
import DashboardProblem from '../components/DashboardProblem';
import WeeklyRideSummary from '../components/WeeklyRideSummary';
import BikeServiceCard from '../components/BikeServiceCard';
import WeeklySummaryCard from '../components/WeeklySummaryCard';
import {isCyclingRide} from '../utils/rideFormat';
import './today.css';
import DailyCheckIn from '../components/DailyCheckIn';
import {eventDateRange} from '../utils/eventDates';

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

const EVENT_TYPE_LABEL: Record<string, string> = {race: 'Bike Race', run: 'Running Event', club: 'Club Event', other: 'Other'};

export default function Today({
 athlete, state, recommendation, warning, activities, activitiesStatus, strava, announcements,
 onConnectStrava, onSyncStrava, onDisconnectStrava,
 setWorkouts, setCalendarDate, setDeviceSyncStatus, loadDashboard, onAnnouncementChange,
}: {
 athlete: Athlete;
 state: Dashboard['state'];
 recommendation: Dashboard['recommendation'];
 warning: DashboardWarning;
 activities: Ride[];
 activitiesStatus: LoadStatus;
 strava: StravaStatus;
 announcements: CalendarEvent[];
 onConnectStrava: () => Promise<void>;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
 setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>;
 setCalendarDate: (date: Date) => void;
 setDeviceSyncStatus: (status: string) => void;
 loadDashboard: () => void;
 onAnnouncementChange: (updated: CalendarEvent) => void;
}) {
 const navigate = useNavigate();
 const [startingWorkout, setStartingWorkout] = useState(false);
 const [startWorkoutError, setStartWorkoutError] = useState('');
 const [showWorkoutPreview, setShowWorkoutPreview] = useState(false);
 const [joiningEventId, setJoiningEventId] = useState<number | null>(null);
 const fitInput = useRef<HTMLInputElement>(null);
 const [fitUpload, setFitUpload] = useState<{busy: boolean; msg: string; ok: boolean; duplicateOf?: File}>({busy: false, msg: '', ok: true});
 // Keep the original file privately with the ride, so its timeline reopens without uploading it again.
 const [keepFit, setKeepFit] = useState(false);

 const importFit = async (file: File, force = false) => {
  setFitUpload({busy: true, msg: `Importing ${file.name}…`, ok: true});
  try {
   const result = await uploadFitActivity(file, force, keepFit);
   const keptNote = result.keep_error ? ` The file wasn’t kept: ${result.keep_error}` : result.saved_recording ? ' The original file is saved with it.' : '';
   const day = new Date(result.activity.started_at).toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short'});
   if (result.status === 'imported') {
    setFitUpload({busy: false, ok: true, msg: `Imported "${result.activity.name}" (${day}). It's on your calendar and in Activities.${keptNote}`});
    loadDashboard();
   } else if (result.reason === 'probable') {
    // Only a guess: the rider can import it anyway if it's a different ride.
    setFitUpload({busy: false, ok: true, duplicateOf: file,
     msg: `This looks like "${result.activity.name}" (${day}), which is already in your activities, so nothing was added.`});
   } else {
    setFitUpload({busy: false, ok: true,
     msg: `You've already imported this file ("${result.activity.name}", ${day}), so nothing was added.${keptNote}`});
   }
  } catch (err) {
   setFitUpload({busy: false, ok: false, msg: err.message});
  }
 };

 const handleFitFile = (event: React.ChangeEvent<HTMLInputElement>) => {
  const file = event.target.files?.[0];
  event.target.value = '';   // choosing the same file again still fires onChange
  if (file) importFit(file);
 };

 const handleToggleJoin = async (event: CalendarEvent, joining: boolean) => {
  setJoiningEventId(event.id);
  try {
   const updated = joining ? await joinEvent(event.id) : await leaveEvent(event.id);
   onAnnouncementChange(updated);
  } catch (error) {
   setDeviceSyncStatus('Unable to update your RSVP: ' + error.message);
  } finally {
   setJoiningEventId(null);
  }
 };

 const openWorkoutPreview = () => {
  setStartWorkoutError('');
  setShowWorkoutPreview(true);
 };

 const handleConfirmAddWorkout = async () => {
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
      // Keep the recommended plan's own structured notes (parsed back into
      // steps on export) so the workout stays exportable to a bike computer;
      // fall back to the coach's reasoning only if the plan has none.
      notes: recommended.notes || recommendation.reasons.join('\n'),
     }),
    }).then(response => response.json());
    calendarWorkouts = [...current, saved];
   }
   setWorkouts(calendarWorkouts);
   setCalendarDate(today);
   setDeviceSyncStatus(existing ? 'Today’s recommended workout is already on your calendar.' : 'Today’s recommended workout was added to your calendar.');
   setShowWorkoutPreview(false);
   navigate('/calendar');
   loadDashboard();
  } catch (error) {
   setStartWorkoutError('Unable to add workout: ' + error.message);
  } finally {
   setStartingWorkout(false);
  }
 };

 const noLoad = state.has_load === false;

 return (
  <>
   <header><div><span className="kicker">{AI_COACH_ENABLED ? 'Adaptive cycling coach' : 'Adaptive training'}</span><h1>{greeting(athlete.name)}</h1><p>{noLoad ? 'Once your rides have a training load, this page fits itself to your training.' : 'Here’s what your training data says you should do today.'}</p></div></header>
   <DashboardProblem warning={warning} stale="Your training data couldn’t be refreshed, so these numbers may be out of date." onRetry={loadDashboard}/>
   <section className="grid today-recommendation">
    <article className="today"><div className="row"><div><span className="kicker">Today’s recommendation</span><h2>{recommendation.workout.name}</h2></div><div className="score">{Math.round(recommendation.workout.target_intensity*100)}<small>% FTP</small></div></div><div className="meta"><span>{recommendation.workout.duration_minutes} min</span><span>{recommendation.workout.workout_type}</span></div><div style={{margin:'20px 0'}}>{recommendation.workout.structure ? <WorkoutStepChart structure={recommendation.workout.structure} compact/> : null}</div><button onClick={openWorkoutPreview}>Start workout <ChevronRight size={18}/></button></article>
    <article className="coach">{AI_COACH_ENABLED && <BrainCircuit/>}<span className="kicker">{AI_COACH_ENABLED ? 'AI coach' : 'Recommendation insight'}</span><h3>Why this workout?</h3>{recommendation.reasons.map(x=><p key={x}>{x}</p>)}{AI_COACH_ENABLED && <div className="prompt">Ask: “Can I go harder today?”</div>}</article>
   </section>

   <WeeklyRideSummary activities={activities} status={activitiesStatus} onRetry={loadDashboard}/>
   <WeeklySummaryCard/>
   <BikeServiceCard/>

   <section className="stats today-readiness"><Card label="Readiness" value={noLoad ? '—' : `${state.readiness}/100`} sub={noLoad ? 'Needs training load' : 'From fitness and fatigue'}/><Card label="FTP" value={`${athlete.ftp} W`} sub="Current threshold"/><Card label="Fitness" value={noLoad ? '—' : state.chronic_load} sub="Chronic load"/><Card label="Form" value={noLoad ? '—' : state.form} sub="Fitness − fatigue"/></section>
   <DailyCheckIn/>

   {EVENTS_ENABLED && announcements.length > 0 && (
    <section style={{marginTop:'25px'}}>
     <article style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div style={{display:'flex', alignItems:'center', gap:'8px'}}>
        <Megaphone size={18} style={{color:'#ffb84d'}}/>
        <h3 style={{margin:0, fontSize:'18px'}}>Announcements near you</h3>
       </div>
       <button onClick={() => navigate('/events/discover')} style={{background:'#1d2636', color:'#8ecbff', border:'1px solid #252e3e', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', fontWeight:600}}>Find more events &rarr;</button>
      </div>
      <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
       {announcements.map(event => (
        <div key={event.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'12px', background:'#171e2c', padding:'12px 18px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <div>
          <div style={{display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap'}}>
           <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{event.title}</strong>
           <span style={{fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>{EVENT_TYPE_LABEL[event.event_type] || event.event_type}</span>
          </div>
          <div style={{display:'flex', alignItems:'center', gap:'14px', flexWrap:'wrap', marginTop:'4px', fontSize:'12px', color:'#828d9d'}}>
           <span style={{display:'flex', alignItems:'center', gap:'4px'}}><CalendarDays size={13}/> {eventDateRange(event)}</span>
           <span style={{display:'flex', alignItems:'center', gap:'4px'}}><Users size={13}/> {event.participant_count} joined</span>
          </div>
         </div>
         <BusyButton
          onClick={() => handleToggleJoin(event, !event.joined)}
          aria-busy={joiningEventId === event.id} disabled={joiningEventId === event.id}
          style={{background: event.joined ? 'transparent' : '#9cff78', color: event.joined ? '#828d9d' : '#0c1017', border: event.joined ? '1px solid #252e3e' : 'none', padding:'8px 16px', borderRadius:'10px', fontWeight:700, fontSize:'13px', cursor:'pointer', whiteSpace:'nowrap'}}>
          {event.joined ? '✓ Joined' : 'Join'}
         </BusyButton>
        </div>
       ))}
      </div>
     </article>
    </section>
   )}

   {showWorkoutPreview && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'520px', width:'100%'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <span className="kicker">{recommendation.workout.workout_type} Session</span>
        <h3 style={{margin:'4px 0 0', fontSize:'22px', color:'#f5f7fb'}}>{recommendation.workout.name}</h3>
       </div>
       <button onClick={() => setShowWorkoutPreview(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={22}/>
       </button>
      </div>

      <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'16px', textAlign:'center'}}>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Duration</small>
        <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{recommendation.workout.duration_minutes} mins</strong>
       </div>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Target Intensity</small>
        <strong style={{fontSize:'18px', color:'#9cff78'}}>{Math.round(recommendation.workout.target_intensity * 100)}% FTP</strong>
       </div>
      </div>

      <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'16px'}}>
       <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700, display:'block', marginBottom:'6px'}}>Workout steps</span>
       {recommendation.workout.structure
        ? <WorkoutStepChart structure={recommendation.workout.structure} ftp={athlete.performance_data_confirmed ? athlete.ftp : null}/>
        : <p style={{margin:0, fontSize:'13px', color:'#c7cedb', whiteSpace:'pre-wrap'}}>{recommendation.workout.notes}</p>}
      </div>

      <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'20px'}}>
       <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700, display:'block', marginBottom:'6px'}}>Why this workout?</span>
       {recommendation.reasons.map(reason => <p key={reason} style={{margin:'4px 0', fontSize:'13px', color:'#c7cedb'}}>{reason}</p>)}
      </div>

      {startWorkoutError && <p role="alert" className="profile-error" style={{margin:'0 0 12px'}}>{startWorkoutError}</p>}

      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px'}}>
       <button onClick={() => setShowWorkoutPreview(false)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>
        Cancel
       </button>
       <BusyButton
        onClick={handleConfirmAddWorkout}
        aria-busy={startingWorkout} disabled={startingWorkout}
        style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        Add to Calendar <ChevronRight size={16}/>
       </BusyButton>
      </div>
     </div>
    </div>
   )}

   <section className="lower">
    <article aria-label="Training load"><span className="kicker">Training load</span><h3>{noLoad ? 'No training load from your rides yet' : formFinding(state.chronic_load, state.acute_load, state.form)}</h3><div className="load"><div><strong>{noLoad ? '—' : state.chronic_load}</strong><span>Fitness</span></div><div><strong>{noLoad ? '—' : state.acute_load}</strong><span>Fatigue</span></div><div><strong>{noLoad ? '—' : state.form}</strong><span>Form</span></div></div></article>
    <article>
     <span className="kicker">{STRAVA_ENABLED ? 'Connections' : 'Your rides'}</span>
     <h3>{STRAVA_ENABLED ? 'Connect your training data' : 'Add your training data'}</h3>
     <p>{STRAVA_ENABLED ? 'Connect Strava to automatically sync your activities and training load.'
      : 'Upload the FIT file from your bike computer after each ride to update your training load.'}</p>
     {strava.msg && <p style={{color:'#9cff78', fontSize:'13px', margin:'8px 0'}}>{strava.msg}</p>}
     <div style={{display:'flex', gap:'10px', marginTop:'12px', flexWrap:'wrap'}}>
      {strava.connected ? (
       <>
        {STRAVA_ENABLED && <button className="outline" onClick={onSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
         <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> Sync Strava Activities
        </button>}
        <button onClick={onDisconnectStrava} disabled={strava.syncing} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
       </>
      ) : STRAVA_ENABLED && (
       <AsyncButton onClick={onConnectStrava} style={{background:'#cc3d00', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Zap size={17}/> Connect Strava
       </AsyncButton>
      )}
      <BusyButton className="outline" onClick={() => fitInput.current?.click()} aria-busy={fitUpload.busy} disabled={fitUpload.busy}>
       <Upload size={17}/> Upload FIT file
      </BusyButton>
      <input ref={fitInput} type="file" accept=".fit,.FIT" hidden onChange={handleFitFile} aria-label="Ride FIT file"/>
     </div>
     <label style={{display:'flex', gap:'8px', alignItems:'center', fontSize:'13px', color:'#a2adbd', marginTop:'8px'}}>
      <input type="checkbox" checked={keepFit} disabled={fitUpload.busy} onChange={event => setKeepFit(event.target.checked)}/>
      Keep the original file with the ride, so you and any coach you’ve accepted can open its timeline later. Only you can download it, and you can remove it from the ride page.
     </label>
     {fitUpload.msg && <p role={fitUpload.ok ? 'status' : 'alert'} style={{color: fitUpload.ok ? '#9cff78' : '#ff9090', fontSize:'13px', margin:'8px 0 0'}}>{fitUpload.msg}</p>}
     {fitUpload.duplicateOf && !fitUpload.busy && (
      <button className="outline" onClick={() => importFit(fitUpload.duplicateOf!, true)} style={{marginTop:'8px'}}>
       It's a different ride: import anyway
      </button>
     )}
     <DeviceConnection provider="garmin"/>
     <DeviceConnection provider="wahoo" onActivitiesChange={loadDashboard}/>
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
        <div key={act.id} className="today-activity" style={{background:'#171e2c', padding:'12px 18px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <div>
          <div className="today-activity-title">
           {isCyclingRide(act) ?
            <Link to={`/activities/${act.id}`} state={{from: '/today'}}>{act.name || `Activity #${act.id}`}</Link> :
            <strong>{act.name || `Activity #${act.id}`}</strong>}
           <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
          </div>
          <small style={{color:'#828d9d'}}>{formatDay(act.started_at)} • {Math.round(act.duration_seconds/60)} mins • {formatDistance(act.distance_km, athlete.distance_unit, 2)}</small>
         </div>
         <div className="today-activity-metrics">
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
