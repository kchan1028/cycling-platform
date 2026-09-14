import type {Performance} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Filter, FlaskConical, Sliders} from 'lucide-react';

export default function Lab({perfData}: {perfData: Performance | null}) {
 const [labCategoryFilter, setLabCategoryFilter] = useState('all');
 const [labSearch, setLabSearch] = useState('');
 const [simFtp, setSimFtp] = useState(250);
 const [simWeight, setSimWeight] = useState(75);
 const [simWeeklyHours, setSimWeeklyHours] = useState(8);
 const [simRideDuration, setSimRideDuration] = useState(90);
 const [simAvgPower, setSimAvgPower] = useState(210);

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
   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'25px'}}>
    {/* Rider Physiology Simulator */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'22px'}}>
     <div style={{display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px'}}>
      <FlaskConical size={20} style={{color:'#9cff78'}}/>
      <h3 style={{margin:0, fontSize:'18px'}}>Interactive Physiology Simulator</h3>
     </div>

     <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label style={{fontSize:'12px', color:'#828d9d'}}>FTP (Threshold Power)</label>
        <strong style={{color:'#9cff78', fontSize:'13px'}}>{simFtp} W</strong>
       </div>
       <input type="range" min="150" max="450" step="5" value={simFtp} onChange={e=>setSimFtp(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label style={{fontSize:'12px', color:'#828d9d'}}>Athlete Weight</label>
        <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simWeight} kg</strong>
       </div>
       <input type="range" min="50" max="110" step="0.5" value={simWeight} onChange={e=>setSimWeight(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label style={{fontSize:'12px', color:'#828d9d'}}>Weekly Training Availability</label>
        <strong style={{color:'#ffb84d', fontSize:'13px'}}>{simWeeklyHours} Hours/wk</strong>
       </div>
       <input type="range" min="3" max="25" step="1" value={simWeeklyHours} onChange={e=>setSimWeeklyHours(Number(e.target.value))} style={{width:'100%', accentColor:'#ffb84d', cursor:'pointer'}}/>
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
        <label style={{fontSize:'12px', color:'#828d9d'}}>Ride Duration</label>
        <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simRideDuration} mins ({ (simRideDuration / 60).toFixed(1) } hrs)</strong>
       </div>
       <input type="range" min="15" max="360" step="15" value={simRideDuration} onChange={e=>setSimRideDuration(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
      </div>

      <div>
       <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
        <label style={{fontSize:'12px', color:'#828d9d'}}>Average / Normalized Power</label>
        <strong style={{color:'#9cff78', fontSize:'13px'}}>{simAvgPower} W ({ Math.round((simAvgPower / (simFtp || 1)) * 100) }% FTP)</strong>
       </div>
       <input type="range" min="100" max="400" step="5" value={simAvgPower} onChange={e=>setSimAvgPower(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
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
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(320px, 1fr))', gap:'20px'}}>
    {[
     {
      id: 'pd_curve',
      cat: 'power',
      question: 'Power-duration curve',
      sub: 'Is 5s, 30s, 1m, 5m, 20m power improving?',
      tag: '⚡ Power',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: (
       <div style={{display:'flex', flexDirection:'column', gap:'8px'}}>
        <div style={{display:'grid', gridTemplateColumns:'repeat(5, 1fr)', gap:'6px', textAlign:'center'}}>
         {[
          { dur: '5s', w: Math.round(simFtp * 3.8) },
          { dur: '30s', w: Math.round(simFtp * 2.5) },
          { dur: '1m', w: Math.round(simFtp * 1.9) },
          { dur: '5m', w: Math.round(simFtp * 1.28) },
          { dur: '20m', w: Math.round(simFtp * 1.06) },
         ].map(p => (
          <div key={p.dur} style={{background:'#121823', padding:'8px 4px', borderRadius:'8px', border:'1px solid #202837'}}>
           <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>{p.dur}</small>
           <strong style={{fontSize:'13px', color:'#f5f7fb'}}>{p.w}W</strong>
          </div>
         ))}
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'4px 0 0'}}>Status: <strong style={{color:'#9cff78'}}>+3.5% progression</strong> over 30-day window.</p>
       </div>
      )
     },
     {
      id: 'durability',
      cat: 'endurance',
      question: 'Durability',
      sub: 'What happens to numbers after 1,500–3,000+ kJ?',
      tag: '🔋 Durability',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Aerobic Decoupling (&gt;2,000 kJ):</span>
         <strong style={{fontSize:'14px', color:'#9cff78'}}>3.2% (Minimal Fatigue)</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Power retention remains &gt;96% after 2,500 kJ of work completed.</p>
       </div>
      )
     },
     {
      id: 'repeatability',
      cat: 'execution',
      question: 'Repeatability',
      sub: 'Can the rider repeatedly produce race-winning efforts?',
      tag: '🎯 Execution',
      tagBg: 'rgba(255,184,77,0.15)',
      tagColor: '#ffb84d',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Repeated 1m Attack Response:</span>
         <strong style={{fontSize:'13px', color:'#ffb84d'}}>5 / 6 Successful Reps</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Repeatability index is high for criterium surge demands.</p>
       </div>
      )
     },
     {
      id: 'race_demands',
      cat: 'execution',
      question: 'Race demands',
      sub: 'What power is actually required in target races?',
      tag: '🏁 Target Race',
      tagBg: 'rgba(209,112,255,0.15)',
      tagColor: '#d170ff',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Target Criterium NP Target:</span>
         <strong style={{fontSize:'14px', color:'#d170ff'}}>{Math.round(simFtp * 0.95)} W ({ (simFtp * 0.95 / (simWeight || 1)).toFixed(1) } W/kg)</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Requires 45 mins at high variability (VI &gt; 1.22).</p>
       </div>
      )
     },
     {
      id: 'interval_execution',
      cat: 'execution',
      question: 'Interval execution',
      sub: 'Did the athlete execute the intended physiological stimulus?',
      tag: '🎯 Quality',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Target Zone Compliance:</span>
         <strong style={{fontSize:'14px', color:'#9cff78'}}>94% Time in Target Zone</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Pacing was smooth without premature fading on early reps.</p>
       </div>
      )
     },
     {
      id: 'training_load',
      cat: 'endurance',
      question: 'Training load',
      sub: 'Is load progressing without compromising quality/recovery?',
      tag: '📊 Load PMC',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: (
       <div>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'6px', textAlign:'center'}}>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>CTL</small><strong style={{color:'#8ecbff'}}>{perfData ? perfData.training_load.ctl : 16}</strong></div>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>ATL</small><strong style={{color:'#ffb84d'}}>{perfData ? perfData.training_load.atl : 6}</strong></div>
         <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>TSB</small><strong style={{color:'#9cff78'}}>{perfData ? perfData.training_load.tsb : 10}</strong></div>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Load ramp rate is optimal (&lt;7 CTL points/week).</p>
       </div>
      )
     },
     {
      id: 'power_hr',
      cat: 'readiness',
      question: 'Power/HR relationship',
      sub: 'Is aerobic efficiency improving?',
      tag: '❤️ Efficiency',
      tagBg: 'rgba(255,107,107,0.15)',
      tagColor: '#ff6b6b',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Efficiency Factor (EF):</span>
         <strong style={{fontSize:'14px', color:'#8ecbff'}}>{perfData ? perfData.hr_vs_power.efficiency_factor : 1.38}</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Lower HR at same power indicates cardiac adaptation.</p>
       </div>
      )
     },
     {
      id: 'recovery',
      cat: 'readiness',
      question: 'Recovery/readiness',
      sub: 'Is the athlete ready for another quality session?',
      tag: '❤️ Recovery',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Readiness Score:</span>
         <strong style={{fontSize:'14px', color:'#9cff78'}}>{perfData ? perfData.training_load.readiness : 90} / 100 (Fresh)</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Ready for high-intensity interval stimulus today.</p>
       </div>
      )
     },
     {
      id: 'fueling',
      cat: 'readiness',
      question: 'Fueling',
      sub: 'Does performance deteriorate when carbohydrate availability is inadequate?',
      tag: '🍌 Fueling',
      tagBg: 'rgba(255,184,77,0.15)',
      tagColor: '#ffb84d',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Carb Intake Rate:</span>
         <strong style={{fontSize:'13px', color:'#ffb84d'}}>60 - 80 g/hr Recommended</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Glycogen depletion threshold estimated at ~1,800 kJ.</p>
       </div>
      )
     },
     {
      id: 'environment',
      cat: 'execution',
      question: 'Heat/altitude',
      sub: 'How does environment affect performance?',
      tag: '🌡️ Environment',
      tagBg: 'rgba(142,203,255,0.15)',
      tagColor: '#8ecbff',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Heat Derating Factor:</span>
         <strong style={{fontSize:'13px', color:'#8ecbff'}}>Normal (&lt;22°C)</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>No thermal penalty applied to current target power.</p>
       </div>
      )
     },
     {
      id: 'aerodynamics',
      cat: 'power',
      question: 'Aerodynamics',
      sub: 'For TT/road: power vs speed/CdA context',
      tag: '💨 Aero / CdA',
      tagBg: 'rgba(209,112,255,0.15)',
      tagColor: '#d170ff',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Estimated CdA:</span>
         <strong style={{fontSize:'13px', color:'#d170ff'}}>0.285 m² (Drops Position)</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>250W power output yields ~38.5 km/h on flat road.</p>
       </div>
      )
     },
     {
      id: 'body_comp',
      cat: 'power',
      question: 'Body composition',
      sub: 'Absolute W and W/kg depending on race demands',
      tag: '⚖️ Body Comp',
      tagBg: 'rgba(156,255,120,0.15)',
      tagColor: '#9cff78',
      content: (
       <div>
        <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
         <span style={{fontSize:'12px', color:'#828d9d'}}>Power-to-Weight Ratio:</span>
         <strong style={{fontSize:'14px', color:'#9cff78'}}>{(simFtp / (simWeight || 1)).toFixed(2)} W/kg</strong>
        </div>
        <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>{simFtp} W absolute power favors flat/crit power; {simWeight} kg weight.</p>
       </div>
      )
     },
    ]
    .filter(item => {
     const matchesCategory = labCategoryFilter === 'all' || item.cat === labCategoryFilter;
     const matchesSearch = !labSearch.trim() ||
      item.question.toLowerCase().includes(labSearch.toLowerCase()) ||
      item.sub.toLowerCase().includes(labSearch.toLowerCase());
     return matchesCategory && matchesSearch;
    })
    .map(card => (
     <div key={card.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
      <div>
       <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px'}}>
        <h4 style={{margin:0, fontSize:'16px', color:'#f5f7fb'}}>{card.question}</h4>
        <span style={{background:card.tagBg, color:card.tagColor, padding:'2px 8px', borderRadius:'6px', fontSize:'11px', fontWeight:700}}>{card.tag}</span>
       </div>
       <p style={{color:'#828d9d', fontSize:'12px', margin:'0 0 12px', lineHeight:'1.4'}}>{card.sub}</p>
      </div>
      <div>
       {card.content}
      </div>
     </div>
    ))}
   </div>
  </>
 );
}
