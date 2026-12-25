import {useNavigate} from 'react-router-dom';
import {spreadPoints} from '../utils/fuelingFade';
import './rideScatter.css';

const WIDTH = 420;
const HEIGHT = 230;
const PAD = {left: 48, right: 14, top: 24, bottom: 34};
const POINT_RADIUS = 5;
const MAX_HIT_RADIUS = 14;
const FILLED = {fill: '#8ecbff', stroke: '#8ecbff', strokeWidth: 1.5};
const HOLLOW = {fill: '#121823', stroke: '#8ecbff', strokeWidth: 1.5};

export interface ScatterPoint {id: number; x: number; y: number; label: string}
export interface ScatterAxis {low: number; high: number; title: string; tick: (value: number) => string}

// A point's tap area grows up to MAX_HIT_RADIUS but stops halfway to its nearest neighbour. Points are spread at
// least two radii apart first, so no tap area covers another ride's point and opens the wrong ride.
function hitRadius(points: [number, number][], index: number): number {
 const [cx, cy] = points[index];
 const nearest = Math.min(Infinity, ...points.filter((_, other) => other !== index).map(([ox, oy]) => Math.hypot(ox - cx, oy - cy)));
 return Math.max(POINT_RADIUS, Math.min(MAX_HIT_RADIUS, nearest / 2));
}

// One dot per ride, each a link to it. Where the rides are split into two groups, a filled dot is at or above the split
// and a hollow one below it: dots close together are nudged apart, so a line between the groups could end up on the wrong
// side of some. The caller gives the same values in a table, so nothing depends on hover or colour.
export default function RideScatter({label, points, x: xAxis, y: yAxis, split}: {
 label: string; points: ScatterPoint[]; x: ScatterAxis; y: ScatterAxis; split?: {at: number; more: string; less: string};
}) {
 const navigate = useNavigate();
 const right = WIDTH - PAD.right;
 const bottom = HEIGHT - PAD.bottom;
 // The axis starts and ends a dot's radius inside the plot, so a dot at either end isn't moved off its value.
 const x = (value: number) => PAD.left + POINT_RADIUS + (value - xAxis.low) / (xAxis.high - xAxis.low) * (right - PAD.left - 2 * POINT_RADIUS);
 const y = (value: number) => bottom - (value - yAxis.low) / (yAxis.high - yAxis.low) * (bottom - PAD.top);
 const spots = spreadPoints(points.map(point => [x(point.x), y(point.y)]), 2 * POINT_RADIUS,
  {left: PAD.left + POINT_RADIUS, right: right - POINT_RADIUS, top: PAD.top, bottom});
 const chart = <svg className="ride-scatter" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="group" aria-label={label}>
  <text x={PAD.left} y={14} fontSize="13" fill="#9eacbd">{yAxis.title}</text>
  {[yAxis.low, yAxis.high].map(tick => <g key={tick}>
   <line x1={PAD.left} x2={right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 6} y={y(tick) + 5} textAnchor="end" fontSize="14" fill="#9eacbd">{yAxis.tick(tick)}</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 10} fontSize="14" fill="#9eacbd">{xAxis.tick(xAxis.low)}</text>
  <text x={(PAD.left + right) / 2} y={HEIGHT - 10} textAnchor="middle" fontSize="13" fill="#9eacbd">{xAxis.title}</text>
  <text x={right} y={HEIGHT - 10} textAnchor="end" fontSize="14" fill="#9eacbd">{xAxis.tick(xAxis.high)}</text>
  {points.map((point, index) => {
   const [cx, cy] = spots[index];
   const href = `/activities/${point.id}`;
   return <a key={point.id} href={href} aria-label={point.label} onClick={event => {
    // A plain click stays in the app; a modified one opens a new tab as usual.
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
   }}>
    <circle cx={cx} cy={cy} r={hitRadius(spots, index)} fill="transparent"/>
    <circle className="ride-scatter-point" cx={cx} cy={cy} r={POINT_RADIUS}
     {...(split && point.x < split.at ? HOLLOW : FILLED)}/>
   </a>;
  })}
 </svg>;
 if (!split) return chart;
 return <>
  <ul className="ride-scatter-key" aria-label="Chart key">
   {[split.more, split.less].map((name, index) => <li key={name}>
    <svg width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r={POINT_RADIUS} {...(index ? HOLLOW : FILLED)}/></svg>{name}</li>)}
  </ul>
  {chart}
 </>;
}
