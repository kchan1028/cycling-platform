import type {Performance as PerformanceData, PeriodComparison, PeriodValue} from '../types/types';
import React, {useEffect, useState} from 'react';
import RideTypeSelect from '../components/RideTypeSelect';
import {getPerformance} from '../api/performance';
import type {CyclingRideType} from '../api/trends';
import {Award} from 'lucide-react';
import {Link} from 'react-router-dom';
import {POWER_CURVE_PATH} from '../utils/comparisonPeriods';
import EstimatedCategory from '../components/EstimatedCategory';
import MissingData from '../components/MissingData';
import DurabilityTable from '../components/DurabilityTable';
import DurabilityTrend from '../components/DurabilityTrend';
import PowerProfile from '../components/PowerProfile';
import {comparisonFindings, performanceFindings} from '../utils/performanceFindings';

export default function Performance({perfData, loadError, onRetry, onEditProfile}: {
 perfData: PerformanceData | null;
 loadError: boolean;
 onRetry: () => void;
 onEditProfile: () => void;
}) {
 const [rideType, setRideType] = useState<CyclingRideType>('all');
 return <>
  <header>
   <div>
    <span className="kicker">Analytics & Physiology</span>
    <h1>Performance Metrics</h1>
    <p>Your power profile, durability, threshold, training load and aerobic efficiency, calculated from your own rides.</p>
   </div>
  </header>
  <RideTypeSelect value={rideType} onChange={setRideType}/>
  {rideType === 'all'
   ? perfData ? <PerformanceMetrics perfData={perfData} rideType={rideType} onEditProfile={onEditProfile}/>
    : <PerformanceStatus error={loadError} onRetry={onRetry}/>
   : <FilteredPerformance key={rideType} rideType={rideType} onEditProfile={onEditProfile}/>}
 </>;
}

function PerformanceStatus({error, onRetry}: {error: boolean; onRetry: () => void}) {
 return error ? <div>
  <p role="alert">Could not load performance metrics.</p>
  <button type="button" className="outline" onClick={onRetry}>Try again</button>
 </div> : <p role="status">Loading performance metrics…</p>;
}

function FilteredPerformance({rideType, onEditProfile}: {rideType: CyclingRideType; onEditProfile: () => void}) {
 const [data, setData] = useState<PerformanceData>();
 const [error, setError] = useState(false);
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  getPerformance(rideType, controller.signal)
   .then(result => { if (!controller.signal.aborted) setData(result); })
   .catch(() => { if (!controller.signal.aborted) setError(true); });
  return () => controller.abort();
 }, [rideType, attempt]);

 return data ? <PerformanceMetrics perfData={data} rideType={rideType} onEditProfile={onEditProfile}/> :
  <PerformanceStatus error={error} onRetry={() => { setError(false); setAttempt(value => value + 1); }}/>;
}

function PerformanceMetrics({perfData, rideType, onEditProfile}: {
 perfData: PerformanceData;
 rideType: CyclingRideType;
 onEditProfile: () => void;
}) {
 const profileConfirmed = perfData.athlete.performance_data_confirmed !== false;
 const best20 = perfData.power_curve.find(point => point.seconds === 1200);
 const curveRides = perfData.power_curve_rides;
 const findings = performanceFindings(perfData);
 const comparison = perfData.period_comparison;
 const recent = comparisonFindings(comparison);
 const firstPeak = perfData.peak_performances[0];
 return (
  <>
   <section className="stats" style={{margin:'25px 0'}}>
    <Card label="FTP / Threshold" value={profileConfirmed ? `${perfData.athlete.ftp} W` : '—'} sub={!profileConfirmed ? 'Confirm your FTP in Profile' : perfData.athlete.weight_kg ? `Watts @ ${perfData.athlete.weight_kg} kg` : 'No weight saved in Profile'}/>
    <Card label="Power-to-Weight" value={perfData.w_kg === null ? '—' : `${perfData.w_kg} W/kg`} sub={!profileConfirmed ? 'Confirm your FTP and weight in Profile' : perfData.w_kg === null ? 'Add your weight in Profile' : 'FTP relative to body weight'}/>
    <Card label="Form (TSB)" value={signed(perfData.training_load.tsb)} sub={`Fitness ${perfData.training_load.ctl} · Fatigue ${perfData.training_load.atl}`}/>
    <Card label={`Best 20 min (${perfData.power_curve_window_days} days)`} value={best20 ? `${best20.watts} W` : '—'} sub={best20 ? `${best20.ride} · ${best20.date}` : 'No 20-minute power effort saved yet'}/>
   </section>

   <div style={{marginBottom:'20px'}}>
    <EstimatedCategory profile={perfData.athlete} onEdit={onEditProfile} />
   </div>

   {/* Power Duration Curve Section */}
   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
     <div>
      <span className="kicker">Maximal Power Profile</span>
      <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>{findings.power}</h3>
     </div>
     <span style={{background:'#1d2636', border:'1px solid #252e3e', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#8ecbff'}}>Last {perfData.power_curve_window_days} days</span>
    </div>
    <p data-testid="power-curve-source" style={{color:'#828d9d', fontSize:'13px', margin:0}}>
     {curveRides.with_power} of {curveRides.in_window} rides in the last {perfData.power_curve_window_days} days have saved power efforts.
     FIT uploads save efforts on import. <Link to="/performance/trends" className="training-analysis-link">Analyze Strava rides in Performance Trends</Link>.
    </p>
    <Link className="training-analysis-link" to={POWER_CURVE_PATH}>Compare the last 90 days</Link>
    {perfData.power_curve.length === 0 && <MissingData>No power best efforts saved for this period yet. Ride with a power meter or smart trainer, then import from Strava or a FIT file.</MissingData>}
    <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap:'15px', marginTop:'15px'}}>
     {perfData.power_curve.map(pt => (
      <div key={pt.duration} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px', textAlign:'center'}}>
       <span style={{fontSize:'12px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{pt.duration} — {pt.label}</span>
       <strong style={{display:'block', fontSize:'26px', color:'#f5f7fb', margin:'6px 0'}}>{pt.watts} W</strong>
       {pt.w_kg !== null && <span style={{background:'#202837', color:'#9cff78', padding:'3px 8px', borderRadius:'6px', fontSize:'12px', fontWeight:600}}>{pt.w_kg} W/kg</span>}
       {pt.w_kg !== null && pt.weight_kg != null && <small style={{display:'block', color:'#828d9d', fontSize:'11px', marginTop:'4px'}}>at {pt.weight_kg} kg that day</small>}
       <small style={{display:'block', color:'#828d9d', fontSize:'11px', marginTop:'8px'}}>{pt.ride} · {pt.date}</small>
      </div>
     ))}
    </div>
   </section>

   <PowerProfile rideType={rideType}/>

   {/* Peak Performances Section */}
   {firstPeak && (
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
     <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
      <div>
       <span className="kicker">Records & Achievements</span>
       <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>{firstPeak.title} at {firstPeak.value}</h3>
      </div>
      <span style={{background:'rgba(156,255,120,0.15)', border:'1px solid rgba(156,255,120,0.3)', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#9cff78', fontWeight:700, display:'flex', alignItems:'center', gap:'6px'}}>
       <Award size={15}/> Personal Bests
      </span>
     </div>
     <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap:'15px', marginTop:'15px'}}>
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
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap:'20px', marginBottom:'20px'}}>
    {/* 2. FTP & Threshold Zones */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">Power Zones</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>{profileConfirmed ? `Your zones are based on ${perfData.athlete.ftp} W FTP` : 'Confirm FTP to see your power zones'}</h3>
     {!profileConfirmed && <MissingData>Confirm your FTP in Profile to see power zones.</MissingData>}
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {perfData.power_zones.map(z => (
       <div key={z.zone} style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'10px 14px', borderRadius:'10px', border:'1px solid #252e3e'}}>
        <div style={{display:'flex', alignItems:'center', gap:'10px'}}>
         <div style={{width:'12px', height:'12px', borderRadius:'3px', background: z.color}}></div>
         <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{z.zone}</strong>
        </div>
        <span style={{fontSize:'14px', color:'#828d9d', fontWeight:600}}>{z.max === null ? `${z.min}+ W` : `${z.min}–${z.max - 1} W`}</span>
       </div>
      ))}
     </div>
    </section>

    {/* 3. W/kg Metric */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
     <div>
      <span className="kicker">Power-to-weight</span>
      <h3 style={{margin:'4px 0 8px', fontSize:'22px'}}>{findings.weight}</h3>
      <p style={{color:'#828d9d', fontSize:'14px'}}>Compare this with your own past power-to-weight as your FTP or weight changes.</p>
      <div style={{background:'#171e2c', padding:'20px', borderRadius:'14px', border:'1px solid #252e3e', textAlign:'center', margin:'20px 0'}}>
       {perfData.w_kg === null ? <MissingData>{!profileConfirmed ? 'Confirm your FTP and weight in Profile to see power-to-weight.' : 'Add your weight in Profile to see power-to-weight.'}</MissingData> : <>
        <strong style={{fontSize:'38px', color:'#9cff78', display:'block'}}>{perfData.w_kg} W/kg</strong>
        <span style={{color:'#828d9d', fontSize:'13px'}}>{perfData.athlete.ftp} W ÷ {perfData.athlete.weight_kg} kg</span>
       </>}
      </div>
     </div>
    </section>
   </div>

   {/* Grid row: Training Load PMC & HR vs Power */}
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap:'20px', marginBottom:'20px'}}>
    {/* 4. Training Load */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">PMC Metrics · All activities</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>{findings.load}</h3>
     <div style={{display:'grid', gridTemplateColumns:'repeat(3, minmax(0, 1fr))', gap:'12px', textAlign:'center'}}>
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
       <strong style={{fontSize:'24px', color:'#9cff78'}}>{signed(perfData.training_load.tsb)}</strong>
      </div>
     </div>
     {comparison && <p style={PERIOD_STYLE}>{recent.form}: {signed(comparison.form.previous)} then, {signed(comparison.form.current)} today.</p>}
    </section>

    {/* 5. HR vs Power */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
     <span className="kicker">Aerobic Efficiency</span>
     <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>{findings.efficiency}</h3>
     {perfData.hr_vs_power.efficiency_factor === null ? <MissingData>Needs rides with both normalized power and heart rate: ride with a power meter and a heart-rate strap, then import from Strava or a FIT file.</MissingData> :
     <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'16px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'12px'}}>
      <div>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Efficiency Factor (EF = NP / HR), {perfData.hr_vs_power.rides} rides</span>
       <strong style={{fontSize:'28px', color:'#8ecbff'}}>{perfData.hr_vs_power.efficiency_factor}</strong>
      </div>
      <div style={{textAlign:'right'}}>
       <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Normalized Power</span>
       <strong style={{fontSize:'16px', color:'#f5f7fb'}}>{perfData.hr_vs_power.avg_np} W @ {perfData.hr_vs_power.avg_hr} bpm</strong>
      </div>
     </div>}
     {comparison && <PeriodLine period={comparison.efficiency} days={comparison.days} unit=""/>}
    </section>
   </div>

   {/* Grid row: Durability and Cadence */}
   <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap:'20px'}}>
    {/* 6. Durability */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Durability</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>{findings.durability}</h4>
     <DurabilityTable durability={perfData.durability} windowDays={perfData.power_curve_window_days}/>
    </section>

    {/* 7. Cadence */}
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
     <span className="kicker">Cadence</span>
     <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>{findings.cadence}</h4>
     {perfData.cadence.avg_rpm === null ? <MissingData>No rides with cadence recorded. A cadence sensor or smart trainer records it.</MissingData> :
     <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
      <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg cadence, all {perfData.cadence.rides} rides</span>
      <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{perfData.cadence.avg_rpm} RPM</strong>
     </div>}
     {comparison && <PeriodLine period={comparison.cadence} days={comparison.days} unit=" RPM"/>}
    </section>
   </div>

   {/* 8. Power after work: each ride's effort against the work done before it */}
   <section aria-label="Power after work" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
    <span className="kicker">Power after work</span>
    <DurabilityTrend trend={perfData.durability_trend ?? NO_TREND} windowDays={perfData.power_curve_window_days}/>
   </section>
  </>
 );
}

const PERIOD_STYLE = {fontSize:'13px', color:'#9eacbd', margin:'12px 0 0'};

// The last `days` beside the `days` before, with the rides behind each average.
function PeriodLine({period, days, unit}: {period: PeriodComparison['efficiency']; days: number; unit: string}) {
 const part = (value: PeriodValue) => value.value === null ? 'no rides with the data'
  : `${value.value}${unit} (${value.rides} ${value.rides === 1 ? 'ride' : 'rides'})`;
 return <p style={PERIOD_STYLE}>Last {days} days: {part(period.current)}. The {days} days before: {part(period.previous)}.</p>;
}

// Shown when the API predates the trend (an older backend), as no qualifying rides.
const NO_TREND = {rides: 0, points: []};

function signed(value: number) {
 return `${value > 0 ? '+' : ''}${value}`;
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
