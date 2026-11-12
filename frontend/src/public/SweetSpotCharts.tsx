import React from 'react';
import {POWER_ZONES} from './training-data';
import {EXAMPLE_FTP, SWEET_SPOT, watts} from './sweetSpot';

// Where sweet spot sits on the site's power-zone scale, with both published
// definitions drawn as brackets. HTML so labels stay readable on phones.
const MIN = 40, MAX = 130;
const pos = (pct: number) => `${(pct - MIN) / (MAX - MIN) * 100}%`;

export function SweetSpotBand() {
 const zones = POWER_ZONES.filter(z => z.high > MIN && z.low < MAX);
 const brackets = [
  {...SWEET_SPOT.originator, label: 'Originator’s definition', color: '#ffb84d'},
  {...SWEET_SPOT.narrow, label: 'Narrow definition', color: '#9cff78'},
 ];
 return (
  <figure>
   <div style={{contain: 'inline-size'}} role="img" aria-label={`Sweet spot on the power zone scale: ${brackets.map(b => `${b.label.toLowerCase()} ${b.low}–${b.high}% of FTP`).join(', ')}, spanning the top of tempo (zone 3) and the bottom of threshold (zone 4).`}>
    {brackets.map(b => (
     <div key={b.label} style={{position: 'relative', height: 40}}>
      <div style={{position: 'absolute', left: pos(b.low), width: `calc(${pos(b.high)} - ${pos(b.low)})`, top: 22, height: 10,
       border: `2px solid ${b.color}`, borderBottom: 'none', borderRadius: '4px 4px 0 0'}}/>
      <span className="num" style={{position: 'absolute', left: pos((b.low + b.high) / 2), transform: 'translateX(-50%)', top: 0,
       fontSize: '.8rem', color: b.color, fontWeight: 700, whiteSpace: 'nowrap'}}>{b.low}–{b.high}%</span>
     </div>
    ))}
    <div style={{display: 'flex', height: 34, borderRadius: 8, overflow: 'hidden'}}>
     {zones.map(z => (
      <div key={z.zone} style={{flexGrow: Math.min(z.high, MAX) - Math.max(z.low, MIN), flexBasis: 0, minWidth: 0, background: z.color,
       color: '#0c1017', fontWeight: 800, fontSize: '.78rem', textAlign: 'center', lineHeight: '34px', overflow: 'hidden', whiteSpace: 'nowrap'}}>
       {z.zone}
      </div>
     ))}
    </div>
    <div className="num" aria-hidden="true" style={{position: 'relative', height: 22, fontSize: '.76rem', color: '#8f99a8'}}>
     {zones.slice(1).map(z => <span key={z.zone} style={{position: 'absolute', left: pos(z.low), transform: 'translateX(-50%)', top: 4}}>{z.low}%</span>)}
    </div>
   </div>
   <figcaption>
    Sweet spot straddles the top of tempo and the bottom of threshold. At an FTP of {EXAMPLE_FTP} W the narrow
    definition is {watts(SWEET_SPOT.narrow.low)}–{watts(SWEET_SPOT.narrow.high)} W and the originator’s is
    {' '}{watts(SWEET_SPOT.originator.low)}–{watts(SWEET_SPOT.originator.high)} W. Z3 is tempo and Z4 threshold, in the zones SurgeIQ Lab uses.
   </figcaption>
  </figure>
 );
}
