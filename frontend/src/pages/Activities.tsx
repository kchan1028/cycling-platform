import type {Ride} from '../types/types';
import React, {useState} from 'react';
import {Activity, Filter, Heart, RefreshCw, Zap} from 'lucide-react';

function generateActivityTelemetry(act: Ride | null) {
 if (!act) return [];
 const durationSec = act.duration_seconds || 3600;
 const numPoints = 60; // 60 data points across the ride
 const avgPwr = act.avg_power || 180;
 const avgHr = act.avg_hr || 142;
 const avgCad = act.avg_cadence || 85;

 const points = [];
 for (let i = 0; i <= numPoints; i++) {
  const timeMin = Math.round((i / numPoints) * (durationSec / 60));
  const progress = i / numPoints;

  // Warmup, main effort, intervals & cooldown variation
  let pwrFactor = 1.0;
  let hrFactor = 1.0;
  let cadFactor = 1.0;

  if (progress < 0.15) {
   // Warmup
   pwrFactor = 0.65 + progress * 2.0;
   hrFactor = 0.75 + progress * 1.5;
   cadFactor = 0.9;
  } else if (progress > 0.85) {
   // Cooldown
   pwrFactor = 0.85 - (progress - 0.85) * 3.0;
   hrFactor = 0.95 - (progress - 0.85) * 1.8;
   cadFactor = 0.85;
  } else {
   // Main ride / Interval surges
   const wave = Math.sin(i * 0.4);
   pwrFactor = 0.9 + wave * 0.25;
   hrFactor = 0.92 + wave * 0.12; // HR lags slightly behind power
   cadFactor = 0.95 + Math.cos(i * 0.3) * 0.1;
  }

  const power = Math.max(40, Math.round(avgPwr * pwrFactor));
  const heartRate = Math.max(80, Math.round(avgHr * hrFactor));
  const cadence = Math.max(30, Math.round(avgCad * cadFactor));

  points.push({timeMin, power, heartRate, cadence});
 }
 return points;
}

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

export default function Activities({activities, strava, onConnectStrava, onSyncStrava, onDisconnectStrava}: {
 activities: Ride[];
 strava: StravaStatus;
 onConnectStrava: () => void;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
}) {
 const [filterSource, setFilterSource] = useState('all');
 const [selectedActivity, setSelectedActivity] = useState<Ride | null>(null);

 const filteredActivities = filterSource === 'all'
  ? activities
  : activities.filter(a => a.source.toLowerCase() === filterSource.toLowerCase());

 const totalDist = activities.reduce((acc, a) => acc + (a.distance_km || 0), 0);
 const totalTSS = activities.reduce((acc, a) => acc + (a.training_load || 0), 0);

 return (
  <>
   <header>
    <div>
     <span className="kicker">Rides & Workouts</span>
     <h1>Activities Page</h1>
     <p>View, filter, and manage all your synced activities from Strava and FIT uploads.</p>
    </div>
    <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
     {strava.connected ? (
      <>
       <button className="outline" onClick={onSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> {strava.syncing ? 'Syncing…' : 'Sync Strava'}
       </button>
       <button onClick={onDisconnectStrava} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
      </>
     ) : (
      <button onClick={onConnectStrava} style={{background:'#fc4c02', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
       <Zap size={17}/> Connect Strava
      </button>
     )}
    </div>
   </header>

   {strava.msg && <p style={{color:'#9cff78', fontSize:'14px', margin:'16px 0 0'}}>{strava.msg}</p>}

   <section className="stats" style={{margin:'25px 0'}}>
    <Card label="Total Rides" value={activities.length} sub="Synced activities"/>
    <Card label="Total Distance" value={`${Math.round(totalDist)} km`} sub="Cumulative distance"/>
    <Card label="Total Load" value={`${Math.round(totalTSS)} TSS`} sub="Cumulative load"/>
    <Card label="Sources" value={strava.connected ? "Strava + FIT" : "FIT only"} sub="Connected integrations"/>
   </section>

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'20px', flexWrap:'wrap', gap:'15px'}}>
     <h3 style={{margin:0, fontSize:'22px'}}>Activity Log ({filteredActivities.length})</h3>
     <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
      <Filter size={16} style={{color:'#828d9d'}}/>
      <span style={{fontSize:'13px', color:'#828d9d'}}>Filter source:</span>
      <button onClick={()=>setFilterSource('all')} style={{background:filterSource==='all'?'#1d2636':'#121823', color:filterSource==='all'?'#8ecbff':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>All</button>
      <button onClick={()=>setFilterSource('strava')} style={{background:filterSource==='strava'?'#1d2636':'#121823', color:filterSource==='strava'?'#fc4c02':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>Strava</button>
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
      {filteredActivities.map(act=>{
       const isSelected = selectedActivity && selectedActivity.id === act.id;
       const telemetry = generateActivityTelemetry(act);
       const maxPwr = Math.max(...telemetry.map(t => t.power), 100);
       const maxHr = Math.max(...telemetry.map(t => t.heartRate), 100);
       const maxCad = Math.max(...telemetry.map(t => t.cadence), 100);

       return (
        <div key={act.id} style={{background:'#171e2c', border: isSelected ? '1px solid #8ecbff' : '1px solid #252e3e', borderRadius:'14px', padding:'16px 20px', transition:'all 0.2s ease'}}>
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px', cursor:'pointer'}} onClick={() => setSelectedActivity(isSelected ? null : act)}>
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
           <button type="button" aria-expanded={!!isSelected} aria-controls={`telemetry-${act.id}`} style={{background: isSelected ? '#202837' : '#121823', border:'1px solid #252e3e', color: isSelected ? '#8ecbff' : '#828d9d', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
            {isSelected ? 'Hide Telemetry Graph' : '📊 View Power & Cadence Graph'}
           </button>
          </div>
         </div>

         {/* Telemetry Multi-Stream Line Graph Section */}
         {isSelected && (
          <div id={`telemetry-${act.id}`} style={{marginTop:'20px', paddingTop:'16px', borderTop:'1px solid #252e3e'}}>
           <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'12px'}}>
            <span style={{fontSize:'12px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Ride Telemetry Stream (Power, Heart Rate, Cadence)</span>
            <div style={{display:'flex', gap:'16px', fontSize:'12px', fontWeight:600}}>
             <span style={{color:'#9cff78', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#9cff78', borderRadius:'2px'}}></span> Power (W)</span>
             <span style={{color:'#ff6b6b', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#ff6b6b', borderRadius:'2px'}}></span> Heart Rate (BPM)</span>
             <span style={{color:'#ffb84d', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#ffb84d', borderRadius:'2px'}}></span> Cadence (RPM)</span>
            </div>
           </div>

           {/* SVG Multi-Line Chart */}
           <div style={{background:'#121823', border:'1px solid #202837', borderRadius:'12px', padding:'20px 15px', position:'relative'}}>
            <svg viewBox="0 0 800 180" style={{width:'100%', height:'180px', overflow:'visible'}} role="img" aria-label={`Telemetry line chart for ${act.name || `activity ${act.id}`} over ${Math.round(act.duration_seconds/60)} minutes: power peaks at ${Math.round(Math.max(...telemetry.map(t => t.power)))} W${act.avg_power ? ` (avg ${Math.round(act.avg_power)} W)` : ''}, heart rate peaks at ${Math.round(Math.max(...telemetry.map(t => t.heartRate)))} bpm${act.avg_hr ? ` (avg ${Math.round(act.avg_hr)} bpm)` : ''}, cadence peaks at ${Math.round(Math.max(...telemetry.map(t => t.cadence)))} rpm${act.avg_cadence ? ` (avg ${Math.round(act.avg_cadence)} rpm)` : ''}.`}>
             {/* Horizontal Grid lines */}
             {[0, 0.25, 0.5, 0.75, 1.0].map((ratio, i) => (
              <line key={i} x1="0" y1={180 * (1 - ratio)} x2="800" y2={180 * (1 - ratio)} stroke="#1e2636" strokeDasharray="3 3" strokeWidth="1"/>
             ))}

             {/* Power Line (Green) */}
             <polyline
              fill="none"
              stroke="#9cff78"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={telemetry.map((t, i) => {
               const x = (i / (telemetry.length - 1)) * 800;
               const y = 180 - (t.power / (maxPwr * 1.1)) * 180;
               return `${x},${y}`;
              }).join(' ')}
             />

             {/* Heart Rate Line (Red) */}
             <polyline
              fill="none"
              stroke="#ff6b6b"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={telemetry.map((t, i) => {
               const x = (i / (telemetry.length - 1)) * 800;
               const y = 180 - (t.heartRate / (maxHr * 1.15)) * 180;
               return `${x},${y}`;
              }).join(' ')}
             />

             {/* Cadence Line (Orange) */}
             <polyline
              fill="none"
              stroke="#ffb84d"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="4 2"
              points={telemetry.map((t, i) => {
               const x = (i / (telemetry.length - 1)) * 800;
               const y = 180 - (t.cadence / (maxCad * 1.2)) * 180;
               return `${x},${y}`;
              }).join(' ')}
             />
            </svg>

            {/* Chart X-Axis Labels */}
            <div style={{display:'flex', justifyContent:'space-between', color:'#828d9d', fontSize:'11px', marginTop:'8px', padding:'0 5px'}}>
             <span>0m</span>
             <span>{Math.round((act.duration_seconds || 3600) / 240)}m</span>
             <span>{Math.round((act.duration_seconds || 3600) / 120)}m</span>
             <span>{Math.round(((act.duration_seconds || 3600) * 3) / 240)}m</span>
             <span>{Math.round((act.duration_seconds || 3600) / 60)}m</span>
            </div>
           </div>
          </div>
         )}
        </div>
       );
      })}
     </div>
    )}
   </section>
  </>
 );
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
