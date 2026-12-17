import {Link, useNavigate} from 'react-router-dom';
import type {FuelingFade as Fade, FuelingFadeRide} from '../types/types';
import {
 carbsRange, DECOUPLING_REASON, loggedButLeftOut, measureBasis, measureFinding, measureName, measureValue, RETENTION_REASON, RIDE_REASON, spreadPoints,
 valueRange, type Measure,
} from '../utils/fuelingFade';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './fuelingFade.css';

const WIDTH = 420;
const HEIGHT = 230;
const PAD = {left: 48, right: 14, top: 24, bottom: 34};

const POINT_RADIUS = 5;
const MAX_HIT_RADIUS = 14;

// A point's tap area grows up to MAX_HIT_RADIUS but stops halfway to its nearest neighbour. Points are spread at
// least two radii apart first, so no tap area covers another ride's point and opens the wrong ride.
function hitRadius(points: [number, number][], index: number): number {
 const [cx, cy] = points[index];
 const nearest = Math.min(Infinity, ...points.filter((_, other) => other !== index).map(([ox, oy]) => Math.hypot(ox - cx, oy - cy)));
 return Math.max(POINT_RADIUS, Math.min(MAX_HIT_RADIUS, nearest / 2));
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const value = (ride: FuelingFadeRide, measure: Measure) => measure === 'decoupling' ? ride.decoupling : ride.retention_pct;

// Lab's Fueling card: carbohydrate an hour on the rider's long rides against decoupling and against power after
// 2,000 kJ as a share of fresh. Every point is a link to its ride; the table under the charts is the text alternative,
// so nothing depends on hover or colour.
export default function FuelingFade({fade}: {fade: Fade}) {
 const leftOut = fade.left_out.reduce((sum, group) => sum + group.count, 0);
 return <div className="fueling-fade">
  <p>{fade.rides.length} of {fade.considered} rides of {fade.min_minutes} minutes or more in the last {fade.months} months
   have carbohydrate logged and measured power.</p>
  <p className="fueling-fade-caveat"><strong>A pattern, not a cause.</strong> This compares your own rides. Rides with more
   carbohydrate may also differ in pace, weather or how rested you were, so it can’t show that fueling made the difference.</p>
  {fade.rides.length === 0
   ? <MissingData>{loggedButLeftOut(fade)
    ? 'Your rides with carbohydrate logged need measured power and an analysed recording to compare. Left out, below, says what each is missing.'
    : `Log the carbohydrate you took in the Fueling section of a ride’s page after rides of ${fade.min_minutes} minutes or more.`}</MissingData>
   : <>
    {(['decoupling', 'retention'] as Measure[]).map(measure => <Comparison key={measure} fade={fade} measure={measure}/>)}
    <details className="fueling-fade-details">
     <summary>Fueled long rides ({fade.rides.length})</summary>
     <div className="fueling-fade-table">
      <table>
       <thead><tr><th scope="col">Ride</th><th scope="col">Carbs an hour</th><th scope="col">Decoupling</th>
        <th scope="col">{measureName(fade, 'retention')}</th></tr></thead>
       <tbody>{fade.rides.map(ride => <tr key={ride.id}>
        <td><Link to={`/activities/${ride.id}`}>{ride.name}</Link><span>{shortDate(ride.date)}</span></td>
        <td>{ride.carbs_per_hour} g</td>
        <td>{ride.decoupling !== null ? `${ride.decoupling}%` : DECOUPLING_REASON[ride.decoupling_missing!]}</td>
        <td>{ride.retention_pct !== null ? measureValue('retention', ride.retention_pct) : RETENTION_REASON[ride.retention_missing!]}</td>
       </tr>)}</tbody>
      </table>
     </div>
    </details>
   </>}
  {leftOut > 0 && <details className="fueling-fade-details">
   <summary>Left out ({leftOut} {leftOut === 1 ? 'ride' : 'rides'})</summary>
   {fade.left_out.map(group => <div key={group.reason}>
    <h5>{RIDE_REASON[group.reason]} ({group.count})</h5>
    <ul>{group.rides.map(ride => <li key={ride.id}>{shortDate(ride.date)} · <Link to={`/activities/${ride.id}`}>{ride.name}</Link></li>)}</ul>
   </div>)}
  </details>}
  <RuleNote confirmed={fade.confirmed}><p>{fade.how}</p></RuleNote>
 </div>;
}

function Comparison({fade, measure}: {fade: Fade; measure: Measure}) {
 const pattern = fade[measure];
 const reasons: Record<string, string> = measure === 'decoupling' ? DECOUPLING_REASON : RETENTION_REASON;
 const missing = pattern.left_out.reduce((sum, group) => sum + group.count, 0);
 return <section className="fueling-fade-measure" aria-label={measureName(fade, measure)}>
  <h5>{measureFinding(fade, measure)}</h5>
  <p>{measureBasis(fade, measure)}</p>
  {pattern.rides > 0 && <Chart fade={fade} measure={measure}/>}
  {missing > 0 && <p className="fueling-fade-missing">Left out: {pattern.left_out.map(group =>
   `${reasons[group.reason]} (${group.count})`).join(', ')}</p>}
 </section>;
}

function Chart({fade, measure}: {fade: Fade; measure: Measure}) {
 const navigate = useNavigate();
 const rides = fade.rides.filter(ride => value(ride, measure) !== null);
 const {low, high} = valueRange(measure, rides.map(ride => value(ride, measure)!));
 const maxCarbs = carbsRange(rides.map(ride => ride.carbs_per_hour));
 const x = (grams: number) => PAD.left + grams / maxCarbs * (WIDTH - PAD.left - PAD.right);
 const y = (amount: number) => HEIGHT - PAD.bottom - (amount - low) / Math.max(high - low, 1) * (HEIGHT - PAD.top - PAD.bottom);
 const pattern = fade[measure];
 const split = pattern.status === 'shown' ? pattern.split_g_per_hour : null;
 const unit = measure === 'decoupling' ? 'Decoupling %' : '% of fresh';
 const points = spreadPoints(rides.map(ride => [x(ride.carbs_per_hour), y(value(ride, measure)!)]), 2 * POINT_RADIUS,
  {left: PAD.left + POINT_RADIUS, right: WIDTH - PAD.right - POINT_RADIUS, top: PAD.top, bottom: HEIGHT - PAD.bottom});
 return <svg className="fueling-fade-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="group"
  aria-label={`${measureName(fade, measure)} against carbohydrate an hour, one link per ride`}>
  <text x={PAD.left} y={14} fontSize="13" fill="#9eacbd">{unit}</text>
  {[low, high].map(tick => <g key={tick}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 6} y={y(tick) + 5} textAnchor="end" fontSize="14" fill="#9eacbd">{tick}%</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 10} fontSize="14" fill="#9eacbd">0</text>
  <text x={(PAD.left + WIDTH - PAD.right) / 2} y={HEIGHT - 10} textAnchor="middle" fontSize="13" fill="#9eacbd">g carbohydrate an hour</text>
  <text x={WIDTH - PAD.right} y={HEIGHT - 10} textAnchor="end" fontSize="14" fill="#9eacbd">{maxCarbs}</text>
  {split !== null && <g>
   <line x1={x(split)} x2={x(split)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="#ffca80" strokeWidth="1.5" strokeDasharray="4 4"/>
   <text x={x(split) + 4} y={PAD.top + 12} fontSize="13" fill="#ffca80">{split} g</text>
  </g>}
  {rides.map((ride, index) => {
   const [cx, cy] = points[index];
   const href = `/activities/${ride.id}`;
   const label = `${ride.name}, ${shortDate(ride.date)}: ${ride.carbs_per_hour} g an hour, ${measureValue(measure, value(ride, measure)!)}`;
   return <a key={ride.id} href={href} aria-label={label} onClick={event => {
    // A plain click stays in the app; a modified one opens a new tab as usual.
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
   }}>
    <circle cx={cx} cy={cy} r={hitRadius(points, index)} fill="transparent"/>
    <circle className="fueling-fade-point" cx={cx} cy={cy} r={POINT_RADIUS} fill="#8ecbff"/>
   </a>;
  })}
 </svg>;
}
