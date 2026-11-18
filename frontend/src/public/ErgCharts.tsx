import React from 'react';
import {torque} from './cadence';

// In ERG the trainer holds the power, so cadence only changes the force needed.
export const ERG_WATTS = 225;
const CADENCES = [60, 75, 90, 105];
const rows = CADENCES.map(rpm => ({rpm, nm: torque(ERG_WATTS, rpm)}));
const MAX = rows[0].nm * 1.35;   // headroom so the longest bar keeps room for its label

export function ErgTorqueChart() {
 return (
  <figure>
   <div role="img" aria-label={`In ERG the trainer holds ${ERG_WATTS} W at any cadence. Crank torque: ${rows.map(r => `${r.rpm} rpm ${Math.round(r.nm)} N·m`).join(', ')}.`}
    style={{display: 'grid', gap: 10}}>
    <div className="small muted">Power held by the trainer: <strong className="num" style={{color: '#ffb84d'}}>{ERG_WATTS} W</strong> at every cadence</div>
    {rows.map(r => (
     <div key={r.rpm} style={{display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', gap: 10}}>
      <span className="num small">{r.rpm} rpm</span>
      <div style={{position: 'relative', height: 22, background: '#171e2c', borderRadius: 6}}>
       <div style={{position: 'absolute', inset: '0 auto 0 0', width: `${r.nm / MAX * 100}%`, background: '#8ecbff', borderRadius: 6}}/>
       <span className="num" style={{position: 'absolute', left: `calc(${r.nm / MAX * 100}% + 6px)`, top: 2, fontSize: '.8rem', fontWeight: 700, color: '#c7cedb'}}>{Math.round(r.nm)} N·m</span>
      </div>
     </div>
    ))}
   </div>
   <figcaption>
    In ERG the trainer holds {ERG_WATTS} W whatever your cadence, so cadence only changes how hard each pedal stroke is: about
    {' '}{Math.round(rows[2].nm)} N·m of crank torque at 90 rpm and {Math.round(rows[0].nm)} N·m at 60 rpm.
   </figcaption>
  </figure>
 );
}
