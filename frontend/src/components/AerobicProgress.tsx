import {useId} from 'react';
import {Link} from 'react-router-dom';
import {
 aerobicFinding, decouplingRange, DECOUPLING_STATUS, efRange, REASON_LABEL, SETTING_LABEL, trendLine,
 type AerobicProgress as Progress, type Setting, type SteadyRide,
} from '../utils/aerobicProgress';
import ChartHeading from './ChartHeading';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './aerobicProgress.css';

const WIDTH = 420;
const HEIGHT = 220;
const PAD = {left: 46, right: 14, top: 14, bottom: 30};
const DAY_MS = 86_400_000;
// Outdoor rides are filled circles on a solid line, indoor ones hollow squares on a dashed line: shape and stroke
// tell them apart, not only colour.
const STYLE: Record<Setting, {color: string; dash?: string}> = {
 outdoor: {color: '#9cff78'},
 indoor: {color: '#8ecbff', dash: '7 5'},
};

const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const monthName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'long'});
const monthYear = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
const settingOf = (ride: SteadyRide): Setting => ride.indoor ? 'indoor' : 'outdoor';

// Efficiency Factor (normalized power / average heart rate) for each steady endurance ride with its rolling average,
// and decoupling for each long steady ride, indoor and outdoor apart. Values come from the backend; the ride table is
// the text alternative, so nothing depends on hover or colour.
export default function AerobicProgress({progress, today, isCoach}: {progress: Progress; today: string; isCoach: boolean}) {
 const id = useId();
 const {rides} = progress;
 const settings = (Object.keys(progress.trends) as Setting[]);
 const measured = rides.filter(ride => ride.decoupling !== null);
 const leftOut = progress.left_out.reduce((sum, group) => sum + group.count, 0);
 const rideName = (ride: {id: number; name: string}) => isCoach ? ride.name : <Link to={`/activities/${ride.id}`}>{ride.name}</Link>;
 return <section className="training-analysis-panel aerobic-progress" aria-labelledby={`${id}-title`}>
  <ChartHeading id={`${id}-title`} kind="Aerobic progress" finding={aerobicFinding(progress, monthName)}/>
  <p>{rides.length} of {progress.considered} rides in the last 12 months count as steady endurance rides. Efficiency Factor (EF)
   is normalized power divided by average heart rate: higher means more power for the same heart rate. Indoor and outdoor
   rides are kept apart, because heat and airflow change heart rate.</p>
  {settings.map(setting => <p key={setting}>{trendLine(setting, progress.trends[setting]!, progress.rolling_days)}</p>)}
  {rides.length > 0 ? <>
   <Legend settings={settings} rollingDays={progress.rolling_days}/>
   <EfficiencyChart progress={progress} today={today} settings={settings}/>
   <h3 className="aerobic-progress-subtitle">Decoupling on long steady rides</h3>
   <p>How far heart rate drifted against power from the first half of the ride’s steady hour to the second. Lower is
    better; under {progress.decoupling_good_pct}% is usually read as a well-built aerobic base.</p>
   {measured.length > 0 ? <DecouplingChart progress={progress} today={today}/>
    : <MissingData>No steady ride has an hour of steady riding with its decoupling worked out yet.</MissingData>}
   <details className="aerobic-progress-details">
    <summary>Steady rides ({rides.length})</summary>
    <div className="aerobic-progress-table">
     <table>
      <thead><tr><th scope="col">Ride</th><th scope="col">EF</th>
       <th scope="col">{progress.rolling_days}-day average</th><th scope="col">Decoupling</th></tr></thead>
      <tbody>{[...rides].reverse().map(ride => <tr key={ride.id}>
       <td>{rideName(ride)}<span>{shortDate(ride.date)} · {SETTING_LABEL[settingOf(ride)]}</span></td>
       <td>{ride.ef.toFixed(2)}</td>
       <td>{ride.rolling_ef.toFixed(2)}</td>
       <td>{ride.decoupling === null ? DECOUPLING_STATUS[ride.decoupling_status as keyof typeof DECOUPLING_STATUS] : `${ride.decoupling}%`}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </details>
  </> : <MissingData>Steady endurance rides with both a power meter and a heart-rate strap fill this in. How this is
   worked out, below, says which rides count.</MissingData>}
  {leftOut > 0 && <details className="aerobic-progress-details">
   <summary>Left out ({leftOut} {leftOut === 1 ? 'ride' : 'rides'})</summary>
   {progress.left_out.map(group => <div key={group.reason}>
    <h4>{REASON_LABEL[group.reason]} ({group.count})</h4>
    <ul>
     {group.rides.map(ride => <li key={ride.id}>{shortDate(ride.date)} · {rideName(ride)}</li>)}
     {group.count > group.rides.length && <li>and {group.count - group.rides.length} older</li>}
    </ul>
   </div>)}
  </details>}
  <RuleNote confirmed={progress.rule_confirmed}><p>{progress.how}</p></RuleNote>
 </section>;
}

function Legend({settings, rollingDays}: {settings: Setting[]; rollingDays: number}) {
 return <ul className="aerobic-progress-legend" aria-label="Chart legend">
  {settings.map(setting => <li key={setting}>
   <svg width="34" height="14" aria-hidden="true">
    <line x1="2" x2="22" y1="7" y2="7" stroke={STYLE[setting].color} strokeWidth="2.5" strokeDasharray={STYLE[setting].dash}/>
    <Marker setting={setting} x={28} y={7}/>
   </svg>
   {SETTING_LABEL[setting]}: each ride, and the {rollingDays}-day average line
  </li>)}
 </ul>;
}

function Marker({setting, x, y}: {setting: Setting; x: number; y: number}) {
 const {color} = STYLE[setting];
 return setting === 'outdoor' ? <circle cx={x} cy={y} r="4" fill={color}/>
  : <rect x={x - 4} y={y - 4} width="8" height="8" fill="#121823" stroke={color} strokeWidth="2"/>;
}

function scale(firstDate: string, today: string, low: number, high: number) {
 const start = time(firstDate);
 const span = Math.max(time(today) - start, DAY_MS);
 return {
  x: (iso: string) => PAD.left + (time(iso) - start) / span * (WIDTH - PAD.left - PAD.right),
  y: (value: number) => HEIGHT - PAD.bottom - (value - low) / Math.max(high - low, 0.01) * (HEIGHT - PAD.top - PAD.bottom),
 };
}

function Axes({ticks, first, today, format, y}: {
 ticks: number[]; first: string; today: string; format: (value: number) => string; y: (value: number) => number;
}) {
 return <>
  {ticks.map(tick => <g key={tick}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
   <text x={PAD.left - 6} y={y(tick) + 5} textAnchor="end" fontSize="14" fill="#9eacbd">{format(tick)}</text>
  </g>)}
  <text x={PAD.left} y={HEIGHT - 8} fontSize="14" fill="#9eacbd">{monthYear(first)}</text>
  <text x={WIDTH - PAD.right} y={HEIGHT - 8} textAnchor="end" fontSize="14" fill="#9eacbd">{monthYear(today)}</text>
 </>;
}

function EfficiencyChart({progress, today, settings}: {progress: Progress; today: string; settings: Setting[]}) {
 const {rides} = progress;
 const {low, high} = efRange(rides.flatMap(ride => [ride.ef, ride.rolling_ef]));
 const {x, y} = scale(rides[0].date, today, low, high);
 const description = settings.map(setting => {
  const own = rides.filter(ride => settingOf(ride) === setting);
  if (!own.length) return `${SETTING_LABEL[setting]}: no steady rides.`;
  const last = own[own.length - 1];
  return `${SETTING_LABEL[setting]}: ${own.length} steady rides, Efficiency Factor from ${own[0].ef.toFixed(2)} on ${shortDate(own[0].date)} `
   + `to ${last.ef.toFixed(2)} on ${shortDate(last.date)}; ${progress.rolling_days}-day average now ${last.rolling_ef.toFixed(2)}.`;
 }).join(' ');
 return <svg className="aerobic-progress-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img"
  aria-label={`Efficiency Factor by ride. ${description}`}>
  <Axes ticks={[low, (low + high) / 2, high]} first={rides[0].date} today={today} format={value => value.toFixed(2)} y={y}/>
  {settings.map(setting => {
   const own = rides.filter(ride => settingOf(ride) === setting);
   if (!own.length) return null;
   const path = own.map((ride, index) => `${index ? 'L' : 'M'}${x(ride.date).toFixed(1)},${y(ride.rolling_ef).toFixed(1)}`).join(' ');
   return <g key={setting}>
    <path d={path} fill="none" stroke={STYLE[setting].color} strokeWidth="2.5" strokeDasharray={STYLE[setting].dash}/>
    {own.map(ride => <Marker key={ride.id} setting={setting} x={x(ride.date)} y={y(ride.ef)}/>)}
   </g>;
  })}
 </svg>;
}

function DecouplingChart({progress, today}: {progress: Progress; today: string}) {
 const measured = progress.rides.filter(ride => ride.decoupling !== null) as (SteadyRide & {decoupling: number})[];
 const good = progress.decoupling_good_pct;
 const {low, high} = decouplingRange(measured.map(ride => ride.decoupling), good);
 const {x, y} = scale(progress.rides[0].date, today, low, high);
 const description = measured.map(ride => `${shortDate(ride.date)} ${SETTING_LABEL[settingOf(ride)].toLowerCase()} ${ride.decoupling}%`).join(', ');
 return <svg className="aerobic-progress-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img"
  aria-label={`Decoupling by long steady ride: ${description}. Reference line at ${good}%.`}>
  {/* Only the ends: the reference line is the labelled middle. */}
  <Axes ticks={[low, high]} first={progress.rides[0].date} today={today} format={value => `${value}%`} y={y}/>
  <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(good)} y2={y(good)} stroke="#ffca80" strokeWidth="1.5" strokeDasharray="2 5"/>
  <text x={WIDTH - PAD.right} y={y(good) - 6} textAnchor="end" fontSize="14" fill="#ffca80">{good}%</text>
  {measured.map(ride => <Marker key={ride.id} setting={settingOf(ride)} x={x(ride.date)} y={y(ride.decoupling)}/>)}
 </svg>;
}
