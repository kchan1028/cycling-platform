import React from 'react';
import {AIRFLOW, stillAirDeficitPct} from './indoorPower';

// Mean power by air velocity (Bright et al., 2023). Zero-based bars.
const MAX = 340;   // headroom so the longest bar keeps room for its label

export function AirflowBars() {
 const gap = Math.round(stillAirDeficitPct());
 return (
  <figure>
   <div role="img" aria-label={`Mean time-trial power at 32 °C: ${AIRFLOW.map(a => `${a.label} ${a.watts} W`).join(', ')}. About ${gap}% lower in still air than with 16 km/h airflow.`}
    style={{display: 'grid', gap: 10}}>
    {AIRFLOW.map((a, i) => (
     <div key={a.kmh} style={{display: 'grid', gridTemplateColumns: '72px 1fr', alignItems: 'center', gap: 10}}>
      <span className="small">{a.label}</span>
      <div style={{position: 'relative', height: 24, background: '#171e2c', borderRadius: 6}}>
       <div style={{position: 'absolute', inset: '0 auto 0 0', width: `${a.watts / MAX * 100}%`, background: i ? '#8ecbff' : '#ff9f5a', borderRadius: 6}}/>
       <span className="num" style={{position: 'absolute', left: `calc(${a.watts / MAX * 100}% + 6px)`, top: 3, fontSize: '.8rem', fontWeight: 700, color: '#c7cedb'}}>{a.watts} W</span>
      </div>
     </div>
    ))}
    <div className="small muted" aria-hidden="true">Bars start at 0 W.</div>
   </div>
   <figcaption>
    In a 32 °C room, twelve cyclists rode a self-paced time trial about {gap}% harder with air moving at 16 km/h than in still air; faster
    airflow added nothing more (Bright et al., 2023).
   </figcaption>
  </figure>
 );
}
