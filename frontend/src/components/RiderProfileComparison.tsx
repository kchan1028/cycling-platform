import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getRiderProfile, type RiderProfileData, type RiderProfileSeries} from '../api/performance';
import type {CyclingRideType} from '../api/trends';
import RuleNote from './RuleNote';
import {axisDetail, axisReason, axisValue, radarShares, seriesLabel, SERIES_STYLE, untypedLine, weakestLine} from '../utils/riderProfile';
import {RACE_TYPES, type RaceType} from '../utils/raceTypes';
import './riderProfile.css';
import {STRAVA_ENABLED} from '../features';

// The chart's geometry: five axes around a centre, each running 0 to RADIUS.
const CENTRE_X = 170, CENTRE_Y = 145, RADIUS = 100, RINGS = [0.25, 0.5, 0.75, 1];
const point = (index: number, count: number, share: number) => {
 const angle = -Math.PI / 2 + 2 * Math.PI * index / count;
 return {x: CENTRE_X + Math.cos(angle) * RADIUS * share, y: CENTRE_Y + Math.sin(angle) * RADIUS * share};
};

// Lab's race demands card: the rider's five-axis profile against earlier periods and their races, or a coached
// athlete's (read-only) with athleteId. Every value is also in the table, which is the chart's text alternative.
// onLoaded gets the reply, or undefined when a load fails, so the parent's heading never outlives the data.
export default function RiderProfileComparison({athleteId, onLoaded}: {athleteId?: number; onLoaded?: (data?: RiderProfileData) => void}) {
 const id = useId();
 const [raceType, setRaceType] = useState<RaceType | 'all'>('all');
 const [rideType, setRideType] = useState<CyclingRideType>('all');
 const [data, setData] = useState<RiderProfileData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  const controller = new AbortController();
  setError('');
  getRiderProfile({raceType, rideType, athleteId, signal: controller.signal})
   .then(result => {
    if (!Array.isArray(result?.series) || !result.series.length) throw new Error('The reply had no profile.');
    if (!controller.signal.aborted) { setData(result); onLoaded?.(result); }
   })
   .catch(err => {
    if (controller.signal.aborted) return;
    // Earlier data is dropped: a refusal (consent withdrawn, link ended) must not leave it on screen.
    setData(undefined); onLoaded?.(undefined);
    setError(err.message || 'Could not load the rider profile.');
   });
  return () => controller.abort();
  // onLoaded is a callback from the parent; reloading on its identity would refetch every render.
 }, [raceType, rideType, athleteId, attempt]);

 if (!data) return error
  ? <div><p role="status">Couldn’t load the rider profile. {error}</p>
   <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button></div>
  : <p role="status">Loading the rider profile…</p>;

 const ridePath = (rideId: number) => athleteId === undefined ? `/activities/${rideId}` : `/coaching/${athleteId}/rides/${rideId}`;
 const coached = athleteId !== undefined;
 const names = data.series.map(series => seriesLabel(series, data, coached));
 const untyped = untypedLine(data, coached);
 return <div className="rider-profile">
  <p className="rider-profile-weakest">{weakestLine(data, coached)}</p>
  <div className="rider-profile-filters">
   <label className="rider-profile-race">Race type
    <select value={raceType} onChange={event => setRaceType(event.target.value as RaceType | 'all')}>
     <option value="all">All race types</option>
     {RACE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
    </select>
   </label>
   <label className="rider-profile-race">Indoor or outdoor
    <select value={rideType} onChange={event => setRideType(event.target.value as CyclingRideType)}>
     <option value="all">Both</option>
     <option value="indoor">Indoor</option>
     <option value="outdoor">Outdoor</option>
    </select>
   </label>
  </div>
  {untyped && <p className="rider-profile-untyped">{untyped}</p>}
  <Radar data={data} names={names} captionId={`${id}-caption`}/>
  <ul className="rider-profile-legend" aria-label="Chart key">
   {data.series.map((series, index) => <li key={series.key}><Swatch series={series}/>{names[index]}</li>)}
  </ul>
  <div className="rider-profile-table" role="region" aria-labelledby={`${id}-table`} tabIndex={0}>
   <table>
    <caption id={`${id}-table`}>Every value on the chart</caption>
    <thead><tr><th scope="col">Axis</th>{names.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
    <tbody>
     {data.series[0].axes.map((axis, row) => <tr key={axis.axis}>
      <th scope="row">{axis.label}<small>{axis.tests}</small>
       {data.weakest.judged && data.weakest.axis === axis.axis && <em> Weakest</em>}</th>
      {data.series.map(series => {
       const cell = series.axes[row];
       const value = axisValue(cell);
       return <td key={series.key}>{value === null ? <span className="rider-profile-missing">{axisReason(cell, series, data, coached)}</span> : <>
        <strong>{value}</strong>
        <small>{axisDetail(cell)}{cell.ride_id !== undefined && <> · <Link to={ridePath(cell.ride_id)}>{cell.ride || 'Cycling ride'}</Link></>}</small>
       </>}</td>;
      })}
     </tr>)}
    </tbody>
   </table>
  </div>
  <RuleNote confirmed={data.rule_confirmed}>
   <p>Each axis is the best saved effort in the period: 5 s, 1, 5 and 20-minute power in W/kg from the weight in force
    on that effort’s day, and durability, the best 20 minutes after {data.durability_kj.toLocaleString('en')} kJ of work
    as a share of the best fresh 20 minutes in the same rides, from rides that saved both.</p>
   <p>Races are rides marked as a race, {STRAVA_ENABLED && 'on Strava or '}on the ride page, filtered by the race type set on each ride. On the chart each power axis runs from 0 to the highest value on it,
    and durability from 0 to 100%.</p>
   <p>The weakest axis uses the power profile’s rule: over the last {data.window_days} days, each of 5 s, 1, 5 and
    20 minutes is compared with {coached ? 'their' : 'your'} own average across them, and one {data.margin_pct}% or more below it is a limiter.
    The lowest limiter is named. Durability isn’t part of that rule.</p>
  </RuleNote>
 </div>;
}

function Marker({series, x, y}: {series: RiderProfileSeries; x: number; y: number}) {
 const {color, marker} = SERIES_STYLE[series.key];
 if (marker === 'circle') return <circle cx={x} cy={y} r={4} fill={color}/>;
 if (marker === 'square') return <rect x={x - 3.5} y={y - 3.5} width={7} height={7} fill={color}/>;
 if (marker === 'triangle') return <path d={`M${x} ${y - 5}L${x + 4.5} ${y + 3.5}L${x - 4.5} ${y + 3.5}Z`} fill={color}/>;
 return <path d={`M${x} ${y - 5}L${x + 5} ${y}L${x} ${y + 5}L${x - 5} ${y}Z`} fill={color}/>;
}

function Swatch({series}: {series: RiderProfileSeries}) {
 const {color, dash} = SERIES_STYLE[series.key];
 return <svg width="34" height="12" viewBox="0 0 34 12" aria-hidden="true">
  <line x1="1" y1="6" x2="33" y2="6" stroke={color} strokeWidth="2.5" strokeDasharray={dash}/>
  <Marker series={series} x={17} y={6}/>
 </svg>;
}

function Radar({data, names, captionId}: {data: RiderProfileData; names: string[]; captionId: string}) {
 const axes = data.series[0].axes;
 const count = axes.length;
 const shares = radarShares(data);
 const ring = (share: number) => axes.map((_, index) => point(index, count, share)).map(({x, y}) => `${x},${y}`).join(' ');
 return <figure className="rider-profile-chart">
  <svg viewBox="0 0 340 290" role="img" aria-labelledby={captionId}>
   {RINGS.map(share => <polygon key={share} points={ring(share)} fill="none" stroke="#252e3e"/>)}
   {axes.map((axis, index) => {
    const end = point(index, count, 1), label = point(index, count, 1.22);
    return <g key={axis.axis}>
     <line x1={CENTRE_X} y1={CENTRE_Y} x2={end.x} y2={end.y} stroke="#252e3e"/>
     <text x={label.x} y={label.y} textAnchor="middle" dominantBaseline="middle" fill="#c7cedb" fontSize="12">{axis.label}</text>
    </g>;
   })}
   {data.series.map((series, seriesIndex) => {
    const {color, dash} = SERIES_STYLE[series.key];
    const points = shares[seriesIndex].map((share, index) => share === null ? null : point(index, count, share));
    // Only neighbouring axes that both have a value are joined, so an empty axis leaves a gap.
    const path = points.map((from, index) => {
     const to = points[(index + 1) % count];
     return from && to && count > 1 ? `M${from.x} ${from.y}L${to.x} ${to.y}` : '';
    }).join('');
    return <g key={series.key}>
     {path && <path className="rider-profile-line" d={path} fill="none" stroke={color} strokeWidth="2" strokeDasharray={dash}/>}
     {points.map((at, index) => at && <Marker key={index} series={series} x={at.x} y={at.y}/>)}
    </g>;
   })}
  </svg>
  <figcaption id={captionId}>Five-axis chart of {names.join(', ')}. The table below lists every value.</figcaption>
 </figure>;
}
