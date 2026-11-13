import React from 'react';
import {EXAMPLE_FTP, FTP_TESTS, cutPct, ftpFrom} from './ftpTest';

// Tested power per protocol against the FTP it converts to, on a zero-based
// watt scale. HTML so labels stay readable on phones.
const MAX = 380;   // headroom right of the longest bar for its label
const pos = (w: number) => `${w / MAX * 100}%`;

export function TestPowerBars() {
 const label = FTP_TESTS.map(t => `${t.name}: ${t.tested} W ${t.basis}, minus ${cutPct(t.factor)}%, gives ${ftpFrom(t.tested, t.factor)} W`).join('; ');
 return (
  <figure>
   <div role="img" aria-label={`The shorter the test effort, the bigger the cut to reach FTP. ${label}.`} style={{display: 'grid', gap: 14}}>
    {FTP_TESTS.map(t => (
     <div key={t.key}>
      <div style={{display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '.84rem', marginBottom: 4}}>
       <strong>{t.name}</strong>
       <span className="num muted">{t.tested} W × {t.factor.toFixed(2)} = {ftpFrom(t.tested, t.factor)} W</span>
      </div>
      <div style={{position: 'relative', height: 22, background: '#171e2c', borderRadius: 6}}>
       <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: pos(t.tested), background: '#ffb84d', borderRadius: 6}}/>
       <div aria-hidden="true" style={{position: 'absolute', left: pos(EXAMPLE_FTP), top: -3, bottom: -3, width: 3, background: '#9cff78', borderRadius: 2}}/>
       <span className="num" aria-hidden="true" style={{position: 'absolute', left: `calc(${pos(t.tested)} + 6px)`, top: 2,
        fontSize: '.78rem', fontWeight: 700, color: '#c7cedb', whiteSpace: 'nowrap'}}>−{cutPct(t.factor)}%</span>
      </div>
     </div>
    ))}
    <div className="num" aria-hidden="true" style={{position: 'relative', height: 18, fontSize: '.76rem', color: '#8f99a8'}}>
     {[0, 100, 300].map(w => <span key={w} style={{position: 'absolute', left: pos(w), transform: w ? 'translateX(-50%)' : undefined}}>{w} W</span>)}
     <span style={{position: 'absolute', left: pos(EXAMPLE_FTP), transform: 'translateX(-50%)', color: '#9cff78', fontWeight: 700}}>FTP {EXAMPLE_FTP} W</span>
    </div>
   </div>
   <figcaption>
    The shorter the test effort, the bigger the cut to reach FTP. The same {EXAMPLE_FTP} W FTP comes from {FTP_TESTS[0].tested} W over
    20 minutes, {FTP_TESTS[1].tested} W over 8 minutes, or {FTP_TESTS[2].tested} W for a minute at the end of a ramp.
   </figcaption>
  </figure>
 );
}
