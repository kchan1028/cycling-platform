import type {Performance} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Filter, FlaskConical, Sliders} from 'lucide-react';
import MissingData from '../components/MissingData';
import DurabilityTable from '../components/DurabilityTable';
import Repeatability, {repeatabilityTitle, useRepeatability} from '../components/Repeatability';
import Recovery, {recoveryTitle, useRecovery} from '../components/Recovery';
import FuelingFade from '../components/FuelingFade';
import IntervalExecution, {intervalExecutionTitle, useIntervalExecution} from '../components/IntervalExecution';
import Aerodynamics, {aerodynamicsTitle, useDragTests} from '../components/Aerodynamics';
import EnvironmentComparison, {environmentTitle, useEnvironment} from '../components/EnvironmentComparison';
import {fuelingFinding} from '../utils/fuelingFade';
import RiderProfileComparison from '../components/RiderProfileComparison';
import {riderProfileFinding} from '../utils/riderProfile';
import {performanceFindings} from '../utils/performanceFindings';
import {Link} from 'react-router-dom';
import {STRAVA_ENABLED} from '../features';

export default function Lab({perfData}: {perfData: Performance | null}) {
 const [labCategoryFilter, setLabCategoryFilter] = useState('all');
 const [labSearch, setLabSearch] = useState('');
 const [simFtp, setSimFtp] = useState(250);
 const [simWeight, setSimWeight] = useState(75);
 const [simWeeklyHours, setSimWeeklyHours] = useState(8);
 const [simRideDuration, setSimRideDuration] = useState(90);
 const [simAvgPower, setSimAvgPower] = useState(210);
 const [raceFinding, setRaceFinding] = useState<string>();

 const findings = perfData ? performanceFindings(perfData) : null;
 const repeatability = useRepeatability();
 const intervalExecution = useIntervalExecution();
 const environment = useEnvironment();
 const dragTests = useDragTests();
 const recovery = useRecovery();
 const noData = <MissingData>Your performance data didn't load. Reload the page to try again.</MissingData>;

 // Seed the simulator sliders from the athlete's real stats whenever fresh performance data loads.
 useEffect(() => {
  if (perfData?.athlete) {
   setSimFtp(perfData.athlete.ftp || 250);
   setSimWeight(perfData.athlete.weight_kg || 75);
   setSimWeeklyHours(perfData.athlete.weekly_hours || 8);
  }
 }, [perfData]);

 return (
  <>
   <header>
    <div>
     <span className="kicker">Modular Physiology & Analysis Lab</span>
     <h1>Performance Lab</h1>
     <p>Focus on what matters to your current training goal. Filter cards by focus area or search key questions.</p>
    </div>
   </header>

   {/* Category Filter & Search Bar */}
   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'18px 22px', margin:'20px 0', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px'}}>
    <div style={{display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap'}}>
     <Filter size={16} style={{color:'#828d9d'}}/>
     <span style={{fontSize:'13px', color:'#828d9d', marginRight:'4px'}}>Focus Area:</span>
     {[
      { id: 'all', label: 'All Metrics' },
      { id: 'power', label: '⚡ Power & Speed' },
      { id: 'endurance', label: '🔋 Durability & Load' },
      { id: 'readiness', label: '❤️ Recovery & HR' },
      { id: 'execution', label: '🎯 Execution & Race' },
     ].map(cat => (
      <button
       key={cat.id}
       onClick={() => setLabCategoryFilter(cat.id)}
       style={{
        background: labCategoryFilter === cat.id ? '#1d2636' : '#121823',
        color: labCategoryFilter === cat.id ? '#8ecbff' : '#828d9d',
        border: '1px solid ' + (labCategoryFilter === cat.id ? '#252e3e' : '#202837'),
        padding: '6px 14px',
        borderRadius: '10px',
        cursor: 'pointer',
        fontSize: '13px',
        fontWeight: labCategoryFilter === cat.id ? 700 : 500
       }}>
       {cat.label}
      </button>
     ))}
    </div>

    <div style={{position:'relative', minWidth:'220px'}}>
     <input
      type="text"
      placeholder="Search questions or metrics..."
      value={labSearch}
      onChange={e => setLabSearch(e.target.value)}
      style={{
       background:'#171e2c',
       border:'1px solid #252e3e',
       color:'#f5f7fb',
       padding:'8px 14px',
       borderRadius:'10px',
       fontSize:'13px',
       width:'100%',
       outline:'none'
      }}
     />
    </div>
   </section>

   {/* Interactive Lab Simulators (Always Accessible) */}
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap:'20px', marginBottom:'25px'}}>
    {/* Rider Physiology Simulator */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'22px'}}>
     <div style={{display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px'}}>
      <FlaskConical size={20} style={{color:'#9cff78'}}/>
      <h3 style={{margin:0, fontSize:'18px'}}>Interactive Physiology Simulator</h3>
     </div>

     <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label htmlFor="lab-ftp" style={{fontSize:'12px', color:'#828d9d'}}>FTP (Threshold Power)</label>
        <strong style={{color:'#9cff78', fontSize:'13px'}}>{simFtp} W</strong>
       </div>
       <input id="lab-ftp" type="range" min="150" max="450" step="5" value={simFtp} onChange={e=>setSimFtp(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label htmlFor="lab-weight" style={{fontSize:'12px', color:'#828d9d'}}>Athlete Weight</label>
        <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simWeight} kg</strong>
       </div>
       <input id="lab-weight" type="range" min="50" max="110" step="0.5" value={simWeight} onChange={e=>setSimWeight(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label htmlFor="lab-hours" style={{fontSize:'12px', color:'#828d9d'}}>Weekly Training Availability</label>
        <strong style={{color:'#ffb84d', fontSize:'13px'}}>{simWeeklyHours} Hours/wk</strong>
       </div>
       <input id="lab-hours" type="range" min="3" max="25" step="1" value={simWeeklyHours} onChange={e=>setSimWeeklyHours(Number(e.target.value))} style={{width:'100%', accentColor:'#ffb84d', cursor:'pointer'}}/>
      </div>
     </div>

     <div style={{marginTop:'16px', background:'#171e2c', padding:'12px', borderRadius:'10px', border:'1px solid #252e3e', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px', textAlign:'center'}}>
      <div>
       <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Simulated W/kg</small>
       <strong style={{fontSize:'20px', color:'#9cff78'}}>{(simFtp / (simWeight || 1)).toFixed(2)} W/kg</strong>
      </div>
      <div>
       <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Est. Max CTL (Fitness)</small>
       <strong style={{fontSize:'20px', color:'#8ecbff'}}>{Math.round(simWeeklyHours * 8.5)} CTL</strong>
      </div>
     </div>
    </section>

    {/* Ride TSS & Intensity Factor Calculator */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'22px'}}>
     <div style={{display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px'}}>
      <Sliders size={20} style={{color:'#8ecbff'}}/>
      <h3 style={{margin:0, fontSize:'18px'}}>Ride Load (TSS) Calculator</h3>
     </div>

     <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label htmlFor="lab-duration" style={{fontSize:'12px', color:'#828d9d'}}>Ride Duration</label>
        <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simRideDuration} mins ({ (simRideDuration / 60).toFixed(1) } hrs)</strong>
       </div>
       <input id="lab-duration" type="range" min="15" max="360" step="15" value={simRideDuration} onChange={e=>setSimRideDuration(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label htmlFor="lab-power" style={{fontSize:'12px', color:'#828d9d'}}>Average / Normalized Power</label>
        <strong style={{color:'#9cff78', fontSize:'13px'}}>{simAvgPower} W ({ Math.round((simAvgPower / (simFtp || 1)) * 100) }% FTP)</strong>
       </div>
       <input id="lab-power" type="range" min="100" max="400" step="5" value={simAvgPower} onChange={e=>setSimAvgPower(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
      </div>
     </div>

     {(() => {
      const intensityFactor = simAvgPower / (simFtp || 1);
      const tss = Math.round(((simRideDuration * 60) * simAvgPower * intensityFactor) / (simFtp * 3600) * 100);
      return (
       <div style={{marginTop:'22px', background:'#171e2c', padding:'12px', borderRadius:'10px', border:'1px solid #252e3e', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px', textAlign:'center'}}>
        <div>
         <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Intensity Factor (IF)</small>
         <strong style={{fontSize:'20px', color:'#ffb84d'}}>{intensityFactor.toFixed(2)}</strong>
        </div>
        <div>
         <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Calculated TSS</small>
         <strong style={{fontSize:'20px', color:'#8ecbff'}}>{tss} TSS</strong>
        </div>
       </div>
      );
     })()}
    </section>
   </div>

   {/* Modular Question-Driven Lab Modules */}
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap:'20px'}}>
    {[
     {
      id: 'pd_curve',
      cat: 'power',
      question: 'Power-duration curve',
      finding: findings?.power,
      sub: 'Best 5s, 1m, 5m, 20m and 1h power from your recent rides',
      tag: '⚡ Power',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: !perfData ? noData : perfData.power_curve.length === 0
       ? <MissingData>No power best efforts saved in the last {perfData.power_curve_window_days} days. Upload a FIT file{STRAVA_ENABLED && ' or analyze Strava rides in Performance Trends'}.</MissingData>
       : (
       <div style={{display:'flex', flexDirection:'column', gap:'8px'}}>
        <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(64px, 1fr))', gap:'6px', textAlign:'center'}}>
         {perfData.power_curve.map(p => (
          <div key={p.duration} style={{background:'#121823', padding:'8px 4px', borderRadius:'8px', border:'1px solid #202837'}}>
           <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>{p.duration}</small>
           <strong style={{fontSize:'13px', color:'#f5f7fb'}}>{p.watts}W</strong>
          </div>
         ))}
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'4px 0 0'}}>Last {perfData.power_curve_window_days} days, from {perfData.power_curve_rides.with_power} of {perfData.power_curve_rides.in_window} rides with saved power efforts.</p>
       </div>
      )
     },
     {
      id: 'durability',
      cat: 'endurance',
      question: 'Durability',
      finding: findings?.durability,
      sub: 'How well does your power hold up after 1,000–3,000 kJ?',
      tag: '🔋 Durability',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: !perfData ? noData : <DurabilityTable durability={perfData.durability} windowDays={perfData.power_curve_window_days}/>
     },
     {
      id: 'repeatability',
      cat: 'execution',
      question: 'Repeatability',
      finding: repeatabilityTitle(repeatability),
      sub: 'How many hard efforts can you repeat in a ride, and how long can you hold threshold?',
      tag: '🎯 Execution',
      tagBg: 'rgba(255,184,77,0.15)',
      tagColor: '#ffb84d',
      content: <Repeatability state={repeatability}/>
     },
     {
      id: 'race_demands',
      cat: 'execution',
      question: 'Race demands',
      finding: raceFinding ?? 'Your rider profile against earlier periods and your races',
      sub: 'Your best 5 s, 1, 5 and 20-minute W/kg and durability against the 90 days before, your all-time best and your races',
      tag: '🏁 Target Race',
      tagBg: 'rgba(209,112,255,0.15)',
      tagColor: '#d170ff',
      content: <RiderProfileComparison onLoaded={data => setRaceFinding(data && riderProfileFinding(data))}/>
     },
     {
      id: 'interval_execution',
      cat: 'execution',
      question: 'Interval execution',
      finding: intervalExecutionTitle(intervalExecution),
      sub: 'How much of your key sessions’ interval time was in target, over the season?',
      tag: '🎯 Quality',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: <IntervalExecution state={intervalExecution}/>
     },
     {
      id: 'training_load',
      cat: 'endurance',
      question: 'Training load',
      finding: findings?.load,
      sub: 'Is load progressing without compromising quality/recovery?',
      tag: '📊 Load PMC',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: !perfData ? noData : (
       <div>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'6px', textAlign:'center'}}>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>CTL</small><strong style={{color:'#8ecbff'}}>{perfData.training_load.ctl}</strong></div>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>ATL</small><strong style={{color:'#ffb84d'}}>{perfData.training_load.atl}</strong></div>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>TSB</small><strong style={{color:'#9cff78'}}>{perfData.training_load.tsb}</strong></div>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Fitness (CTL) is your 42-day load, fatigue (ATL) your 7-day load, and form (TSB) the difference.</p>
       </div>
      )
     },
     {
      id: 'power_hr',
      cat: 'readiness',
      question: 'Power/HR relationship',
      finding: findings?.efficiency,
      sub: 'Is aerobic efficiency improving?',
      tag: '❤️ Efficiency',
      tagBg: 'rgba(255,107,107,0.15)',
      tagColor: '#ff6b6b',
      content: !perfData ? noData : perfData.hr_vs_power.efficiency_factor === null
       ? <MissingData>Needs rides with both normalized power and heart rate: ride with a power meter and a heart-rate strap, then import from Strava or a FIT file.</MissingData>
       : (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Efficiency Factor (EF), {perfData.hr_vs_power.rides} rides:</span>
         <strong style={{fontSize:'14px', color:'#8ecbff'}}>{perfData.hr_vs_power.efficiency_factor}</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}><Link to="/performance/trends" className="training-analysis-link">Compare with your earlier rides in Performance Trends</Link>.</p>
       </div>
      )
     },
     {
      id: 'recovery',
      cat: 'readiness',
      question: 'Recovery/readiness',
      finding: recoveryTitle(recovery),
      sub: 'Resting heart rate, HRV, sleep and soreness against your usual range over 12 weeks, beside weight, training load, form and weekly work',
      tag: '❤️ Recovery',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: <Recovery state={recovery}/>
     },
     {
      id: 'fueling',
      cat: 'readiness',
      question: 'Fueling',
      finding: perfData?.fueling_fade ? fuelingFinding(perfData.fueling_fade) : undefined,
      sub: 'Do you fade less late in long rides when you take more carbohydrate?',
      tag: '🍌 Fueling',
      tagBg: 'rgba(255,184,77,0.15)',
      tagColor: '#ffb84d',
      content: !perfData?.fueling_fade ? noData : <FuelingFade fade={perfData.fueling_fade}/>
     },
     {
      id: 'environment',
      cat: 'execution',
      question: 'Heat/altitude',
      finding: environmentTitle(environment),
      sub: 'Is your power different at the same heart rate on warmer or higher rides?',
      tag: '🌡️ Environment',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: <EnvironmentComparison state={environment}/>
     },
     {
      id: 'aerodynamics',
      cat: 'power',
      question: 'Aerodynamics',
      finding: aerodynamicsTitle(dragTests),
      sub: 'Which position is fastest for the same power?',
      tag: '💨 Aero / CdA',
      tagBg: 'rgba(209,112,255,0.15)',
      tagColor: '#d170ff',
      content: <Aerodynamics state={dragTests}/>
     },
     {
      id: 'body_comp',
      cat: 'power',
      question: 'Body composition',
      finding: findings?.weight,
      sub: 'Absolute W and W/kg depending on race demands',
      tag: '⚖️ Body Comp',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: !perfData ? noData : perfData.w_kg === null ? <MissingData>{perfData.athlete.weight_kg ? 'Confirm your FTP and weight in Profile to see power-to-weight.' : 'Add your weight in Profile to see power-to-weight.'}</MissingData> : (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Power-to-Weight Ratio:</span>
         <strong style={{fontSize:'14px', color:'#9cff78'}}>{perfData.w_kg} W/kg</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>{perfData.athlete.ftp} W FTP at {perfData.athlete.weight_kg} kg, from your profile.</p>
       </div>
      )
     },
    ]
    .filter(item => {
     const matchesCategory = labCategoryFilter === 'all' || item.cat === labCategoryFilter;
     const matchesSearch = !labSearch.trim() ||
      item.question.toLowerCase().includes(labSearch.toLowerCase()) ||
      item.finding?.toLowerCase().includes(labSearch.toLowerCase()) ||
      item.sub.toLowerCase().includes(labSearch.toLowerCase());
     return matchesCategory && matchesSearch;
    })
    .map(card => (
     <article key={card.id} aria-label={card.question} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
      <div>
       <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start', flexWrap:'wrap', gap:'6px', marginBottom:'8px'}}>
        <h4 style={{margin:0, fontSize:'16px', color:'#f5f7fb'}}>{card.finding ?? card.question}</h4>
        <span style={{background:card.tagBg, color:card.tagColor, padding:'2px 8px', borderRadius:'6px', fontSize:'11px', fontWeight:700}}>{card.tag}</span>
       </div>
       <p style={{color:'#828d9d', fontSize:'12px', margin:'0 0 12px', lineHeight:'1.4'}}>{card.sub}</p>
      </div>
      <div>
       {card.content}
      </div>
     </article>
    ))}
   </div>
  </>
 );
}
