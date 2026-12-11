import {formatDistance, useDistanceUnit} from '../utils/distance';
import type {PeriodStats, PerformanceTrends as PerformanceTrendsData} from '../types/types';
import React, {useState} from 'react';
import {GitCompare} from 'lucide-react';
import {usePerformanceTrends} from '../hooks/usePerformanceTrends';

type PeriodKey = keyof PerformanceTrendsData;
type NumericMetricKey = Exclude<keyof PeriodStats, 'start_date' | 'end_date'>;

const PERIODS: {key: PeriodKey; label: string}[] = [
 {key: 'last_30_days', label: 'Last 30 Days'},
 {key: 'this_season', label: 'This Season'},
 {key: 'last_season', label: 'Last Season'},
];

const METRICS: {key: NumericMetricKey; label: string; unit: string}[] = [
 {key: 'ride_count', label: 'Rides', unit: ''},
 {key: 'total_distance_km', label: 'Total Distance', unit: 'km'},
 {key: 'total_duration_hours', label: 'Total Time', unit: 'hrs'},
 {key: 'total_training_load', label: 'Total Training Load', unit: 'TSS'},
 {key: 'avg_training_load_per_ride', label: 'Avg Load / Ride', unit: 'TSS'},
 {key: 'avg_power', label: 'Avg Power', unit: 'W'},
 {key: 'avg_normalized_power', label: 'Avg Normalized Power', unit: 'W'},
 {key: 'avg_hr', label: 'Avg Heart Rate', unit: 'bpm'},
 {key: 'avg_cadence', label: 'Avg Cadence', unit: 'rpm'},
];

const formatValue = (value: number | null, unit: string) => {
 if (value === null || value === undefined) return '—';
 return unit ? `${value} ${unit}` : `${value}`;
};

export default function PerformanceTrends() {
 const distanceUnit = useDistanceUnit();
 const trends = usePerformanceTrends();
 const [activePeriod, setActivePeriod] = useState<PeriodKey>('last_30_days');

 return (
  <>
   <header>
    <div>
     <span className="kicker">Analytics & Physiology</span>
     <h1>Performance Trends</h1>
     <p>Compare your training across Last 30 Days, This Season, and Last Season to see whether your fitness is trending up or down.</p>
    </div>
   </header>

   {!trends ? (
    <p style={{color:'#828d9d', marginTop:'20px'}}>Loading…</p>
   ) : (
    <>
     <div className="calendar-controls" role="group" aria-label="Comparison period" style={{margin:'25px 0 6px'}}>
      {PERIODS.map(period => (
       <button key={period.key} aria-pressed={activePeriod === period.key} onClick={() => setActivePeriod(period.key)}>
        {period.label}
       </button>
      ))}
     </div>
     <p style={{color:'#828d9d', fontSize:'13px', margin:'0 0 20px'}}>
      Showing <strong style={{color:'#8ecbff'}}>{PERIODS.find(p => p.key === activePeriod)?.label}</strong>: {trends[activePeriod].start_date} – {trends[activePeriod].end_date}
     </p>

     <section className="stats" style={{marginBottom:'25px'}}>
      <Card label="Rides" value={trends[activePeriod].ride_count} sub="Logged activities"/>
      <Card label="Total Distance" value={formatDistance(trends[activePeriod].total_distance_km, distanceUnit)} sub="Distance covered"/>
      <Card label="Total Training Load" value={`${trends[activePeriod].total_training_load} TSS`} sub={`${trends[activePeriod].avg_training_load_per_ride} TSS / ride avg`}/>
      <Card label="Total Time" value={`${trends[activePeriod].total_duration_hours} hrs`} sub="Time in the saddle"/>
     </section>

     {/* Side-by-side comparison table across all three periods, regardless of the selected tab */}
     <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
      <div style={{marginBottom:'16px'}}>
       <span className="kicker">Side-by-Side</span>
       <h3 style={{margin:'4px 0 0', fontSize:'22px', display:'flex', alignItems:'center', gap:'8px'}}>
        <GitCompare size={20}/> Period Comparison
       </h3>
      </div>
      <div style={{overflowX:'auto'}}>
       <table style={{width:'100%', borderCollapse:'collapse', minWidth:'480px'}}>
        <thead>
         <tr>
          <th style={{textAlign:'left', padding:'10px 12px', color:'#828d9d', fontSize:'12px', textTransform:'uppercase', borderBottom:'1px solid #202837'}}>Metric</th>
          {PERIODS.map(period => (
           <th key={period.key} style={{textAlign:'right', padding:'10px 12px', fontSize:'12px', textTransform:'uppercase', borderBottom:'1px solid #202837', color: activePeriod === period.key ? '#8ecbff' : '#828d9d'}}>
            {period.label}
           </th>
          ))}
         </tr>
        </thead>
        <tbody>
         {METRICS.map(metric => (
          <tr key={metric.key}>
           <td style={{padding:'10px 12px', color:'#f5f7fb', fontSize:'13px', borderBottom:'1px solid #171e2c'}}>{metric.label}</td>
           {PERIODS.map(period => (
            <td key={period.key} style={{textAlign:'right', padding:'10px 12px', fontSize:'13px', fontWeight: activePeriod === period.key ? 700 : 500, color: activePeriod === period.key ? '#9cff78' : '#f5f7fb', borderBottom:'1px solid #171e2c'}}>
             {metric.key === 'total_distance_km' && trends[period.key].total_distance_km != null
              ? formatDistance(trends[period.key].total_distance_km, distanceUnit)
              : formatValue(trends[period.key][metric.key], metric.unit)}
            </td>
           ))}
          </tr>
         ))}
        </tbody>
       </table>
      </div>
     </section>
    </>
   )}
  </>
 );
}

function Card({label, value, sub}: {label: string; value: string | number; sub: string}) {
 return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>;
}
