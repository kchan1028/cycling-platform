import React from 'react';
import {GAP_SERIES, RATINGS, RIDER_A, crossover, powerSplit} from './wkg';

// Static, scalable SVG charts for the W/kg guide. Every value comes from wkg.ts
// (the climb model), and each figure has a plain-text equivalent on the page.
const C = {gravity: '#d95926', rolling: '#8f99a8', aero: '#3987e5', line: '#8ecbff', grid: '#202837', axis: '#8f99a8', text: '#c7cedb', ink: '#0c1017'};
const pct = (v: number) => `${Math.round(v * 100)}%`;
const secs = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))} s`;

export function PowerSplitChart() {
 const rows = powerSplit();
 const W = 640, left = 52, right = 8, rowH = 44, barH = 30, top = 8;
 const plot = W - left - right, H = top + rows.length * rowH;
 const parts = [['gravity', 'Gravity', C.gravity], ['rolling', 'Rolling', C.rolling], ['aero', 'Air', C.aero]] as const;
 return (
  <figure>
   <div className="chart-legend" aria-hidden="true">
    {parts.map(([, label, color]) => <span key={label}><i className="box" style={{background: color}}/>{label}</span>)}
   </div>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-labelledby="split-title split-desc" style={{display: 'block'}}>
    <title id="split-title">Where {RIDER_A.watts} W goes at each gradient</title>
    <desc id="split-desc">{rows.map(r => `${r.gradient}%: gravity ${pct(r.gravity)}, rolling ${pct(r.rolling)}, air ${pct(r.aero)}`).join('; ')}.</desc>
    {rows.map((r, i) => {
     const y = top + i * rowH;
     let x = left;
     return (
      <g key={r.gradient}>
       <text x={left - 10} y={y + barH / 2 + 5} textAnchor="end" fill={C.text} fontSize="15" fontWeight="700">{r.gradient}%</text>
       {parts.map(([key, , color]) => {
        const w = r[key] * plot, x0 = x;
        x += w;
        return (
         <g key={key}>
          <rect x={x0} y={y} width={w} height={barH} fill={color}/>
          {r[key] >= .08 && <text x={x0 + w / 2} y={y + barH / 2 + 5} textAnchor="middle" fill={C.ink} fontSize="14" fontWeight="700">{pct(r[key])}</text>}
         </g>
        );
       })}
      </g>
     );
    })}
   </svg>
   <figcaption>
    Share of {RIDER_A.label}’s {RIDER_A.watts} W ({RIDER_A.kg} kg rider, 8 kg bike) by gradient. On the flat, air takes {pct(rows[0].aero)};
    at 7% and steeper, gravity takes more than 80%. Calculated with the climb calculator’s model.
   </figcaption>
  </figure>
 );
}

export function TimeGapChart() {
 const W = 640, H = 280, m = {left: 52, right: 12, top: 14, bottom: 36};
 const pw = W - m.left - m.right, ph = H - m.top - m.bottom;
 const lo = Math.floor(Math.min(...GAP_SERIES.map(p => p.gap)) / 20) * 20;
 const hi = Math.ceil(Math.max(...GAP_SERIES.map(p => p.gap)) / 20) * 20;
 const x = (g: number) => m.left + g / 10 * pw;
 const y = (s: number) => m.top + (hi - s) / (hi - lo) * ph;
 const path = GAP_SERIES.map((p, i) => `${i ? 'L' : 'M'}${x(p.gradient).toFixed(1)},${y(p.gap).toFixed(1)}`).join('');
 const cross = crossover();
 const first = GAP_SERIES[0], last = GAP_SERIES[GAP_SERIES.length - 1];
 const ticks = [];
 for (let v = Math.ceil(lo / 40) * 40; v <= hi; v += 40) ticks.push(v);
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-labelledby="gap-title gap-desc" style={{display: 'block', overflow: 'visible'}}>
    <title id="gap-title">Time gap between the two riders by gradient</title>
    <desc id="gap-desc">
     Rider B’s time minus Rider A’s over 8 km. At 0% Rider B is {Math.abs(Math.round(first.gap))} seconds faster; the riders are level at about
     {cross ? ` ${cross.toFixed(1)}%` : ' an intermediate gradient'}; at 10% Rider A is {Math.round(last.gap)} seconds faster.
    </desc>
    {ticks.map(v => (
     <g key={v}>
      <line x1={m.left} x2={W - m.right} y1={y(v)} y2={y(v)} stroke={v === 0 ? C.axis : C.grid} strokeWidth={v === 0 ? 1.5 : 1}/>
      <text x={m.left - 8} y={y(v) + 4} textAnchor="end" fill={C.axis} fontSize="12">{v}</text>
     </g>
    ))}
    {[0, 2, 4, 6, 8, 10].map(g => <text key={g} x={x(g)} y={H - m.bottom + 20} textAnchor="middle" fill={C.axis} fontSize="12">{g}%</text>)}
    <text x={m.left + pw / 2} y={H - 2} textAnchor="middle" fill={C.axis} fontSize="12">Gradient</text>
    <text x={m.left + 8} y={y(hi) + 14} fill={C.text} fontSize="13">Rider A (higher W/kg) faster ↑</text>
    <text x={W - m.right - 8} y={y(lo) - 8} textAnchor="end" fill={C.text} fontSize="13">↓ Rider B (more watts) faster</text>
    {cross && (
     <g>
      <line x1={x(cross)} x2={x(cross)} y1={m.top} y2={m.top + ph} stroke={C.axis} strokeDasharray="4 4"/>
      <text x={x(cross) + 6} y={y(0) - 8} fill={C.text} fontSize="13" fontWeight="700">Level at about {cross.toFixed(0)}%</text>
     </g>
    )}
    <path d={path} fill="none" stroke={C.line} strokeWidth="3" strokeLinejoin="round"/>
    {[first, last].map(p => (
     <g key={p.gradient}>
      <circle cx={x(p.gradient)} cy={y(p.gap)} r="4.5" fill={C.line}/>
      <text x={x(p.gradient) + (p.gradient ? -8 : 8)} y={y(p.gap) + (p.gap < 0 ? 18 : -10)} textAnchor={p.gradient ? 'end' : 'start'} fill={C.text} fontSize="13" fontWeight="700">{secs(p.gap)}</text>
     </g>
    ))}
   </svg>
   <figcaption>
    Rider B’s time minus Rider A’s over 8 km at each gradient, in seconds. Below zero Rider B’s extra 50 W wins; above it Rider A’s
    higher W/kg wins. Same model, same drag area for both riders, no wind.
   </figcaption>
  </figure>
 );
}

export function RatingBands() {
 const min = 1.5, max = 6;
 const shades = ['#2a3445', '#3d5470', '#5a86b3', '#7fb4e6', '#b6dcff'];
 return (
  <figure>
   {RATINGS.map(r => (
    <div key={r.sex} role="img" aria-label={`${r.sex}: ${r.bands.map((b, i) => `${b.label} ${i ? `from ${b.from}` : `below ${r.bands[1].from}`} W/kg`).join(', ')}`} style={{marginBottom: 14}}>
     <div className="small" style={{color: C.text, fontWeight: 700, marginBottom: 6}}>{r.sex}</div>
     <div style={{display: 'flex', height: 32, borderRadius: 8, overflow: 'hidden'}}>
      {r.bands.map((b, i) => {
       const end = i + 1 < r.bands.length ? r.bands[i + 1].from : max;
       return (
        <div key={b.label} title={b.label} style={{flexGrow: end - Math.max(b.from, min), flexBasis: 0, minWidth: 0, background: shades[i],
         color: i < 2 ? C.text : C.ink, display: 'block', textAlign: 'center', lineHeight: '32px', fontSize: '.74rem', fontWeight: 700,
         overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', padding: '0 4px'}}>{b.label}</div>
       );
      })}
     </div>
     <div className="num" style={{position: 'relative', height: 22, fontSize: '.76rem', color: C.axis}}>
      {r.bands.slice(1).map(b => (
       <span key={b.label} style={{position: 'absolute', left: `${(b.from - min) / (max - min) * 100}%`, transform: 'translateX(-50%)', top: 3}}>{b.from.toFixed(2)}</span>
      ))}
     </div>
    </div>
   ))}
   <figcaption>
    FTP W/kg rating bands from Garmin’s published table, based on Hunter Allen and Andrew Coggan’s research. Other versions of the
    table use different cut-offs, so read them as rough levels. The scale runs from 1.5 to 6 W/kg.
   </figcaption>
  </figure>
 );
}
