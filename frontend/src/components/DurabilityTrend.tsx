import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import type {DurabilityTrend as Trend} from '../types/types';
import {durabilityTrendFinding, meanByLevel, trendPoints, type WorkAxis} from '../utils/durabilityTrend';
import MissingData from './MissingData';

const DURATIONS = [{seconds: 300, label: '5 min'}, {seconds: 1200, label: '20 min'}];
const WIDTH = 600;
const HEIGHT = 240;
const PAD = {left: 48, right: 16, top: 12, bottom: 36};

// Each ride's 5 or 20-minute power after 1,000, 2,000 and 3,000 kJ of work, against that work
// (or kJ/kg from the rider's weight on the ride's date). Every point links to its ride.
export default function DurabilityTrend({trend, windowDays}: {trend: Trend; windowDays: number}) {
 const [seconds, setSeconds] = useState(300);
 const [axis, setAxis] = useState<WorkAxis>('kj');
 const label = DURATIONS.find(duration => duration.seconds === seconds)!.label;
 const hasWeight = trend.points.some(point => point.kj_per_kg !== null);
 const workAxis: WorkAxis = hasWeight ? axis : 'kj';
 const points = trendPoints(trend.points, seconds, workAxis);
 const withoutWeight = trend.points.filter(point => point.seconds === seconds && point.kj_per_kg === null).length;
 const unit = workAxis === 'kj' ? 'kJ' : 'kJ/kg';
 const plottedRides = new Set(points.map(point => point.ride_id)).size;

 // The heading describes only what the chart plots: kJ/kg leaves out efforts without a weight for their date.
 const finding = points.length === 0 && withoutWeight > 0
  ? `No weight is recorded for your ${label} efforts' dates`
  : durabilityTrendFinding(points, seconds, label);
 const heading = <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>{finding}</h4>;
 if (trend.rides === 0) {
  return <>{heading}<MissingData>No rides in the last {windowDays} days have 5 or 20 minutes of power after 1,000 kJ of work.</MissingData></>;
 }

 const maxWork = Math.max(...points.map(point => point.work), workAxis === 'kj' ? 3000 : 1);
 const watts = points.map(point => point.watts);
 const low = Math.max(0, Math.floor((Math.min(...watts, 9999) - 20) / 50) * 50);
 const high = Math.ceil((Math.max(...watts, 0) + 20) / 50) * 50;
 const x = (work: number) => PAD.left + (work / (maxWork * 1.08)) * (WIDTH - PAD.left - PAD.right);
 const y = (value: number) => HEIGHT - PAD.bottom - ((value - low) / Math.max(high - low, 1)) * (HEIGHT - PAD.top - PAD.bottom);
 const xTicks = workAxis === 'kj' ? [1000, 2000, 3000] : niceTicks(maxWork);
 const yTicks = [low, Math.round((low + high) / 2), high];
 // Points with the same work and watts sit side by side, so each ride's link can be clicked.
 const spread = sideBySide(points.map(point => `${point.work}|${point.watts}`));
 const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});

 return <>
  {heading}
  <div role="group" aria-label="Chart options" style={{display:'flex', flexWrap:'wrap', gap:'8px', marginBottom:'10px'}}>
   {DURATIONS.map(duration => <button key={duration.seconds} type="button" aria-pressed={seconds === duration.seconds}
    className="secondary" onClick={() => setSeconds(duration.seconds)}>{duration.label}</button>)}
   {hasWeight && (['kj', 'kj_per_kg'] as const).map(option => <button key={option} type="button" aria-pressed={workAxis === option}
    className="secondary" onClick={() => setAxis(option)}>{option === 'kj' ? 'kJ' : 'kJ/kg'}</button>)}
  </div>
  {points.length === 0 ? <MissingData>{withoutWeight > 0
   ? `No weight is recorded for the dates of the ${withoutWeight} ${label} ${withoutWeight === 1 ? 'effort' : 'efforts'}. Choose kJ to see ${withoutWeight === 1 ? 'it' : 'them'}.`
   : `No ${label} efforts after 1,000 kJ in the last ${windowDays} days.`}</MissingData> :
  <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img"
   aria-label={`${label} power against work done before it, ${points.length} efforts from the last ${windowDays} days`}
   style={{display:'block', maxWidth:'100%', height:'auto'}}>
   {yTicks.map(tick => <g key={tick}>
    <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} stroke="#202837"/>
    <text x={PAD.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="12" fill="#828d9d">{tick} W</text>
   </g>)}
   {xTicks.map(tick => <text key={tick} x={x(tick)} y={HEIGHT - PAD.bottom + 18} textAnchor="middle" fontSize="12" fill="#828d9d">
    {tick.toLocaleString()}</text>)}
   <text x={(WIDTH + PAD.left) / 2} y={HEIGHT - 4} textAnchor="middle" fontSize="12" fill="#828d9d">Work done before the effort ({unit})</text>
   {workAxis === 'kj' && meanByLevel(points, seconds).map(level => <line key={level.kj}
    x1={x(level.kj) - 22} x2={x(level.kj) + 22} y1={y(level.watts)} y2={y(level.watts)} stroke="#f5f7fb" strokeWidth="2"/>)}
   {points.map((point, index) => <Link key={`${point.ride_id}-${point.kj}`} to={`/activities/${point.ride_id}`}
    aria-label={`${point.ride}, ${date(point.date)}: ${point.watts} W after ${point.work.toLocaleString()} ${unit}`}>
    <circle cx={x(point.work) + spread[index]} cy={y(point.watts)} r="6" fill="#9cff78" fillOpacity="0.55" stroke="#9cff78"/>
   </Link>)}
  </svg>}
  {workAxis === 'kj' && points.length > 0 && <p style={{fontSize:'12px', color:'#828d9d', margin:'6px 0 0'}}>White bars mark the average at each amount of work.</p>}
  {workAxis === 'kj_per_kg' && withoutWeight > 0 && points.length > 0 && <p style={{fontSize:'12px', color:'#828d9d', margin:'6px 0 0'}}>
   {withoutWeight} {withoutWeight === 1 ? 'effort is' : 'efforts are'} left out: no weight is recorded for that ride’s date.</p>}
  {points.length > 0 && <details style={{fontSize:'12px', color:'#9eacbd', marginTop:'8px'}}>
   <summary>Rides behind these points</summary>
   <ul style={{margin:'6px 0 0', paddingLeft:'18px'}}>
    {points.map(point => <li key={`${point.ride_id}-${point.kj}`}>
     <Link to={`/activities/${point.ride_id}`} className="training-analysis-link">{point.ride}</Link>, {date(point.date)}: {point.watts} W after {point.work.toLocaleString()} {unit}
    </li>)}
   </ul>
  </details>}
  {plottedRides > 0 && <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>From {plottedRides} {plottedRides === 1 ? 'ride' : 'rides'} in the last {windowDays} days with {label} of power after 1,000 kJ.</p>}
 </>;
}

function sideBySide(keys: string[]) {
 const totals = new Map<string, number>();
 keys.forEach(key => totals.set(key, (totals.get(key) ?? 0) + 1));
 const seen = new Map<string, number>();
 return keys.map(key => {
  const place = seen.get(key) ?? 0;
  seen.set(key, place + 1);
  return (place - ((totals.get(key) ?? 1) - 1) / 2) * 13;   // just over one circle's width apart
 });
}

function niceTicks(max: number) {
 const step = max > 40 ? 20 : max > 20 ? 10 : 5;
 return Array.from({length: Math.floor(max / step)}, (_, index) => (index + 1) * step);
}
