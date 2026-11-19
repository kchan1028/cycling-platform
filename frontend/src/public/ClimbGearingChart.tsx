import React from 'react';
import {LEVELS, RIDER, CIRC_MM, speedKmh} from './climbGearing';
import {cadenceFor} from './gear';

// Cadence in a 34 × 28 gear across gradients, for two riders. SVG with a
// viewBox so it scales to the column; direct labels, no legend.
const W = 380, H = 230, M = {l: 34, r: 66, t: 20, b: 26};   // close to phone width so labels stay legible
const G0 = 4, G1 = 12, C_MAX = 140;
const COLORS: Record<number, string> = {3: '#ffb84d', 2: '#8ecbff'};
const x = (g: number) => M.l + (g - G0) / (G1 - G0) * (W - M.l - M.r);
const y = (c: number) => M.t + (1 - c / C_MAX) * (H - M.t - M.b);
const grads = Array.from({length: (G1 - G0) * 2 + 1}, (_, i) => G0 + i / 2);
const cad = (wkg: number, g: number) => cadenceFor(speedKmh(wkg, g), 34, 28, CIRC_MM);

export function ClimbGearingChart() {
 const at8 = LEVELS.map(w => Math.round(cad(w, 8)));
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`Cadence in a 34 by 28 gear by gradient, for a ${RIDER.riderKg} kg rider. On an 8% climb, ${at8.map((c, i) => `${LEVELS[i]} W/kg gives ${c} rpm`).join(' and ')}.`}>
    {[0, 35, 70, 105, 140].map(c => (
     <g key={c}>
      <line x1={M.l} x2={W - M.r} y1={y(c)} y2={y(c)} stroke="#202837"/>
      <text x={M.l - 6} y={y(c) + 4} textAnchor="end" fill="#8f99a8" fontSize="12">{c}</text>
     </g>
    ))}
    {[4, 6, 8, 10, 12].map(g => <text key={g} x={x(g)} y={H - 10} textAnchor="middle" fill="#8f99a8" fontSize="12">{g}%</text>)}
    <text x={M.l} y={M.t - 6} fill="#8f99a8" fontSize="12">rpm in a 34 × 28 gear</text>
    {LEVELS.map(w => {
     const d = grads.map((g, i) => `${i ? 'L' : 'M'}${x(g).toFixed(1)},${y(cad(w, g)).toFixed(1)}`).join('');
     return (
      <g key={w}>
       <path d={d} fill="none" stroke={COLORS[w]} strokeWidth="2.5" strokeLinejoin="round"/>
       <text x={x(G1) + 6} y={y(cad(w, G1)) + 4} fill={COLORS[w]} fontSize="13" fontWeight="700">{w} W/kg</text>
      </g>
     );
    })}
    {LEVELS.map(w => <circle key={w} cx={x(8)} cy={y(cad(w, 8))} r="4" fill={COLORS[w]} stroke="#0f151f" strokeWidth="2"/>)}
   </svg>
   <figcaption>
    In a 34 × 28 gear, a {RIDER.riderKg} kg rider at 3 W/kg still turns about {at8[0]} rpm on an 8% climb; at 2 W/kg the same gear
    means about {at8[1]} rpm. Speeds from SurgeIQ Lab’s climb model with a {RIDER.bikeKg} kg bike and {RIDER.tireMm} mm tyres.
   </figcaption>
  </figure>
 );
}
