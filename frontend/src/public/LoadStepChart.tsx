import React from 'react';
import {STEP, gapClosed, stepResponse} from './trainingLoad';

// Fitness and fatigue after a rider steps up from one steady daily load to
// another. Same colours as LoadChart. Text is sized for the viewBox to scale
// down to phone width and stay readable.
const C = {fitness: '#3987e5', fatigue: '#d95926', grid: '#202837', axis: '#8f99a8', text: '#c7cedb'};

export function LoadStepChart() {
 const days = stepResponse();
 const W = 640, H = 300, m = {left: 52, right: 16, top: 16, bottom: 44};
 const pw = W - m.left - m.right, ph = H - m.top - m.bottom;
 const lo = STEP.from - 5, hi = STEP.to + 5;
 const x = (day: number) => m.left + day / STEP.days * pw;
 const y = (v: number) => m.top + (hi - v) / (hi - lo) * ph;
 const line = (key: 'fitness' | 'fatigue') =>
  `M${x(0)},${y(STEP.from)}` + days.map(d => `L${x(d.day).toFixed(1)},${y(d[key]).toFixed(1)}`).join('');
 const wk1 = days[6], wk6 = days[41];
 return (
  <figure>
   <div className="chart-legend" aria-hidden="true">
    <span><i style={{background: C.fitness}}/>Fitness (42-day)</span>
    <span><i style={{background: C.fatigue}}/>Fatigue (7-day)</span>
   </div>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-labelledby="step-title step-desc" style={{display: 'block'}}>
    <title id="step-title">Fitness and fatigue after a step up in daily load</title>
    <desc id="step-desc">
     Daily load rises from {STEP.from} to {STEP.to} and stays there. After one week fatigue has closed {Math.round(gapClosed(wk1.fatigue) * 100)}% of
     the gap and fitness {Math.round(gapClosed(wk1.fitness) * 100)}%; after six weeks fatigue has closed {Math.round(gapClosed(wk6.fatigue) * 100)}% and
     fitness {Math.round(gapClosed(wk6.fitness) * 100)}%.
    </desc>
    {[STEP.from, (STEP.from + STEP.to) / 2, STEP.to].map(v => (
     <g key={v}>
      <line x1={m.left} x2={W - m.right} y1={y(v)} y2={y(v)} stroke={C.grid} strokeDasharray={v === STEP.to ? '6 6' : undefined}/>
      <text x={m.left - 10} y={y(v) + 7} textAnchor="end" fill={C.axis} fontSize="20">{v}</text>
     </g>
    ))}
    {[0, 14, 28, 42, 56].map(d => <text key={d} x={x(d)} y={H - 14} textAnchor="middle" fill={C.axis} fontSize="20">{d / 7}w</text>)}
    <path d={line('fatigue')} fill="none" stroke={C.fatigue} strokeWidth="4"/>
    <path d={line('fitness')} fill="none" stroke={C.fitness} strokeWidth="4"/>
   </svg>
   <figcaption>
    A rider who has averaged a daily load of {STEP.from} steps up to {STEP.to} and holds it (x-axis in weeks). Fatigue closes
    {' '}{Math.round(gapClosed(wk1.fatigue) * 100)}% of the gap in the first week; fitness takes six weeks to close {Math.round(gapClosed(wk6.fitness) * 100)}%.
    Calculated with the app’s fitness and fatigue model.
   </figcaption>
  </figure>
 );
}
