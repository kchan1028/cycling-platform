import React from 'react';
import {RIDER, zoneTwoComparison} from './hrZones';

// "Zone 2" for one rider under four setups, as bpm ranges on a shared axis.
// HTML rather than SVG so labels keep their size on narrow screens; the same
// values are listed in the prose beside it.
const C = {bar: '#8ecbff', weak: '#5a6b82', grid: '#202837', axis: '#8f99a8', text: '#c7cedb'};

export function ZoneTwoChart() {
 const rows = zoneTwoComparison();
 const lo = Math.floor(Math.min(...rows.map(r => r.low)) / 10) * 10 - 10;
 const hi = Math.ceil(Math.max(...rows.map(r => r.high)) / 10) * 10 + 10;
 const pos = (bpm: number) => `${(bpm - lo) / (hi - lo) * 100}%`;
 const ticks: number[] = [];
 for (let v = lo; v <= hi; v += 20) ticks.push(v);
 return (
  <figure>
   <div role="img" aria-label={`Zone 2 for the same rider under four setups: ${rows.map(r => `${r.method}, ${r.low}–${r.high} bpm`).join('; ')}.`}>
    {rows.map((r, i) => (
     <div key={r.method} style={{marginBottom: 14}}>
      <div style={{display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '.86rem', color: C.text}}>
       <span>{r.method}</span><strong className="num" style={{whiteSpace: 'nowrap'}}>{r.low}–{r.high} bpm</strong>
      </div>
      <div style={{position: 'relative', height: 14, marginTop: 6, background: `repeating-linear-gradient(90deg, ${C.grid} 0 1px, transparent 1px ${100 / ((hi - lo) / 10)}%)`}}>
       <div style={{position: 'absolute', left: pos(r.low), width: `calc(${pos(r.high)} - ${pos(r.low)})`, top: 0, bottom: 0, borderRadius: 7,
        background: i === rows.length - 1 ? C.weak : C.bar}}/>
      </div>
     </div>
    ))}
    <div className="num" aria-hidden="true" style={{position: 'relative', height: 18, fontSize: '.76rem', color: C.axis}}>
     {ticks.map(v => <span key={v} style={{position: 'absolute', left: pos(v), transform: 'translateX(-50%)'}}>{v}</span>)}
    </div>
   </div>
   <figcaption>
    “Zone 2” in beats per minute for one example rider (age {RIDER.age}, maximum {RIDER.maxHr} bpm, resting {RIDER.restHr} bpm, threshold
    {' '}{RIDER.lthr} bpm) under four common setups. The percent-of-max versions sit well below the threshold and reserve versions, and the
    age-formula version (grey) is lowest of all because the formula underestimates this rider’s maximum.
   </figcaption>
  </figure>
 );
}
