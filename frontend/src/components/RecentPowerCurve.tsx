import {useState} from 'react';
import {Link} from 'react-router-dom';
import type {BestEffort, ComparisonPeriod} from '../api/trends';
import {POWER_CURVE_PATH} from '../utils/comparisonPeriods';
import {parseDateKey} from '../utils/calendarDates';
import {effortDuration} from '../utils/rideFormat';
import AnalysisLineChart from './AnalysisLineChart';
import ChartHeading from './ChartHeading';
import {powerCurveFinding} from '../utils/chartFindings';
import './recentPowerCurve.css';

const LINES = [
 {color: '#9cff78'},
 {color: '#8ecbff', dash: [5, 4]},
];
const dateFormat = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
const watts = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});
const signedWatts = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2, signDisplay: 'exceptZero'});

export function recordImproved(current?: BestEffort, previous?: BestEffort) {
 return Boolean(current && previous && current.value > previous.value);
}

export function EffortRideLink({record}: {record: BestEffort}) {
 const name = record.ride_name || 'Cycling ride';
 return record.ride_id
  ? <Link to={`/activities/${record.ride_id}`} state={{from: POWER_CURVE_PATH}}>{name}</Link>
  : name;
}

export default function RecentPowerCurve({periods, records, durations}: {
 periods: [ComparisonPeriod, ComparisonPeriod];
 records: [Record<string, BestEffort>, Record<string, BestEffort>];
 durations: number[];
}) {
 const [duration, setDuration] = useState<number>();
 const preferred = durations.includes(300) ? 300 : durations[0];
 const seconds = duration !== undefined && durations.includes(duration) ? duration : preferred;
 const selected = durations.indexOf(seconds);
 const points = records.map(row => row[seconds]);
 const [latest, previous] = points;
 const delta = latest && previous ? latest.value - previous.value : null;

 return <div className="recent-power-curve">
  <div className="power-curve-heading">
   <div><ChartHeading kind="90-day power curve" finding={powerCurveFinding(seconds, latest, previous)} level={3}/></div>
   <span>{effortDuration(seconds)} effort</span>
  </div>
  <div className="power-curve-series">
   {periods.map((period, index) => {
    const record = points[index];
    return <section key={period.start} aria-label={period.label}>
     <h4><i aria-hidden="true" style={{color: LINES[index].color, borderTopStyle: index ? 'dashed' : 'solid'}}/>{period.label}</h4>
     <span>{dateFormat.formatRange(parseDateKey(period.start), parseDateKey(period.end))}</span>
     {record ? <>
      <strong>{watts.format(record.value)} W</strong>
      <EffortRideLink record={record}/>
     </> : <strong aria-label="No recorded effort">—</strong>}
    </section>;
   })}
  </div>
  {delta !== null && <p className="power-curve-delta">
   <strong>{signedWatts.format(delta)} W</strong> vs. the previous 90 days
   {recordImproved(latest, previous) && <span className="power-curve-best">New 180-day best</span>}
  </p>}
  <AnalysisLineChart lines={records.map((row, index) => ({
   ...LINES[index],
   values: durations.map(time => row[time]?.value ?? null),
   highlights: index === 0 ? durations.flatMap((time, i) => recordImproved(row[time], records[1][time]) ? [i] : []) : [],
  }))}
   length={durations.length}
   xPositions={durations.map(time => Math.log(time) / Math.log(7200))}
   startLabel="1 s" endLabel="2 h" unit="Duration (log scale)" selected={selected} showPoints
   onSelect={index => setDuration(durations[index])}/>
  {durations.length > 1 && <label className="power-curve-slider">
   Explore effort duration
   <input type="range" min="0" max={durations.length - 1} value={selected} aria-valuetext={effortDuration(seconds)}
    onChange={event => setDuration(durations[Number(event.target.value)])}/>
  </label>}
  {(!durations.some(time => records[0][time]) || !durations.some(time => records[1][time])) &&
   <p className="comparison-note">One period has no saved power efforts. Ride with a power meter or smart trainer, or import rides from Strava or FIT files, then analyze them to compare both periods.</p>}
 </div>;
}
