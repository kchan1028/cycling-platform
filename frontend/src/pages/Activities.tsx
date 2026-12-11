import type {Ride, Workout} from '../types/types';
import React, {useState} from 'react';
import {Activity, Filter, Heart, RefreshCw, Zap} from 'lucide-react';
import RideDetailModal from '../components/RideDetailModal';
import DeviceConnection from '../components/DeviceConnection';
import type {StravaHistoryControls} from '../hooks/useStrava';

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

export default function Activities({activities, workouts, onRideMatch, onActivitiesChange, strava, stravaHistory, onConnectStrava, onSyncStrava, onDisconnectStrava}: {
 activities: Ride[];
 workouts: Workout[];
 onRideMatch: (rideId: number, workoutId: number | null) => Promise<void>;
 onActivitiesChange: () => void;
 strava: StravaStatus;
 stravaHistory: StravaHistoryControls;
 onConnectStrava: () => void;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
}) {
 const [filterSource, setFilterSource] = useState('all');
 const [selectedActivityId, setSelectedActivityId] = useState<number | null>(null);
 const selectedActivity = activities.find(ride => ride.id === selectedActivityId);

 const hasWahooRides = activities.some(ride => ride.source === 'wahoo');
 const activeFilter = filterSource === 'wahoo' && !hasWahooRides ? 'all' : filterSource;
 const filteredActivities = activeFilter === 'all'
  ? activities
  : activities.filter(a => a.source.toLowerCase() === activeFilter);

 const totalDist = activities.reduce((acc, a) => acc + (a.distance_km || 0), 0);
 const sources = [strava.connected ? 'Strava' : '', hasWahooRides ? 'Wahoo' : '', 'FIT'].filter(Boolean).join(' + ');
 const totalTSS = activities.reduce((acc, a) => acc + (a.training_load || 0), 0);

 return (
  <>
   <header>
    <div>
     <span className="kicker">Rides & Workouts</span>
     <h1>Activities Page</h1>
     <p>View and filter your imported activities.</p>
    </div>
    <div style={{display:'flex', flexWrap:'wrap', gap:'10px', alignItems:'center'}}>
     {strava.connected ? (
      <>
       <button className="outline" onClick={onSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> {strava.syncing && !stravaHistory.running ? 'Syncing…' : 'Sync Strava'}
       </button>
       {stravaHistory.running ? (
        <button type="button" className="outline" onClick={stravaHistory.pause}>Pause history import</button>
       ) : (
        <button type="button" className="outline" onClick={stravaHistory.start} disabled={strava.syncing}>
         {stravaHistory.pending ? 'Resume Strava history import' : 'Import full Strava history'}
        </button>
       )}
       {stravaHistory.needsConnection && (
        <button type="button" className="outline" onClick={onConnectStrava}>Reconnect Strava</button>
       )}
       <button onClick={onDisconnectStrava} disabled={strava.syncing} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
      </>
     ) : (
      <button onClick={onConnectStrava} style={{background:'#fc4c02', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
       <Zap size={17}/> Connect Strava
      </button>
     )}
    </div>
   </header>

   {strava.msg && <p role="status" style={{color:'#9cff78', fontSize:'14px', margin:'16px 0 0'}}>{strava.msg}</p>}

   <DeviceConnection provider="wahoo" showRideImport onActivitiesChange={onActivitiesChange}/>

   <section className="stats" style={{margin:'25px 0'}}>
    <Card label="Total Rides" value={activities.length} sub="Synced activities"/>
    <Card label="Total Distance" value={`${Math.round(totalDist)} km`} sub="Cumulative distance"/>
    <Card label="Total Load" value={`${Math.round(totalTSS)} TSS`} sub="Cumulative load"/>
    <Card label="Sources" value={sources === 'FIT' ? 'FIT only' : sources} sub="Connected integrations"/>
   </section>

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'20px', flexWrap:'wrap', gap:'15px'}}>
     <h3 style={{margin:0, fontSize:'22px'}}>Activity Log ({filteredActivities.length})</h3>
     <div style={{display:'flex', flexWrap:'wrap', gap:'10px', alignItems:'center'}}>
      <Filter size={16} style={{color:'#828d9d'}}/>
      <span style={{fontSize:'13px', color:'#828d9d'}}>Filter source:</span>
      <button onClick={()=>setFilterSource('all')} style={{background:activeFilter==='all'?'#1d2636':'#121823', color:activeFilter==='all'?'#8ecbff':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>All</button>
      <button onClick={()=>setFilterSource('strava')} style={{background:filterSource==='strava'?'#1d2636':'#121823', color:filterSource==='strava'?'#fc4c02':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>Strava</button>
      {hasWahooRides && (
       <button type="button" className="outline" aria-pressed={activeFilter === 'wahoo'} onClick={() => setFilterSource('wahoo')} style={{padding:'6px 12px', fontSize:'13px'}}>
        Wahoo
       </button>
      )}
      <button onClick={()=>setFilterSource('fit')} style={{background:filterSource==='fit'?'#1d2636':'#121823', color:filterSource==='fit'?'#8ecbff':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>FIT File</button>
     </div>
    </div>

    {filteredActivities.length === 0 ? (
     <div style={{textAlign:'center', padding:'40px 20px', color:'#828d9d'}}>
      <Activity size={36} style={{margin:'0 auto 12px', opacity:0.5}}/>
      <p style={{margin:0, fontSize:'16px'}}>No activities synced yet.</p>
      <p style={{fontSize:'13px', marginTop:'6px'}}>Click "Sync Strava" or connect your account to pull in your rides.</p>
     </div>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'16px'}}>
      {filteredActivities.map(act => (
       <div key={act.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px 20px'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px'}}>
         <div style={{display:'flex', gap:'15px', alignItems:'center'}}>
          <div style={{width:'42px', height:'42px', borderRadius:'10px', background: act.source==='strava'?'rgba(252, 76, 2, 0.15)':'rgba(142, 203, 255, 0.15)', display:'flex', alignItems:'center', justifyContent:'center', color: act.source==='strava'?'#fc4c02':'#8ecbff'}}>
           {act.source === 'strava' ? <Zap size={22}/> : <Activity size={22}/>}
          </div>
          <div>
           <div style={{display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap', marginBottom:'2px'}}>
            <strong style={{fontSize:'17px', color:'#f5f7fb'}}>{act.name || `Activity #${act.id}`}</strong>
            <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
           </div>
           <span style={{color:'#828d9d', fontSize:'13px'}}>{new Date(act.started_at).toLocaleString()} • {Math.round(act.duration_seconds/60)} mins • {act.distance_km} km</span>
          </div>
         </div>

         <div style={{display:'flex', gap:'20px', alignItems:'center', flexWrap:'wrap'}}>
          <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.avg_power ? `${Math.round(act.avg_power)} W` : '—'}</strong></div>
          <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Norm Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.normalized_power ? `${Math.round(act.normalized_power)} W` : '—'}</strong></div>
          <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg HR</small><strong style={{fontSize:'15px', color:'#ff6b6b', display:'flex', alignItems:'center', gap:'3px'}}>{act.avg_hr ? <><Heart size={12}/>{Math.round(act.avg_hr)}</> : '—'}</strong></div>
          <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Cadence</small><strong style={{fontSize:'15px', color:'#ffb84d'}}>{act.avg_cadence ? `${Math.round(act.avg_cadence)} rpm` : '—'}</strong></div>
          <div style={{textAlign:'center', background:'#1f2838', padding:'6px 14px', borderRadius:'10px', border:'1px solid #2b364a'}}>
           <small style={{color:'#828d9d', display:'block', fontSize:'10px', textTransform:'uppercase'}}>Training Load</small>
           <strong style={{fontSize:'16px', color:'#8ecbff'}}>{act.training_load} TSS</strong>
          </div>
          <button type="button" className="outline" aria-label={`View ride details: ${act.name || `Activity #${act.id}`}`}
           onClick={() => setSelectedActivityId(act.id)}>
           View ride details
          </button>
         </div>
        </div>
       </div>
      ))}
     </div>
    )}
   </section>
   {selectedActivity && (
    <RideDetailModal key={selectedActivity.id} ride={selectedActivity} workouts={workouts}
     onMatch={workoutId => onRideMatch(selectedActivity.id, workoutId)} onClose={() => setSelectedActivityId(null)}/>
   )}
  </>
 );
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
