import {useEffect, useId, useState} from 'react';
import {getPedalQuadrants, type CyclingRideType} from '../api/trends';
import {
 isPedalQuadrants, pedallingTime, QUADRANT, quadrantChart, quadrantFinding, quadrantLeftOut, quadrantNeeds, thresholdCurve, withoutSensors,
 type PedalQuadrants as Data, type QuadrantKey, type ShownQuadrants,
} from '../utils/pedalQuadrants';
import ChartHeading from './ChartHeading';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './pedalQuadrants.css';

const WIDTH = 420;
const HEIGHT = 300;
const PAD = {left: 36, right: 12, top: 22, bottom: 40};
const WEEKS = [4, 8, 12];

function Chart({data, id}: {data: ShownQuadrants; id: string}) {
 const {cells, most, cadence, torque} = quadrantChart(data);
 const right = WIDTH - PAD.right;
 const bottom = HEIGHT - PAD.bottom;
 const x = (rpm: number) => PAD.left + (rpm - cadence.low) / (cadence.high - cadence.low) * (right - PAD.left);
 const y = (newtonMetres: number) => bottom - newtonMetres / torque.high * (bottom - PAD.top);
 const lineX = x(data.usual_cadence);
 const lineY = y(data.threshold_torque);
 const curve = thresholdCurve(data.ftp, cadence.low, cadence.high)
  .map(([rpm, newtonMetres], index) => `${index ? 'L' : 'M'}${x(rpm).toFixed(1)} ${y(newtonMetres).toFixed(1)}`).join('');
 const share = (key: QuadrantKey) => `${data.quadrants.find(quadrant => quadrant.key === key)!.pct}%`;
 const corners: [QuadrantKey, number, number, 'start' | 'end'][] = [
  ['high_torque_low_cadence', PAD.left + 6, PAD.top + 16, 'start'], ['high_torque_high_cadence', right - 6, PAD.top + 16, 'end'],
  ['low_torque_low_cadence', PAD.left + 6, bottom - 8, 'start'], ['low_torque_high_cadence', right - 6, bottom - 8, 'end'],
 ];
 return <svg className="pedal-quadrants-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
  aria-label={`Pedalling time by torque and cadence, split at ${data.threshold_torque} newton metres and ${data.usual_cadence} rpm. ${
   data.quadrants.map(({key, pct}) => `${QUADRANT[key].name}: ${pct}%`).join('. ')}.`}>
  <defs><clipPath id={`${id}-plot`}><rect x={PAD.left} y={PAD.top} width={right - PAD.left} height={bottom - PAD.top}/></clipPath></defs>
  <rect x={PAD.left} y={PAD.top} width={right - PAD.left} height={bottom - PAD.top} fill="#0d131d"/>
  {/* The square root keeps cells with little time visible beside the busiest one. */}
  {cells.map(([rpm, newtonMetres, seconds]) => <rect key={`${rpm}-${newtonMetres}`} x={x(rpm)} y={y(newtonMetres + data.torque_step)}
   width={Math.max(x(rpm + data.cadence_step) - x(rpm) - 0.6, 0.5)} height={Math.max(y(newtonMetres) - y(newtonMetres + data.torque_step) - 0.6, 0.5)}
   fill="#8ecbff" opacity={0.12 + 0.88 * Math.sqrt(seconds / most)}>
   <title>{`${rpm}–${rpm + data.cadence_step} rpm, ${newtonMetres}–${newtonMetres + data.torque_step} N·m: ${pedallingTime(seconds)}`}</title>
  </rect>)}
  <path d={curve} clipPath={`url(#${id}-plot)`} fill="none" stroke="#ffca80" strokeWidth="1.6" strokeDasharray="5 4"/>
  <line x1={lineX} x2={lineX} y1={PAD.top} y2={bottom} stroke="#f5f7fb" strokeWidth="1.2"/>
  <line x1={PAD.left} x2={right} y1={lineY} y2={lineY} stroke="#f5f7fb" strokeWidth="1.2"/>
  {corners.map(([key, cx, cy, anchor]) => <text key={key} x={cx} y={cy} textAnchor={anchor} className="pedal-quadrants-share">{share(key)}</text>)}
  <text x={PAD.left} y={14} className="pedal-quadrants-axis">Torque (N·m)</text>
  {[0, torque.high].map(tick => <text key={tick} x={PAD.left - 5} y={y(tick) + 4} textAnchor="end" className="pedal-quadrants-axis">{tick}</text>)}
  <text x={PAD.left - 5} y={lineY + 4} textAnchor="end" className="pedal-quadrants-axis">{Math.round(data.threshold_torque)}</text>
  <text x={PAD.left} y={bottom + 15} className="pedal-quadrants-axis">{cadence.low}</text>
  <text x={lineX} y={bottom + 15} textAnchor="middle" className="pedal-quadrants-axis">{data.usual_cadence}</text>
  <text x={right} y={bottom + 15} textAnchor="end" className="pedal-quadrants-axis">{cadence.high}</text>
  <text x={(PAD.left + right) / 2} y={HEIGHT - 6} textAnchor="middle" className="pedal-quadrants-axis">Cadence (rpm)</text>
 </svg>;
}

// How power was produced: pedalling time by torque and cadence, for one ride (activityId) or the last few weeks. The
// table under the chart carries every share as text.
export default function PedalQuadrants({athleteId, activityId, rideType = 'all'}: {
 athleteId?: string; activityId?: string; rideType?: CyclingRideType;
}) {
 const id = useId();
 const [weeks, setWeeks] = useState(WEEKS[0]);
 const [data, setData] = useState<Data | null>(null);
 const [failed, setFailed] = useState(false);
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  const controller = new AbortController();
  setData(null);
  setFailed(false);
  getPedalQuadrants({athleteId, activityId, weeks, rideType, signal: controller.signal}).then(result => {
   if (controller.signal.aborted) return;
   if (!isPedalQuadrants(result)) throw new Error('Unexpected response');
   setData(result);
  }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
  return () => controller.abort();
 }, [athleteId, activityId, weeks, rideType, attempt]);

 // A ride's page may have nothing to show here, so it waits quietly.
 if (activityId && !failed && (!data || withoutSensors(data))) return null;
 const heading = `${id}-title`;
 const leftOut = activityId || !data ? '' : quadrantLeftOut(data);
 // One layout for every state, so the period menu stays in place and keeps keyboard focus while it loads.
 return <section className={`${activityId ? 'ride-analysis-panel' : 'training-analysis-panel'} pedal-quadrants`} aria-labelledby={heading}
  aria-busy={!data && !failed}>
  <ChartHeading id={heading} kind="Torque and cadence"
   finding={failed ? 'Couldn’t load this chart' : data ? quadrantFinding(data, Boolean(athleteId)) : 'Loading torque and cadence…'}/>
  <p>How the power was made: pushing harder (torque) or pedalling faster (cadence). It describes the riding, and doesn’t show what limits it.</p>
  {!activityId && <label className="pedal-quadrants-pick">Period
   <select value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
    {WEEKS.map(choice => <option key={choice} value={choice}>Last {choice} weeks</option>)}
   </select>
  </label>}
  {failed && <>
   <p role="status">Torque and cadence isn’t available right now.</p>
   <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Reload torque and cadence</button>
  </>}
  {data && <Details data={data} id={id} isCoach={Boolean(athleteId)} oneRide={Boolean(activityId)}/>}
  {leftOut && <p className="pedal-quadrants-key">{leftOut}</p>}
  {data && <Working data={data} oneRide={Boolean(activityId)}/>}
 </section>;
}

function Details({data, id, isCoach, oneRide}: {data: Data; id: string; isCoach: boolean; oneRide: boolean}) {
 return data.status === 'shown' ? <>
   <Chart data={data} id={id}/>
   <p className="pedal-quadrants-key">Brighter means more time. The lines cross at {data.ftp} W ridden at {data.usual_cadence} rpm, the usual
    cadence; the dashed curve is {data.ftp} W at every cadence.</p>
   <div className="pedal-quadrants-scroll">
    <table>
     <caption>{pedallingTime(data.seconds)} of pedalling{oneRide ? '' : ` over ${data.rides} ${data.rides === 1 ? 'ride' : 'rides'}`}</caption>
     <thead><tr><th scope="col">Pedalling</th><th scope="col">Share</th><th scope="col">Time</th></tr></thead>
     <tbody>{data.quadrants.map(({key, pct, seconds}) => <tr key={key}>
      <th scope="row">{QUADRANT[key].name}<span>{QUADRANT[key].typical}</span></th>
      <td>{pct}%</td><td>{pedallingTime(seconds)}</td>
     </tr>)}</tbody>
    </table>
   </div>
  </> : <MissingData>{quadrantNeeds(data, isCoach)}</MissingData>;
}

function Working({data, oneRide}: {data: Data; oneRide: boolean}) {
 return <RuleNote confirmed={data.rules.confirmed}>
   <p>Torque is power divided by pedalling speed. Coasting doesn’t count. The usual cadence is the middle value, by time, of all
    pedalling in the {data.rules.cadence_days} days up to {oneRide ? 'this ride' : 'today'}, from at least {data.rules.cadence_min_rides} rides
    with power and cadence. Threshold power is the FTP confirmed for {oneRide ? 'the ride’s day' : 'today'}.</p>
   <p>The chart leaves out squares with under 0.05% of the time; the shares count all of it.</p>
  </RuleNote>;
}
