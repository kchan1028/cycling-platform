import {useState} from 'react';
import {Link} from 'react-router-dom';
import type {DurabilityTrend as Trend} from '../types/types';
import {durabilityTrendFinding, meanByLevel, trendPoints, type WorkAxis} from '../utils/durabilityTrend';
import MissingData from './MissingData';
import './durabilityTrend.css';

const DURATIONS = [{seconds: 300, label: '5 min'}, {seconds: 1200, label: '20 min'}];
const WORK_AXES = [{value: 'kj', label: 'kJ'}, {value: 'kj_per_kg', label: 'kJ/kg'}] as const;

type Point = ReturnType<typeof trendPoints>[number];

const pointKey = (point: Point) => `${point.ride_id}-${point.kj}`;
const ridePath = (point: Point) => `/activities/${point.ride_id}`;
const rideDate = (iso: string) => new Date(`${iso}T12:00:00`)
 .toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const countRides = (count: number) => `${count} ${count === 1 ? 'ride' : 'rides'}`;

export default function DurabilityTrend({trend, windowDays}: {trend: Trend; windowDays: number}) {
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

 return (
  <section className={`power-after-work${averages.length === 1 ? ' is-single-level' : ''}`} aria-labelledby="power-after-work-heading">
   <h3 id="power-after-work-heading">Power after work</h3>
   {trend.rides > 0 ? <>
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
    {points.length > 0 ? <>
     <p className="power-after-work-finding">
      <strong>{workAxis === 'kj' ? durabilityTrendFinding(points, seconds, label) : `Your best ${label} efforts after work relative to body weight`}</strong>
      <span>{countRides(plottedRides)} in the last {windowDays} days</span>
     </p>
     <ul className="power-after-work-legend" aria-label="Chart legend">
      <li><span className="power-after-work-key-dot" aria-hidden="true"/> Ride effort</li>
      {averages.length > 0 && <li><span className="power-after-work-key-average" aria-hidden="true"/> Average at that work level</li>}
     </ul>
     <EffortPlot points={points} label={label} unit={unit} averages={averages} selectedKey={selectedKey}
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
       <div><strong>{selected.ride}</strong><span>{rideDate(selected.date)} · {selected.watts} W after {selected.work.toLocaleString()} {unit}</span></div>
       <Link to={ridePath(selected)}>Open ride</Link>
      </> : <p>Select a dot to see the ride and its power.</p>}
     </div>
     <details className="power-after-work-rides">
      <summary>View ride efforts ({points.length})</summary>
      <ul>
       {points.map(point => <li key={pointKey(point)}>
        <Link to={ridePath(point)}>{point.ride}</Link>
        {' · '}{rideDate(point.date)} · {point.watts} W after {point.work.toLocaleString()} {unit}
       </li>)}
      </ul>
     </details>
    </> : <MissingData>{workAxis === 'kj_per_kg' && withoutWeight > 0
     ? `No weight is recorded for these ${label} efforts. Choose kJ to see them.`
     : `No ${label} efforts after 1,000 kJ in the last ${windowDays} days. Try the other effort length.`}</MissingData>}
   </> : <MissingData>No rides in the last {windowDays} days have 5 or 20 minutes of power after 1,000 kJ of work.</MissingData>}
  </section>
 );
}

function EffortPlot({points, label, unit, averages, selectedKey, onSelect}: {
 points: Point[]; label: string; unit: string; averages: ReturnType<typeof meanByLevel>;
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
    <button type="button" key={pointKey(point)} className="power-after-work-point"
     aria-label={`${point.ride}, ${rideDate(point.date)}, ${point.watts} W after ${point.work.toLocaleString()} ${unit}`}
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
