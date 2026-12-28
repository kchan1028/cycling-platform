import {formatDay} from '../utils/calendarDates';
import React from 'react';
import {Link} from 'react-router-dom';
import type {Durability} from '../types/types';
import MissingData from './MissingData';
import {STRAVA_ENABLED} from '../features';

// Best power after 1,000 / 2,000 / 3,000 kJ of work, beside the 90-day best for the same duration.
export default function DurabilityTable({durability, windowDays}: {durability: Durability; windowDays: number}) {
 if (durability.rides_analysed === 0) {
  return <MissingData>No rides in the last {windowDays} days have durability data yet. Upload a FIT file{STRAVA_ENABLED && <> or <Link to="/performance/trends" className="training-analysis-link">analyze Strava rides in Performance Trends</Link></>}.</MissingData>;
 }
 if (durability.levels.length === 0) {
  return <MissingData>None of the {durability.rides_analysed} analysed rides in the last {windowDays} days had a 5-minute or longer effort after 1,000 kJ of work.</MissingData>;
 }
 const durations = Array.from(new Map(durability.levels.flatMap(level => level.efforts).map(e => [e.seconds, e.duration])))
  .sort((a, b) => a[0] - b[0]);
 return (
  <div>
   <table className="durability-table" style={{width:'100%', borderCollapse:'collapse', fontSize:'13px'}}>
    <caption style={{textAlign:'left', color:'#828d9d', fontSize:'12px', marginBottom:'6px'}}>
     Best power after each amount of work, and as a share of your best for that duration (last {windowDays} days)
    </caption>
    <thead>
     <tr>
      <th scope="col" style={{textAlign:'left', color:'#828d9d', padding:'6px 4px'}}>After</th>
      {durations.map(([seconds, label]) => <th key={seconds} scope="col" style={{textAlign:'right', color:'#828d9d', padding:'6px 4px'}}>{label}</th>)}
     </tr>
    </thead>
    <tbody>
     {durability.levels.map(level => (
      <tr key={level.kj} style={{borderTop:'1px solid #202837'}}>
       <th scope="row" style={{textAlign:'left', padding:'6px 4px', color:'#c7cedb'}}>{level.kj.toLocaleString()} kJ</th>
       {durations.map(([seconds]) => {
        const effort = level.efforts.find(e => e.seconds === seconds);
        return (
         <td key={seconds} style={{textAlign:'right', padding:'6px 4px'}}>
          {effort ? <><strong style={{color:'#f5f7fb'}}>{effort.watts} W</strong>{effort.retention_pct !== null && <small style={{color:'#9cff78', marginLeft:'4px'}}>{effort.retention_pct}%</small>}</> : <span style={{color:'#828d9d'}}>—</span>}
         </td>
        );
       })}
      </tr>
     ))}
    </tbody>
   </table>
   <details style={{fontSize:'12px', color:'#9eacbd', marginTop:'8px'}}>
    <summary>Rides behind these efforts</summary>
    <ul style={{margin:'6px 0 0', paddingLeft:'18px'}}>
     {durability.levels.flatMap(level => durations.flatMap(([seconds, label]) => {
      const effort = level.efforts.find(e => e.seconds === seconds);
      return effort ? [<li key={`${level.kj}-${seconds}`}>{label} after {level.kj.toLocaleString()} kJ: {effort.ride} · {formatDay(effort.date)}</li>] : [];
     }))}
    </ul>
   </details>
   <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>From {durability.rides_analysed} analysed rides. A dash means no continuous power window was recorded after that amount of work.</p>
  </div>
 );
}
