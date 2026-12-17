import {useState} from 'react';
import {Link} from 'react-router-dom';
import type {DurabilityRetention, DurabilityTrend as Trend} from '../types/types';
import {
 durabilityTrendFinding, meanByLevel, retentionFinding, retentionSeries, trendPoints, type RetentionMonth, type WorkAxis,
} from '../utils/durabilityTrend';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './durabilityTrend.css';

const DURATIONS = [{seconds: 300, label: '5 min'}, {seconds: 1200, label: '20 min'}];
const WORK_AXES = [{value: 'kj', label: 'kJ'}, {value: 'kj_per_kg', label: 'kJ/kg'}] as const;

type Point = ReturnType<typeof trendPoints>[number];

const pointKey = (point: Point) => `${point.ride_id}-${point.kj}`;
const ridePath = (point: Point) => `/activities/${point.ride_id}`;
const rideDate = (iso: string) => new Date(`${iso}T12:00:00`)
 .toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const countRides = (count: number) => `${count} ${count === 1 ? 'ride' : 'rides'}`;
// Efforts from the last half of the window are drawn apart from the half before it.
// Without the backend's recency flag the effort's period is left out rather than guessed.
const when = (point: Point, half: number) => point.recent === undefined ? ''
 : ` (${point.recent ? `last ${half} days` : `${half} days before`})`;
const recencyClass = (point: Point) => point.recent === undefined ? '' : point.recent ? ' is-recent' : ' is-earlier';

export default function DurabilityTrend({trend, retention, windowDays}: {
 trend: Trend; retention?: DurabilityRetention; windowDays: number;
}) {
 const [duration, setDuration] = useState(DURATIONS[0]);
 const [axis, setAxis] = useState<WorkAxis>('kj');
 const [selectedKey, setSelectedKey] = useState<string | null>(null);
 const {seconds, label} = duration;
 const hasWeight = trend.points.some(point => point.kj_per_kg !== null);
 const workAxis = hasWeight ? axis : 'kj';
 const points = trendPoints(trend.points, seconds, workAxis);
 const withoutWeight = trend.points.filter(point => point.seconds === seconds && point.kj_per_kg === null).length;
 const unit = workAxis === 'kj' ? 'kJ' : 'kJ/kg';
 const averages = workAxis === 'kj' ? meanByLevel(points, seconds) : [];
 const selected = points.find(point => pointKey(point) === selectedKey);
 const plottedRides = new Set(points.map(point => point.ride_id)).size;
 const half = windowDays / 2;
 const recentCount = points.filter(point => point.recent).length;
 const hasRecency = points.some(point => point.recent !== undefined);
 const series = retention ? retentionSeries(retention, seconds) : [];
 // Shown for both effort lengths once either has a ride past the work, so switching length doesn't hide it.
 const hasRetention = !!retention?.months.some(month => month.durations.some(duration => duration.rides > 0));

 return (
  <section className={`power-after-work${averages.length === 1 ? ' is-single-level' : ''}`} aria-labelledby="power-after-work-heading">
   <h3 id="power-after-work-heading">Power after work</h3>
   {trend.rides > 0 || hasRetention ? <>
    <p className="power-after-work-intro">
     Each dot shows a ride’s best effort after the work shown. kJ measures how much work you’d already done on the bike.
    </p>
    <div className="power-after-work-controls">
     <fieldset>
      <legend>Effort length</legend>
      {DURATIONS.map(option => (
       <button key={option.seconds} type="button" aria-pressed={seconds === option.seconds}
        onClick={() => { setDuration(option); setSelectedKey(null); }}>{option.label}</button>
      ))}
     </fieldset>
     {hasWeight && <fieldset>
      <legend>Work units</legend>
      {WORK_AXES.map(option => (
       <button key={option.value} type="button" aria-pressed={workAxis === option.value}
        onClick={() => { setAxis(option.value); setSelectedKey(null); }}>{option.label}</button>
      ))}
     </fieldset>}
    </div>
    {trend.rides === 0 ? <MissingData>No rides in the last {windowDays} days have 5 or 20 minutes of power after 1,000 kJ of work.</MissingData>
    : points.length > 0 ? <>
     <p className="power-after-work-finding">
      <strong>{workAxis === 'kj' ? durabilityTrendFinding(points, seconds, label) : `Your best ${label} efforts after work relative to body weight`}</strong>
      <span>{countRides(plottedRides)} in the last {windowDays} days</span>
     </p>
     <ul className="power-after-work-legend" aria-label="Chart legend">
      {hasRecency ? <>
       <li><span className="power-after-work-key-dot is-recent" aria-hidden="true"/> Last {half} days ({recentCount})</li>
       <li><span className="power-after-work-key-dot is-earlier" aria-hidden="true"/> {half} days before ({points.length - recentCount})</li>
      </> : <li><span className="power-after-work-key-dot" aria-hidden="true"/> Ride effort</li>}
      {averages.length > 0 && <li><span className="power-after-work-key-average" aria-hidden="true"/> Average at that work level</li>}
     </ul>
     <EffortPlot points={points} label={label} unit={unit} half={half} averages={averages} selectedKey={selectedKey}
      onSelect={key => setSelectedKey(current => current === key ? null : key)}/>
     {averages.length > 1 && <dl className="power-after-work-averages" aria-label="Average power by work level">
      {averages.map(level => <div key={level.kj}>
       <dt>After {level.kj.toLocaleString()} kJ</dt>
       <dd><strong>{level.watts} W average</strong><span>{countRides(level.rides)}</span></dd>
      </div>)}
     </dl>}
     {workAxis === 'kj_per_kg' && <p className="power-after-work-note">
      kJ/kg divides the work by your weight on the day of the ride.
      {withoutWeight > 0 && ` ${withoutWeight} ${withoutWeight === 1 ? 'effort is' : 'efforts are'} missing a ride-day weight. Choose kJ to include ${withoutWeight === 1 ? 'it' : 'them'}.`}
     </p>}
     <div className="power-after-work-selection" aria-live="polite">
      {selected ? <>
       <div><strong>{selected.ride}</strong><span>{rideDate(selected.date)}{when(selected, half)} · {selected.watts} W after {selected.work.toLocaleString()} {unit}</span></div>
       <Link to={ridePath(selected)}>Open ride</Link>
      </> : <p>Select a dot to see the ride and its power.</p>}
     </div>
     <details className="power-after-work-rides">
      <summary>View ride efforts ({points.length})</summary>
      <ul>
       {points.map(point => <li key={pointKey(point)}>
        <Link to={ridePath(point)}>{point.ride}</Link>
        {' · '}{rideDate(point.date)}{when(point, half)} · {point.watts} W after {point.work.toLocaleString()} {unit}
       </li>)}
      </ul>
     </details>
    </> : <MissingData>{workAxis === 'kj_per_kg' && withoutWeight > 0
     ? `No weight is recorded for these ${label} efforts. Choose kJ to see them.`
     : `No ${label} efforts after 1,000 kJ in the last ${windowDays} days. Try the other effort length.`}</MissingData>}
    {retention && hasRetention && <RetentionLine series={series} seconds={seconds} label={label} retention={retention}/>}
   </> : <MissingData>No rides in the last {windowDays} days have 5 or 20 minutes of power after 1,000 kJ of work.</MissingData>}
  </section>
 );
}

function EffortPlot({points, label, unit, half, averages, selectedKey, onSelect}: {
 points: Point[]; label: string; unit: string; half: number; averages: ReturnType<typeof meanByLevel>;
 selectedKey: string | null; onSelect: (key: string) => void;
}) {
 const watts = points.map(point => point.watts);
 const low = Math.max(0, Math.floor((Math.min(...watts) - 15) / 25) * 25);
 const high = Math.ceil((Math.max(...watts) + 15) / 25) * 25;
 const y = (power: number) => 100 * (high - power) / (high - low);
 const powerX = (power: number) => 6 + 88 * (power - low) / (high - low);
 const maxWork = Math.ceil(Math.max(...points.map(point => point.work)) / 10) * 10 || 10;
 const levels = averages.map(level => level.kj);
 const singleLevel = levels.length === 1;
 const workX = (work: number) => levels.length
  ? 16 + 68 * ((levels.indexOf(work) + 0.5) / levels.length)
  : 6 + 88 * work / maxWork;
 const powerTicks = [low, Math.round((high + low) / 2), high];
 const workTicks = levels.length ? levels : [0, maxWork / 2, maxWork];
 const offsets = pointOffsets(points);

 return <div className="power-after-work-chart" role="group" aria-label={`${label} power by work already done`}>
  <p className="power-after-work-axis-name">
   {singleLevel ? `Efforts after ${levels[0].toLocaleString()} kJ` : `Best ${label} power (W)`}
  </p>
  <div className="power-after-work-plot">
   {!singleLevel && powerTicks.map(tick => (
    <div className="power-after-work-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true">
     <span>{tick}</span>
    </div>
   ))}
   {averages.map(level => (
    <span className="power-after-work-average" key={level.kj}
     style={{left: `${singleLevel ? powerX(level.watts) : workX(level.kj)}%`, top: `${singleLevel ? 50 : y(level.watts)}%`}}
     aria-hidden="true"/>
   ))}
   {points.map((point, index) => (
    <button type="button" key={pointKey(point)} className={`power-after-work-point${recencyClass(point)}`}
     aria-label={`${point.ride}, ${rideDate(point.date)}${when(point, half)}, ${point.watts} W after ${point.work.toLocaleString()} ${unit}`}
     aria-pressed={pointKey(point) === selectedKey}
     style={{
      left: singleLevel ? `${powerX(point.watts)}%` : `calc(${workX(point.work)}% + ${offsets[index]}px)`,
      top: singleLevel ? `calc(50% + ${offsets[index]}px)` : `${y(point.watts)}%`,
     }}
     onClick={() => onSelect(pointKey(point))}/>
   ))}
  </div>
  <div className="power-after-work-ticks" aria-hidden="true">
   {(singleLevel ? powerTicks : workTicks).map(tick => (
    <span key={tick} style={{left: `${singleLevel ? powerX(tick) : workX(tick)}%`}}>{tick.toLocaleString()}</span>
   ))}
  </div>
  <p className="power-after-work-axis-name power-after-work-x-name">
   {singleLevel ? `Best ${label} power (W)` : `Work already done in the ride (${unit})`}
  </p>
 </div>;
}

// Spread efforts at approximately the same power and work just enough to make overlapping dots visible.
function pointOffsets(points: Point[]) {
 const groups = points.map(point => `${Math.round(point.work)}-${Math.round(point.watts / 8)}`);
 const sizes = new Map<string, number>();
 const drawn = new Map<string, number>();
 for (const group of groups) sizes.set(group, (sizes.get(group) ?? 0) + 1);
 return groups.map(group => {
  const index = drawn.get(group) ?? 0;
  drawn.set(group, index + 1);
  const gaps = (sizes.get(group) ?? 1) - 1;
  return gaps ? (index - gaps / 2) * Math.min(11, 48 / gaps) : 0;
 });
}

// Each month's best effort after the work as a share of that month's fresh best, with a gap where rides are too few.
function RetentionLine({series, seconds, label, retention}: {
 series: RetentionMonth[]; seconds: number; label: string; retention: DurabilityRetention;
}) {
 const values = series.flatMap(month => month.pct === null ? [] : [month.pct]);
 const low = values.length ? Math.max(0, Math.floor((Math.min(...values) - 5) / 5) * 5) : 50;
 const high = values.length ? Math.min(100, Math.max(low + 10, Math.ceil((Math.max(...values) + 5) / 5) * 5)) : 100;
 const x = (index: number) => 100 * (index + 0.5) / series.length;
 const y = (pct: number) => 100 * (high - pct) / (high - low);
 // Lines join only months next to each other; a blank month breaks the line.
 const segments: {index: number; pct: number}[][] = [];
 series.forEach((month, index) => {
  if (month.pct === null) return;
  const last = segments[segments.length - 1];
  if (last && last[last.length - 1].index === index - 1) last.push({index, pct: month.pct});
  else segments.push([{index, pct: month.pct}]);
 });
 const kj = retention.kj.toLocaleString('en-US');
 const power = `${seconds / 60}-minute power`;

 return <div className="power-after-work-retention">
  <h4 id="retention-heading">{retentionFinding(series, seconds, retention.kj)}</h4>
  <p className="power-after-work-intro">
   Your best {power} after {kj} kJ each month, as a share of your best fresh {power} that month.
   Months with fewer than {countRides(retention.min_rides)} past {kj} kJ are left blank.
  </p>
  {values.length > 0 && <div className="power-after-work-chart" role="img" aria-labelledby="retention-heading">
   <p className="power-after-work-axis-name">% of fresh power</p>
   <div className="power-after-work-plot retention-plot">
    {[low, high].map(tick => (
     <div className="power-after-work-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true"><span>{tick}%</span></div>
    ))}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
     {segments.filter(segment => segment.length > 1).map(segment => (
      <polyline key={segment[0].index} points={segment.map(point => `${x(point.index)},${y(point.pct)}`).join(' ')}/>
     ))}
    </svg>
    {series.map((month, index) => month.pct !== null && (
     <span key={month.month} className="retention-point" style={{left: `${x(index)}%`, top: `${y(month.pct)}%`}} aria-hidden="true"/>
    ))}
   </div>
   <div className="power-after-work-ticks retention-ticks" aria-hidden="true">
    {series.map((month, index) => <span key={month.month} style={{left: `${x(index)}%`}}>{month.name.slice(0, 1)}</span>)}
   </div>
  </div>}
  <ol className="retention-months" aria-label={`${power} after ${kj} kJ by month`}>
   {series.map(month => <li key={month.month} className={month.pct === null ? 'is-blank' : undefined}>
    <span>{month.name} {month.month.slice(0, 4)}</span>
    <strong>{month.pct === null ? 'Blank' : `${month.pct}%`}</strong>
    <span>{month.pct !== null ? `${month.watts} of ${month.fresh} W · ` : ''}{countRides(month.rides)}</span>
   </li>)}
  </ol>
  <RuleNote confirmed={retention.confirmed}>
   <p>Each month takes your best {power} that started after {kj} kJ of work in a ride, and divides it by your best {power} from
    any ride that month. A month needs at least {countRides(retention.min_rides)} that went past {kj} kJ with a {label} effort,
    so one unusual ride can’t set the line.</p>
  </RuleNote>
 </div>;
}
