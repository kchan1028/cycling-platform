import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {API_BASE, apiFetch} from '../api';
import type {CyclingRideType} from '../api/trends';
import {
 bandRange, comparisonText, weeks, headlineComparison, leftOutSummary, rpeDriftFinding, type Band, type RatedRide, type RpeDrift as Drift,
} from '../utils/rpeDrift';
import ChartHeading from './ChartHeading';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './rpeDrift.css';

const WIDTH = 420;
const HEIGHT = 220;
const PAD = {left: 30, right: 14, top: 14, bottom: 30};
const DAY_MS = 86_400_000;
// Each band has its own colour, marker shape and line pattern, so none depends on colour alone.
const STYLE: Record<Band, {color: string; dash?: string}> = {
 easy: {color: '#8ecbff'},
 steady: {color: '#9cff78', dash: '7 5'},
 hard: {color: '#ffb84d', dash: '2 4'},
 very_hard: {color: '#ff8f8f', dash: '12 4 2 4'},
};

const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const monthYear = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

// Session RPE against Intensity Factor over time on Training Analysis, for the rider or (with athleteId) their coach.
// An optional panel: it loads on its own and says so quietly if it can't.
export default function RpeDrift({athleteId, rideType}: {athleteId?: string; rideType: CyclingRideType}) {
 const [drift, setDrift] = useState<Drift>();
 const [failed, setFailed] = useState(false);

 useEffect(() => {
  setDrift(undefined);
  setFailed(false);
  const controller = new AbortController();
  const path = athleteId ? `/coach/athletes/${encodeURIComponent(athleteId)}/rpe-drift/` : '/performance/rpe-drift/';
  const query = rideType === 'all' ? '' : `?ride_type=${rideType}`;
  apiFetch(API_BASE + path + query, {signal: controller.signal})
   .then(response => response.json())
   .then(data => {
    if (controller.signal.aborted) return;
    if (Array.isArray(data?.rides)) setDrift(data); else setFailed(true);
   })
   .catch(() => { if (!controller.signal.aborted) setFailed(true); });
  return () => controller.abort();
 }, [athleteId, rideType]);

 if (failed) return <p role="status" className="training-analysis-panel">How hard rides felt against their intensity didn’t load. Reload the page to try again.</p>;
 if (!drift) return null;
 return <DriftPanel drift={drift} isCoach={Boolean(athleteId)}/>;
}

function DriftPanel({drift, isCoach}: {drift: Drift; isCoach: boolean}) {
 const id = useId();
 const headline = headlineComparison(drift);
 const present = drift.bands.filter(band => drift.rides.some(ride => ride.band === band.key));
 const [shown, setShown] = useState<Band | 'all'>(headline?.status === 'harder' ? headline.band : 'all');
 const rides = shown === 'all' ? drift.rides : drift.rides.filter(ride => ride.band === shown);
 const leftOut = leftOutSummary(drift);
 const rideName = (ride: RatedRide) => isCoach ? ride.name : <Link to={`/activities/${ride.id}`}>{ride.name}</Link>;
 const compared = drift.comparisons.filter(item => item.recent_rides || item.baseline_rides);
 return <section className="training-analysis-panel rpe-drift" aria-labelledby={`${id}-title`}>
  <ChartHeading id={`${id}-title`} kind="Effort against intensity" finding={rpeDriftFinding(drift)}/>
  {headline?.status === 'harder' && <p className="rpe-drift-flag">Rating the same intensity clearly harder over the last {weeks(drift.window_days)} can be a sign of fatigue building up or stress outside training, often before power drops.</p>}
  <p>Each ride’s RPE (how hard it felt, 1 to 10) beside its Intensity Factor (IF): normalized power divided by the FTP
   in force that day. Rides of a similar IF are grouped, and the line is their average RPE over the {drift.window_days} days
   up to each ride.</p>
  {drift.rides.length > 0 ? <>
   {present.length > 1 && <label className="rpe-drift-filter">
    Show
    <select value={shown} onChange={event => setShown(event.target.value as Band | 'all')}>
     <option value="all">All intensities</option>
     {present.map(band => <option key={band.key} value={band.key}>{band.label} ({bandRange(band)})</option>)}
    </select>
   </label>}
   <ul className="rpe-drift-legend" aria-label="Chart legend">
    {present.filter(band => shown === 'all' || band.key === shown).map(band => <li key={band.key}>
     <svg width="34" height="14" aria-hidden="true">
      <line x1="2" x2="22" y1="7" y2="7" stroke={STYLE[band.key].color} strokeWidth="2.5" strokeDasharray={STYLE[band.key].dash}/>
      <Marker band={band.key} x={28} y={7}/>
     </svg>
     {band.label} ({bandRange(band)})
    </li>)}
   </ul>
   <Chart drift={drift} rides={rides}/>
   {compared.length > 0 && <div className="rpe-drift-table">
    <table>
     <caption>Last {drift.window_days} days against the {drift.baseline_days} days before</caption>
     <thead><tr><th scope="col">Intensity</th><th scope="col">Recent RPE</th><th scope="col">Before</th><th scope="col">Change</th></tr></thead>
     <tbody>{compared.map(item => {
      const band = drift.bands.find(entry => entry.key === item.band)!;
      return <tr key={item.band}>
       <th scope="row">{band.label}<span>{bandRange(band)}</span></th>
       <td>{item.recent_rpe === null ? '—' : item.recent_rpe.toFixed(1)}<span>{item.recent_rides} {item.recent_rides === 1 ? 'ride' : 'rides'}</span></td>
       <td>{item.baseline_rpe === null ? '—' : item.baseline_rpe.toFixed(1)}<span>{item.baseline_rides} {item.baseline_rides === 1 ? 'ride' : 'rides'}</span></td>
       <td>{comparisonText(drift, item)}</td>
      </tr>;
     })}</tbody>
    </table>
   </div>}
   <details className="rpe-drift-details">
    <summary>Rated rides ({drift.rides.length})</summary>
    <div className="rpe-drift-table">
     <table>
      <thead><tr><th scope="col">Ride</th><th scope="col">RPE</th><th scope="col">IF</th><th scope="col">{drift.window_days}-day average</th></tr></thead>
      <tbody>{[...drift.rides].reverse().map(ride => <tr key={ride.id}>
       <td>{rideName(ride)}<span>{shortDate(ride.date)} · {drift.bands.find(band => band.key === ride.band)!.label}</span></td>
       <td>{ride.rpe}</td>
       <td>{ride.intensity_factor.toFixed(2)}</td>
       <td>{ride.rolling_rpe.toFixed(1)}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </details>
  </> : <MissingData>{isCoach ? 'Rides rated for effort, with power and a confirmed FTP, fill this in.'
   : <>Rate how hard each ride felt on its ride page. Rides with power and a <Link to="/profile">confirmed FTP</Link> then fill this in.</>}</MissingData>}
  {leftOut && <p>{leftOut}</p>}
  <RuleNote confirmed={drift.rule_confirmed}><p>{drift.how}</p></RuleNote>
 </section>;
}

function Marker({band, x, y}: {band: Band; x: number; y: number}) {
 const {color} = STYLE[band];
 if (band === 'easy') return <circle cx={x} cy={y} r="4" fill={color}/>;
 if (band === 'steady') return <rect x={x - 4} y={y - 4} width="8" height="8" fill="#121823" stroke={color} strokeWidth="2"/>;
 if (band === 'hard') return <path d={`M${x},${y - 5} L${x + 5},${y + 4} L${x - 5},${y + 4} Z`} fill={color}/>;
 return <path d={`M${x},${y - 5} L${x + 5},${y} L${x},${y + 5} L${x - 5},${y} Z`} fill="#121823" stroke={color} strokeWidth="2"/>;
}

function Chart({drift, rides}: {drift: Drift; rides: RatedRide[]}) {
 const start = time(drift.today) - (drift.chart_days - 1) * DAY_MS;
 const span = time(drift.today) - start;
 const x = (iso: string) => PAD.left + (time(iso) - start) / span * (WIDTH - PAD.left - PAD.right);
 const y = (rpe: number) => HEIGHT - PAD.bottom - (rpe - 1) / 9 * (HEIGHT - PAD.top - PAD.bottom);
 const bands = drift.bands.filter(band => rides.some(ride => ride.band === band.key));
 const description = bands.map(band => {
  const own = rides.filter(ride => ride.band === band.key);
  const last = own[own.length - 1];
  return `${band.label}: ${own.length} rides, average RPE ${last.rolling_rpe.toFixed(1)} on ${shortDate(last.date)}.`;
 }).join(' ');
 const startIso = new Date(start).toISOString().slice(0, 10);
 return <svg className="rpe-drift-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img"
  aria-label={`RPE by ride over the last ${drift.chart_days} days. ${description} Every ride is listed under Rated rides below.`}>
  {[1, 4, 7, 10].map(tick => <g key={tick}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 6} y={y(tick) + 5} textAnchor="end" fontSize="14" fill="#9eacbd">{tick}</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 8} fontSize="14" fill="#9eacbd">{monthYear(startIso)}</text>
  <text x={WIDTH - PAD.right} y={HEIGHT - 8} textAnchor="end" fontSize="14" fill="#9eacbd">{monthYear(drift.today)}</text>
  {bands.map(band => {
   const own = rides.filter(ride => ride.band === band.key);
   const path = own.map((ride, index) => `${index ? 'L' : 'M'}${x(ride.date).toFixed(1)},${y(ride.rolling_rpe).toFixed(1)}`).join(' ');
   return <g key={band.key}>
    <path d={path} fill="none" stroke={STYLE[band.key].color} strokeWidth="2.5" strokeDasharray={STYLE[band.key].dash}/>
    {own.map(ride => <Marker key={ride.id} band={band.key} x={x(ride.date)} y={y(ride.rpe)}/>)}
   </g>;
  })}
 </svg>;
}
