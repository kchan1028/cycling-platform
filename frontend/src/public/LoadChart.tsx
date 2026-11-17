import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ExampleDay, exampleTrainingBlock} from './training-data';

// Fitness / fatigue / form for the example block. Two panels on one shared
// x-axis (never two y-scales): load, fitness and fatigue share a unit; form is
// a signed difference and gets its own panel around zero. Colours validated
// for the dark chart surface (dataviz validator: band, chroma, CVD, contrast).
const C = {
 fitness: '#3987e5', fatigue: '#d95926', form: '#199e70', load: '#2a3445',
 grid: '#202837', axis: '#8f99a8', text: '#c7cedb', strong: '#f5f7fb', surface: '#0f151f',
};
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const M = {left: 34, right: 16, top: 10};
const TOP_H = 190, GAP = 34, FORM_H = 96, AXIS_H = 24;
const HEIGHT = M.top + TOP_H + GAP + FORM_H + AXIS_H;
const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v));

const EXAMPLE_CAPTION = 'An example rider, not real data: three 4-week blocks in which sessions grow about 10% a week, each followed by an easy week. Daily load comes from the example workouts’ load estimates; fitness and fatigue are the same 42- and 7-day weighted averages the app uses.';

// Defaults to the guide's example block; the training load planner passes its own days.
// Optional shaded phases (weeks are 1-based and inclusive), e.g. base / build / taper.
export interface ChartPhase {label: string; from: number; to: number}

export default function LoadChart({days: given, caption = EXAMPLE_CAPTION, label, phases}: {days?: ExampleDay[]; caption?: React.ReactNode; label?: string; phases?: ChartPhase[]} = {}) {
 const example = useMemo(exampleTrainingBlock, []);
 const days = given ?? example;
 const weeks = Math.ceil(days.length / 7);
 const LOAD_MAX = Math.max(100, Math.ceil(Math.max(...days.map(d => Math.max(d.load, d.fitness, d.fatigue))) / 40) * 40);   // ticks land on multiples of 10
 const ticks = [0, .25, .5, .75, 1].map(f => Math.round(LOAD_MAX * f));
 const wrap = useRef<HTMLDivElement>(null);
 const [width, setWidth] = useState(720);
 const [active, setActive] = useState<number | null>(null);

 useEffect(() => {
  const el = wrap.current;
  if (!el || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
  observer.observe(el);
  return () => observer.disconnect();
 }, []);

 const n = days.length;
 const plotW = width - M.left - M.right;
 const x = (i: number) => M.left + (i + .5) * plotW / n;
 const yTop = (v: number) => M.top + TOP_H - v / LOAD_MAX * TOP_H;
 const formMax = Math.ceil(Math.max(...days.map(d => Math.abs(d.form))) / 10) * 10;
 const formTop = M.top + TOP_H + GAP;
 const yForm = (v: number) => formTop + FORM_H / 2 - v / formMax * FORM_H / 2;
 const line = (key: keyof ExampleDay, y: (v: number) => number) => days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join('');
 const barW = Math.max(2, Math.min(24, plotW / n - 2));
 const bar = (i: number, v: number) => {
  const h = v / LOAD_MAX * TOP_H, r = Math.min(barW / 2, 4, h), x0 = x(i) - barW / 2, base = M.top + TOP_H;
  return `M${x0},${base}V${base - h + r}Q${x0},${base - h} ${x0 + r},${base - h}H${x0 + barW - r}Q${x0 + barW},${base - h} ${x0 + barW},${base - h + r}V${base}Z`;
 };
 const weekStep = Math.max(1, Math.ceil(weeks * 48 / plotW));
 // Direct labels sit where the two lines are furthest apart, so they never collide.
 const apart = days.reduce((best, day, i) => day.fatigue - day.fitness > days[best].fatigue - days[best].fitness ? i : best, 0);
 const fitnessRange = [Math.round(days[0].fitness), Math.round(Math.max(...days.map(day => day.fitness)))];

 const pick = (clientX: number) => {
  const rect = (wrap.current as HTMLDivElement).getBoundingClientRect();
  setActive(Math.max(0, Math.min(n - 1, Math.floor((clientX - rect.left - M.left) / plotW * n))));
 };
 const onKey = (e: React.KeyboardEvent) => {
  const move = {ArrowRight: 1, ArrowLeft: -1, PageDown: 7, PageUp: -7}[e.key];
  if (move === undefined) return;
  e.preventDefault();
  setActive(a => Math.max(0, Math.min(n - 1, (a ?? n - 1) + move)));
 };
 const d = active === null ? null : days[active];
 const tipLeft = active === null ? 0 : Math.min(Math.max(x(active) - 90, 0), width - 180);

 return (
  <figure className="load-chart">
   <div className="chart-legend" aria-hidden="true">
    <span><i style={{background: C.fitness}}/>Fitness (42-day load)</span>
    <span><i style={{background: C.fatigue}}/>Fatigue (7-day load)</span>
    <span><i className="box" style={{background: C.load}}/>Daily training load</span>
    <span><i style={{background: C.form}}/>Form (fitness − fatigue)</span>
   </div>
   <div ref={wrap} className="chart-wrap" onPointerMove={e => pick(e.clientX)} onPointerLeave={() => setActive(null)}>
    <svg width="100%" height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" tabIndex={0} onKeyDown={onKey}
     onFocus={() => setActive(a => a ?? n - 1)} onBlur={() => setActive(null)}
     aria-label={label ?? `Example 12-week training block. Fitness rises from ${fitnessRange[0]} to ${fitnessRange[1]}. Fatigue climbs in each build week and drops in each easy week; form turns positive in the easy weeks. Use the left and right arrow keys to read each day; the table below lists the weekly values.`}>
     {phases?.map((p, i) => (
      <g key={p.label}>
       <rect x={x((p.from - 1) * 7) - plotW / n / 2} y={M.top} width={(p.to - p.from + 1) * 7 * plotW / n} height={TOP_H} fill={i % 2 ? '#141b27' : '#111823'}/>
       <text x={x((p.from - 1) * 7) - plotW / n / 2 + 6} y={M.top + 14} fill={C.axis} fontSize="11" fontWeight="600">{p.label}</text>
       {i > 0 && <line x1={x((p.from - 1) * 7) - plotW / n / 2} x2={x((p.from - 1) * 7) - plotW / n / 2} y1={M.top} y2={formTop + FORM_H} stroke="#3a4557" strokeDasharray="4 4"/>}
      </g>
     ))}
     {ticks.map(v => (
      <g key={v}>
       <line x1={M.left} x2={width - M.right} y1={yTop(v)} y2={yTop(v)} stroke={C.grid}/>
       <text x={M.left - 8} y={yTop(v) + 4} textAnchor="end" fill={C.axis} fontSize="11">{v}</text>
      </g>
     ))}
     {days.map((day, i) => day.load > 0 && <path key={i} d={bar(i, day.load)} fill={C.load}/>)}
     <path d={line('fitness', yTop)} fill="none" stroke={C.fitness} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
     <path d={line('fatigue', yTop)} fill="none" stroke={C.fatigue} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
     <g fontSize="12" fontWeight="600" fill={C.text} stroke={C.surface} strokeWidth="3" paintOrder="stroke" textAnchor="middle">
      <text x={x(apart)} y={yTop(days[apart].fatigue) - 10}>Fatigue</text>
      <text x={x(apart)} y={yTop(days[apart].fitness) + 20}>Fitness</text>
     </g>

     <text x={M.left} y={formTop - 10} fill={C.text} fontSize="12" fontWeight="600">Form</text>
     {plotW >= 360 && <text x={M.left + 40} y={formTop - 10} fill={C.axis} fontSize="11">above 0: fresher · below 0: carrying fatigue</text>}
     {[-formMax, 0, formMax].map(v => (
      <g key={v}>
       <line x1={M.left} x2={width - M.right} y1={yForm(v)} y2={yForm(v)} stroke={v === 0 ? '#3a4557' : C.grid}/>
       <text x={M.left - 8} y={yForm(v) + 4} textAnchor="end" fill={C.axis} fontSize="11">{signed(v)}</text>
      </g>
     ))}
     <path d={`${line('form', yForm)}L${x(n - 1)},${yForm(0)}L${x(0)},${yForm(0)}Z`} fill={C.form} fillOpacity=".12"/>
     <path d={line('form', yForm)} fill="none" stroke={C.form} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>

     {Array.from({length: weeks}, (_, w) => w).filter(w => w % weekStep === 0).map(w => (
      <text key={w} x={x(w * 7)} y={HEIGHT - 6} fill={C.axis} fontSize="11">{`Wk ${w + 1}`}</text>
     ))}

     {d && active !== null && <g pointerEvents="none">
      <line x1={x(active)} x2={x(active)} y1={M.top} y2={formTop + FORM_H} stroke={C.axis} strokeWidth="1"/>
      {[[yTop(d.fitness), C.fitness], [yTop(d.fatigue), C.fatigue], [yForm(d.form), C.form]].map(([cy, color]) => (
       <circle key={color} cx={x(active)} cy={cy} r="4.5" fill={color as string} stroke={C.surface} strokeWidth="2"/>
      ))}
     </g>}
    </svg>
    {d && (
     <div className="chart-tip" style={{left: tipLeft}} aria-live="polite">
      <div className="muted">Week {d.week} · {DAYS[d.day]}</div>
      <div><i style={{background: C.fitness}}/><strong>{Math.round(d.fitness)}</strong> fitness</div>
      <div><i style={{background: C.fatigue}}/><strong>{Math.round(d.fatigue)}</strong> fatigue</div>
      <div><i style={{background: C.form}}/><strong>{signed(d.form)}</strong> form</div>
      <div><i className="box" style={{background: C.load}}/><strong>{d.load || 'Rest'}</strong>{d.load ? ' load that day' : ' day'}</div>
     </div>
    )}
   </div>
   <figcaption>{caption}</figcaption>
   <details className="chart-table">
    <summary>Show the weekly numbers</summary>
    <div className="table-scroll">
     <table>
      <thead><tr><th>Week</th><th>Weekly load</th><th>Fitness</th><th>Fatigue</th><th>Form</th></tr></thead>
      <tbody>
       {Array.from({length: weeks}, (_, w) => {
        const week = days.slice(w * 7, w * 7 + 7), end = week[week.length - 1];
        return <tr key={w}><td>{w + 1}</td><td>{week.reduce((a, b) => a + b.load, 0)}</td><td>{Math.round(end.fitness)}</td><td>{Math.round(end.fatigue)}</td><td>{signed(end.form)}</td></tr>;
       })}
      </tbody>
     </table>
    </div>
    <p className="small muted">Fitness, fatigue and form are shown as at the end of each week.</p>
   </details>
  </figure>
 );
}
