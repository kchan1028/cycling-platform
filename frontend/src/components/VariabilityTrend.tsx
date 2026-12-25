import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {API_BASE, apiFetch} from '../api';
import type {CyclingRideType} from '../api/trends';
import {
 axisRange, comparisonLine, hasTypicalLine, KIND_LABEL, leftOutSummary, racesLine, variabilityFinding,
 type Kind, type Setting, type Variability, type VariabilityRide,
} from '../utils/variability';
import ChartHeading from './ChartHeading';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './variabilityTrend.css';

const WIDTH = 420;
const HEIGHT = 220;
const PAD = {left: 40, right: 14, top: 14, bottom: 30};
const DAY_MS = 86_400_000;
// The outdoor and indoor styles match Aerobic progress. Shape and line pattern tell the kinds apart, not only colour.
const STYLE: Record<Kind, {color: string; dash?: string}> = {
 outdoor: {color: '#9cff78'},
 indoor: {color: '#8ecbff', dash: '7 5'},
 race: {color: '#ffb84d'},
};

const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const monthYear = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

// Each endurance ride's Variability Index over the last year on Training Analysis, for the rider or (with athleteId)
// their coach. An optional panel: it loads on its own and says so quietly if it can't.
export default function VariabilityTrend({athleteId, rideType}: {athleteId?: string; rideType: CyclingRideType}) {
 const [data, setData] = useState<Variability>();
 const [failed, setFailed] = useState(false);

 useEffect(() => {
  setData(undefined);
  setFailed(false);
  const controller = new AbortController();
  const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/variability/` : '/performance/variability/';
  const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
  apiFetch(API_BASE + path + query, {signal: controller.signal})
   .then(response => response.json())
   .then(reply => {
    if (controller.signal.aborted) return;
    if (Array.isArray(reply?.rides)) setData(reply); else setFailed(true);
   })
   .catch(() => { if (!controller.signal.aborted) setFailed(true); });
  return () => controller.abort();
 }, [athleteId, rideType]);

 if (failed) return <p role="status" className="training-analysis-panel">How evenly rides were ridden didn’t load. Reload the page to try again.</p>;
 if (!data) return null;
 return <VariabilityPanel data={data} isCoach={Boolean(athleteId)}/>;
}

function VariabilityPanel({data, isCoach}: {data: Variability; isCoach: boolean}) {
 const id = useId();
 const {rides} = data;
 const kinds = (Object.keys(STYLE) as Kind[]).filter(kind => rides.some(ride => ride.kind === kind));
 const {above, high} = axisRange(rides.map(ride => ride.vi));
 const races = racesLine(data);
 const leftOut = leftOutSummary(data);
 return <section className="training-analysis-panel variability-trend" aria-labelledby={`${id}-title`}>
  <ChartHeading id={`${id}-title`} kind={isCoach ? 'How evenly they ride' : 'How evenly you ride'} finding={variabilityFinding(data)}/>
  <p>Variability Index is normalized power divided by average power. Perfectly even riding is 1.00; surges and coasting
   raise it. Hills, traffic and group riding raise it too, so a higher number isn’t always poor pacing.</p>
  {rides.length > 0 ? <>
   <ul className="variability-trend-summary">
    {(Object.keys(data.settings) as Setting[]).map(setting => <li key={setting}>{comparisonLine(data, setting, shortDate)}</li>)}
    {races && <li>{races}</li>}
   </ul>
   <ul className="variability-trend-legend" aria-label="Chart legend">
    {kinds.map(kind => {
     const hasLine = hasTypicalLine(rides, kind);
     return <li key={kind}>
      <svg width="34" height="14" aria-hidden="true">
       {hasLine && <line x1="2" x2="22" y1="7" y2="7" stroke={STYLE[kind].color} strokeWidth="2.5" strokeDasharray={STYLE[kind].dash}/>}
       <Marker kind={kind} x={28} y={7}/>
      </svg>
      {KIND_LABEL[kind]}{hasLine && `: each ride, and the median of the last ${data.typical_rides}`}
     </li>;
    })}
   </ul>
   <Chart data={data} kinds={kinds}/>
   {above > 0 && <p>{above} {above === 1 ? 'ride' : 'rides'} above {high.toFixed(2)} {above === 1 ? 'is' : 'are'} drawn at the top edge.</p>}
   <details className="variability-trend-details">
    <summary>Rides on the chart ({rides.length})</summary>
    <div className="variability-trend-table">
     <table>
      <thead><tr><th scope="col">Ride</th><th scope="col">Variability Index</th><th scope="col">Normalized</th><th scope="col">Average</th></tr></thead>
      <tbody>{[...rides].reverse().map(ride => <tr key={ride.id}>
       <td>{isCoach ? ride.name : <Link to={`/activities/${ride.id}`}>{ride.name}</Link>}<span>{shortDate(ride.date)} · {KIND_LABEL[ride.kind]}</span></td>
       <td>{ride.vi.toFixed(2)}</td>
       <td>{ride.normalized_power} W</td>
       <td>{ride.avg_power} W</td>
      </tr>)}</tbody>
     </table>
    </div>
   </details>
  </> : <MissingData>{isCoach ? 'Endurance rides with a power meter and a confirmed FTP fill this in.'
   : <>Endurance rides with a power meter and a <Link to="/profile">confirmed FTP</Link> fill this in.</>}</MissingData>}
  {leftOut && <p>{leftOut}</p>}
  <RuleNote confirmed={data.rule_confirmed}><p>{data.how}</p></RuleNote>
 </section>;
}

function Marker({kind, x, y, title}: {kind: Kind; x: number; y: number; title?: string}) {
 const {color} = STYLE[kind];
 const tip = title && <title>{title}</title>;
 if (kind === 'outdoor') return <circle cx={x} cy={y} r="3.5" fill={color} stroke="#121823">{tip}</circle>;
 if (kind === 'indoor') return <rect x={x - 3.5} y={y - 3.5} width="7" height="7" fill="#121823" stroke={color} strokeWidth="1.75">{tip}</rect>;
 return <path d={`M${x},${y - 6} L${x + 6},${y} L${x},${y + 6} L${x - 6},${y} Z`} fill={color} stroke="#121823">{tip}</path>;
}

function Chart({data, kinds}: {data: Variability; kinds: Kind[]}) {
 const {rides} = data;
 const {low, high} = axisRange(rides.map(ride => ride.vi));
 const start = time(rides[0].date);
 const span = Math.max(time(data.today) - start, DAY_MS);
 const x = (iso: string) => PAD.left + (time(iso) - start) / span * (WIDTH - PAD.left - PAD.right);
 const y = (value: number) => HEIGHT - PAD.bottom - (Math.min(value, high) - low) / (high - low) * (HEIGHT - PAD.top - PAD.bottom);
 const of = (kind: Kind) => rides.filter(ride => ride.kind === kind);
 const description = kinds.map(kind => {
  const own = of(kind);
  const values = own.map(ride => ride.vi);
  return `${KIND_LABEL[kind]}: ${own.length} ${own.length === 1 ? 'ride' : 'rides'}, from ${Math.min(...values).toFixed(2)} to ${Math.max(...values).toFixed(2)}.`;
 }).join(' ');
 const line = (own: VariabilityRide[]) => own.filter(ride => ride.typical !== null)
  .map((ride, index) => `${index ? 'L' : 'M'}${x(ride.date).toFixed(1)},${y(ride.typical!).toFixed(1)}`).join(' ');
 return <svg className="variability-trend-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img"
  aria-label={`Variability Index by ride over the last 12 months. ${description} Every ride is listed under Rides on the chart below.`}>
  {[low, (low + high) / 2, high].map(tick => <g key={tick}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 6} y={y(tick) + 5} textAnchor="end" fontSize="14" fill="#9eacbd">{tick.toFixed(2)}</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 8} fontSize="14" fill="#9eacbd">{monthYear(rides[0].date)}</text>
  <text x={WIDTH - PAD.right} y={HEIGHT - 8} textAnchor="end" fontSize="14" fill="#9eacbd">{monthYear(data.today)}</text>
  {kinds.map(kind => <g key={kind}>{of(kind).map(ride => <Marker key={ride.id} kind={kind} x={x(ride.date)} y={y(ride.vi)}
   title={`${ride.name}, ${shortDate(ride.date)}: ${ride.vi.toFixed(2)}`}/>)}</g>)}
  {/* Lines last, over a dark edge, so they stay readable through a year of markers. */}
  {kinds.filter(kind => hasTypicalLine(rides, kind)).map(kind => <g key={kind} className="variability-trend-line" fill="none" pointerEvents="none">
   <path d={line(of(kind))} stroke="#121823" strokeWidth="5"/>
   <path d={line(of(kind))} stroke={STYLE[kind].color} strokeWidth="2.5" strokeDasharray={STYLE[kind].dash}/>
  </g>)}
 </svg>;
}
