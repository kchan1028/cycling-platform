import type {Performance as PerformanceData} from '../types/types';
import React from 'react';
import {Award} from 'lucide-react';
import EstimatedCategory from '../components/EstimatedCategory';
import TrainingProgress from '../sections/TrainingProgress';

export default function Performance({perfData, onEditProfile, onScheduleWorkout}: {
 perfData: PerformanceData;
 onEditProfile: () => void;
 onScheduleWorkout: (type: string) => void;
}) {
 return (
  <>
   <header>
    <div>
     <span className="kicker">Analytics & Physiology</span>
     <h1>Performance Metrics</h1>
     <p>In-depth breakdown of power profile, threshold, aerobic decoupling, and fatigue resistance.</p>
    </div>
   </header>

   <section className="stats" style={{margin:'25px 0'}}>
    <Card label="FTP / Threshold" value={`${perfData.athlete.ftp} W`} sub={`Watts @ ${perfData.athlete.weight_kg} kg`}/>
    <Card label="Power-to-Weight" value={`${perfData.w_kg} W/kg`} sub="FTP relative to body weight"/>
    <Card label="Readiness / Form" value={`${perfData.training_load.readiness}/100`} sub={`TSB Form: ${perfData.training_load.tsb > 0 ? '+' : ''}${perfData.training_load.tsb}`}/>
    <Card label="Workout Completion" value={`${perfData.workout_completion_pct}%`} sub="Target compliance rate"/>
   </section>

   <div style={{marginBottom:'20px'}}>
    <EstimatedCategory profile={perfData.athlete} onEdit={onEditProfile} />
   </div>

   <TrainingProgress progression={perfData.progression} onSchedule={onScheduleWorkout} />

   {/* Power Duration Curve Section */}
   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
     <div>
      <span className="kicker">Maximal Power Profile</span>
      <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>1. Power Duration Curve</h3>
     </div>
     <span style={{background:'#1d2636', border:'1px solid #252e3e', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#8ecbff'}}>Peak Outputs</span>
    </div>
    <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(160px, 1fr))', gap:'15px', marginTop:'15px'}}>
     {perfData.power_curve.map(pt => (
      <div key={pt.duration} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px', textAlign:'center'}}>
       <span style={{fontSize:'12px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{pt.duration} — {pt.label}</span>
       <strong style={{display:'block', fontSize:'26px', color:'#f5f7fb', margin:'6px 0'}}>{pt.watts} W</strong>
       <span style={{background:'#202837', color:'#9cff78', padding:'3px 8px', borderRadius:'6px', fontSize:'12px', fontWeight:600}}>{pt.w_kg} W/kg</span>
      </div>
     ))}
    </div>
   </section>

   {/* Peak Performances Section */}
   {perfData.peak_performances && (
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
     <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
      <div>
       <span className="kicker">Records & Achievements</span>
       <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>Peak Performances</h3>
      </div>
      <span style={{background:'rgba(156,255,120,0.15)', border:'1px solid rgba(156,255,120,0.3)', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#9cff78', fontWeight:700, display:'flex', alignItems:'center', gap:'6px'}}>
       <Award size={15}/> Personal Bests
      </span>
     </div>
     <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))', gap:'15px', marginTop:'15px'}}>
      {perfData.peak_performances.map((pk, idx) => (
       <div key={idx} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
        <div>
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px'}}>
          <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{pk.title}</span>
          <span style={{background:'#202837', color:'#8ecbff', padding:'2px 7px', borderRadius:'6px', fontSize:'10px', fontWeight:600}}>{pk.tag}</span>
         </div>
         <strong style={{display:'block', fontSize:'24px', color:'#9cff78', margin:'4px 0'}}>{pk.value}</strong>
         <span style={{fontSize:'13px', color:'#f5f7fb', fontWeight:600, display:'block'}}>{pk.sub}</span>
        </div>
        <div style={{marginTop:'12px', paddingTop:'10px', borderTop:'1px solid #202837', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
         <small style={{color:'#828d9d', fontSize:'11px'}}>{pk.detail}</small>
        </div>
       </div>
      ))}
     </div>
    </section>
   )}

   {/* Grid row: FTP/Zones & W/kg */}
   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'20px'}}>
    {/* 2. FTP & Threshold Zones */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">Power Zones</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>2. FTP & Threshold Zones ({perfData.athlete.ftp} W)</h3>
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {perfData.power_zones.map(z => (
       <div key={z.zone} style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'10px 14px', borderRadius:'10px', border:'1px solid #252e3e'}}>
        <div style={{display:'flex', alignItems:'center', gap:'10px'}}>
         <div style={{width:'12px', height:'12px', borderRadius:'3px', background: z.color}}></div>
         <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{z.zone}</strong>
        </div>
        <span style={{fontSize:'14px', color:'#828d9d', fontWeight:600}}>{z.min} - {z.max} W</span>
       </div>
      ))}
     </div>
    </section>

    {/* 3. W/kg Metric */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
     <div>
      <span className="kicker">Body Composition & Power</span>
      <h3 style={{margin:'4px 0 8px', fontSize:'22px'}}>3. W/kg (Watts per Kilogram)</h3>
      <p style={{color:'#828d9d', fontSize:'14px'}}>Power-to-weight ratio determines climbing performance and race category benchmark.</p>
      <div style={{background:'#171e2c', padding:'20px', borderRadius:'14px', border:'1px solid #252e3e', textAlign:'center', margin:'20px 0'}}>
       <strong style={{fontSize:'38px', color:'#9cff78', display:'block'}}>{perfData.w_kg} W/kg</strong>
       <span style={{color:'#828d9d', fontSize:'13px'}}>{perfData.athlete.ftp} W ÷ {perfData.athlete.weight_kg} kg</span>
      </div>
     </div>
     <div style={{background:'#171e2c', padding:'12px 16px', borderRadius:'10px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
      <span style={{fontSize:'13px', color:'#828d9d'}}>Cat 3 / Competitive Benchmark</span>
      <strong style={{color:'#8ecbff', fontSize:'14px'}}>3.0 - 3.8 W/kg</strong>
     </div>
    </section>
   </div>

   {/* Grid row: Training Load PMC & HR vs Power */}
   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'20px'}}>
    {/* 4. Training Load */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">PMC Metrics</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>4. Training Load (Fitness vs Fatigue)</h3>
     <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'12px', textAlign:'center'}}>
      <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
       <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Fitness (CTL)</span>
       <strong style={{fontSize:'24px', color:'#8ecbff'}}>{perfData.training_load.ctl}</strong>
      </div>
      <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
       <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Fatigue (ATL)</span>
       <strong style={{fontSize:'24px', color:'#ffb84d'}}>{perfData.training_load.atl}</strong>
      </div>
      <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
       <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Form (TSB)</span>
       <strong style={{fontSize:'24px', color:'#9cff78'}}>{perfData.training_load.tsb > 0 ? '+' : ''}{perfData.training_load.tsb}</strong>
      </div>
     </div>
    </section>

    {/* 5. HR vs Power */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">Aerobic Efficiency</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>5. HR vs Power (Efficiency Factor)</h3>
     <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'16px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'12px'}}>
      <div>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Efficiency Factor (EF = NP / HR)</span>
       <strong style={{fontSize:'28px', color:'#8ecbff'}}>{perfData.hr_vs_power.efficiency_factor}</strong>
      </div>
      <div style={{textAlign:'right'}}>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Normalized Power</span>
       <strong style={{fontSize:'16px', color:'#f5f7fb'}}>{perfData.hr_vs_power.avg_np} W @ {perfData.hr_vs_power.avg_hr} bpm</strong>
      </div>
     </div>
    </section>
   </div>

   {/* Grid row: Durability, Completion, Readiness, Cadence, RPE */}
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(280px, 1fr))', gap:'20px'}}>
    {/* 6. Durability */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Fatigue Resistance</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>6. Durability</h4>
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
      <div style={{display:'flex', justifyContent:'space-between', marginBottom:'6px'}}>
       <span style={{color:'#828d9d', fontSize:'13px'}}>Decoupling:</span>
       <strong style={{color:'#9cff78', fontSize:'13px'}}>{perfData.durability.aerobic_decoupling_pct}% (Low Drift)</strong>
      </div>
      <div style={{display:'flex', justifyContent:'space-between'}}>
       <span style={{color:'#828d9d', fontSize:'13px'}}>Durability Rating:</span>
       <strong style={{color:'#8ecbff', fontSize:'13px'}}>{perfData.durability.score}</strong>
      </div>
     </div>
    </section>

    {/* 7. Workout Completion */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Plan Compliance</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>7. Workout Completion</h4>
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
      <span style={{color:'#828d9d', fontSize:'13px'}}>30-Day Completion:</span>
      <strong style={{color:'#9cff78', fontSize:'22px'}}>{perfData.workout_completion_pct}%</strong>
     </div>
    </section>

    {/* 8. Readiness & Form */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Daily Recovery</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>8. Readiness & Form</h4>
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
      <span style={{color:'#828d9d', fontSize:'13px'}}>Readiness Score:</span>
      <strong style={{color:'#8ecbff', fontSize:'22px'}}>{perfData.training_load.readiness} / 100</strong>
     </div>
    </section>

    {/* 9. Cadence */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Pedaling Dynamics</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>9. Cadence</h4>
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
      <div>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Cadence</span>
       <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{perfData.cadence.avg_rpm} RPM</strong>
      </div>
      <span style={{background:'#202837', color:'#9cff78', padding:'4px 10px', borderRadius:'8px', fontSize:'12px', fontWeight:600}}>{perfData.cadence.optimal_range}</span>
     </div>
    </section>

    {/* 10. RPE */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Perceived Exertion</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>10. RPE (Scale 1-10)</h4>
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
      <div>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Session RPE</span>
       <strong style={{fontSize:'18px', color:'#ffb84d'}}>{perfData.rpe.avg_rpe} / 10</strong>
      </div>
      <span style={{color:'#828d9d', fontSize:'13px'}}>{perfData.rpe.description}</span>
     </div>
    </section>
   </div>
  </>
 );
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
