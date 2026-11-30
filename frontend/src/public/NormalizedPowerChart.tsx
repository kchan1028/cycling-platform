import React from 'react';
import {FTP, workoutPower} from './normalizedPower';

// Target power for the VO2max 5 × 3 example with its average and normalized
// power. SVG with a viewBox so it scales to the column; direct labels, no legend.
const W = 380, H = 230, M = {l: 34, r: 84, t: 20, b: 26};
const Y_MAX = 320, STEP_S = 10;   // sample every 10 s: steps are whole minutes, so nothing is lost
const session = workoutPower('vo2');
const minutes = session.minutes;
const x = (min: number) => M.l + min / minutes * (W - M.l - M.r);
const y = (w: number) => M.t + (1 - w / Y_MAX) * (H - M.t - M.b);
const path = (watts: number[]) => watts
 .map((w, s) => ({w, s}))
 .filter(p => p.s % STEP_S === 0)
 .map((p, i) => `${i ? 'L' : 'M'}${x(p.s / 60).toFixed(1)},${y(p.w).toFixed(1)}`).join('');

export function NormalizedPowerChart() {
 const avg = Math.round(session.avg), np = Math.round(session.np);
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`Target power for a ${Math.round(minutes)}-minute VO2max 5 by 3 session at a ${FTP} W FTP. Average power is ${avg} W; normalized power is ${np} W.`}>
    {[0, 100, 200, 300].map(w => (
     <g key={w}>
      <line x1={M.l} x2={W - M.r} y1={y(w)} y2={y(w)} stroke="#202837"/>
      <text x={M.l - 6} y={y(w) + 4} textAnchor="end" fill="#8f99a8" fontSize="12">{w}</text>
     </g>
    ))}
    {[0, 15, 30, 45].map(m => <text key={m} x={x(m)} y={H - 10} textAnchor="middle" fill="#8f99a8" fontSize="12">{m} min</text>)}
    <text x={M.l} y={M.t - 6} fill="#8f99a8" fontSize="12">Watts</text>
    <path d={path(session.watts)} fill="none" stroke="#ffb84d" strokeWidth="2" strokeLinejoin="round"/>
    <line x1={M.l} x2={W - M.r} y1={y(avg)} y2={y(avg)} stroke="#c7cedb" strokeWidth="1.5" strokeDasharray="5 4"/>
    <line x1={M.l} x2={W - M.r} y1={y(np)} y2={y(np)} stroke="#9cff78" strokeWidth="2"/>
    <text x={W - M.r + 6} y={y(np) + 4} fill="#9cff78" fontSize="13" fontWeight="700">NP {np} W</text>
    <text x={W - M.r + 6} y={y(avg) + 4} fill="#c7cedb" fontSize="13" fontWeight="700">Avg {avg} W</text>
   </svg>
   <figcaption>
    In this {Math.round(minutes)}-minute VO2max session at a {FTP} W FTP, average power is {avg} W but normalized power is {np} W, because
    the five hard intervals count for more than their share of the time. The orange line is the target power.
   </figcaption>
  </figure>
 );
}
