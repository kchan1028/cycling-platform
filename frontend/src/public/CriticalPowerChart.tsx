import React from 'react';
import {CP, W_PRIME, critSurges} from './criticalPower';

// Target power for the Crit surges 2 × 10 example above its W′ balance, on a
// shared time axis. SVG with a viewBox so it scales to the column; direct labels, no legend.
const W = 380, H = 300, M = {l: 34, r: 70};
const POWER = {top: 22, bottom: 128, max: 400};
const BALANCE = {top: 166, bottom: 268, max: W_PRIME / 1000};
const STEP_S = 5;   // sample every 5 s: the shortest steps are 20 s, so nothing is lost
const session = critSurges();
const x = (min: number) => M.l + min / session.minutes * (W - M.l - M.r);
const yIn = (panel: {top: number; bottom: number; max: number}) => (v: number) => panel.top + (1 - v / panel.max) * (panel.bottom - panel.top);
const yPower = yIn(POWER), yBalance = yIn(BALANCE);
const path = (values: number[], y: (v: number) => number) => values
 .map((v, s) => ({v, s}))
 .filter(p => p.s % STEP_S === 0 || p.s === values.length - 1)
 .map((p, i) => `${i ? 'L' : 'M'}${x(p.s / 60).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
const kj = (joules: number) => Math.round(joules / 1000);

export function CriticalPowerChart() {
 const [first, second] = session.sets;
 const label = {fill: '#8f99a8', fontSize: 12};
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`W′ balance for a ${session.minutes}-minute crit surge session, for a rider with a ${CP} W critical power and a ${kj(W_PRIME)} kJ W′: it falls in steps from ${kj(W_PRIME)} kJ to about ${kj(first.low)} kJ over the first ten surges, recovers to about ${kj(second.before)} kJ during eight easy minutes, then falls to about ${kj(second.low)} kJ in the second set.`}>
    {[0, 200, 400].map(w => (
     <g key={`p${w}`}>
      <line x1={M.l} x2={W - M.r} y1={yPower(w)} y2={yPower(w)} stroke="#202837"/>
      <text x={M.l - 6} y={yPower(w) + 4} textAnchor="end" {...label}>{w}</text>
     </g>
    ))}
    <text x={M.l} y={POWER.top - 8} {...label}>Watts</text>
    <path d={path(session.watts, yPower)} fill="none" stroke="#ffb84d" strokeWidth="1.5" strokeLinejoin="round"/>
    <line x1={M.l} x2={W - M.r} y1={yPower(CP)} y2={yPower(CP)} stroke="#c7cedb" strokeWidth="1.5" strokeDasharray="5 4"/>
    <text x={W - M.r + 6} y={yPower(CP) + 4} fill="#c7cedb" fontSize="13" fontWeight="700">CP {CP} W</text>

    {[0, 10, 20].map(v => (
     <g key={`b${v}`}>
      <line x1={M.l} x2={W - M.r} y1={yBalance(v)} y2={yBalance(v)} stroke="#202837"/>
      <text x={M.l - 6} y={yBalance(v) + 4} textAnchor="end" {...label}>{v}</text>
     </g>
    ))}
    <text x={M.l} y={BALANCE.top - 8} {...label}>W′ balance (kJ)</text>
    <path d={path(session.balance.map(b => b / 1000), yBalance)} fill="none" stroke="#8ecbff" strokeWidth="2" strokeLinejoin="round"/>
    <text x={W - M.r + 6} y={yBalance(kj(session.balance[session.balance.length - 1])) + 4} fill="#8ecbff" fontSize="13" fontWeight="700">W′</text>
    {[first, second].map((set, i) => {
     const at = session.balance.indexOf(set.low) / 60;
     return <text key={i} x={x(at)} y={yBalance(set.low / 1000) + 16} textAnchor="middle" fill="#8ecbff" fontSize="12">{kj(set.low)} kJ left</text>;
    })}

    {[0, 15, 30, 45].map(m => <text key={m} x={x(m)} y={H - 10} textAnchor="middle" {...label}>{m} min</text>)}
   </svg>
   <figcaption>
    Each 20-second surge spends {kj(session.surgeCost)} kJ of this rider’s {kj(W_PRIME)} kJ W′. The
    40-second floats refill little, so ten surges leave about {kj(first.low)} kJ. The orange line is target power; the blue line is W′ balance.
   </figcaption>
  </figure>
 );
}
