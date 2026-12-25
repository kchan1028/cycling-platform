import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getEnvironment, type EnvironmentCondition, type EnvironmentData, type EnvironmentMeasure} from '../api/performance';
import {
 CONDITIONS, conditionValue, environmentFinding, leftOutSummary, measureName, MEASURES, measureValue, patternBasis,
 patternFinding, roundRange,
} from '../utils/environment';
import {roomForSplit} from '../utils/fuelingFade';
import MissingData from './MissingData';
import RideScatter from './RideScatter';
import RuleNote from './RuleNote';
import {rideDate} from './SeasonChart';
import './fuelingFade.css';

export interface EnvironmentState {data?: EnvironmentData; error: string; retry: () => void}

// The rider's heat and altitude comparison. A failed load leaves the rest of Lab.
export function useEnvironment(): EnvironmentState {
 const [data, setData] = useState<EnvironmentData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getEnvironment({signal: controller.signal})
   .then(result => {
    if (!Array.isArray(result?.rides) || !result.patterns || !result.rules) throw new Error('The reply had no rides.');
    if (!controller.signal.aborted) setData(result);
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load the comparison.'); });
  return () => controller.abort();
 }, [attempt]);
 return {data, error, retry: () => setAttempt(value => value + 1)};
}

export const environmentTitle = (state: EnvironmentState) => state.data ? environmentFinding(state.data) : undefined;

const AXIS: Record<EnvironmentCondition, {step: number; title: string; heading: string}> = {
 temperature: {step: 5, title: 'Average temperature (°C)', heading: 'Temperature'},
 altitude: {step: 100, title: 'Average altitude (m)', heading: 'Altitude'},
};

// Lab's Environment card: power at the same heart rate, and Efficiency Factor on steady rides, against temperature and
// against altitude. Every point links to its ride; the table is the text alternative.
export default function EnvironmentComparison({state}: {state: EnvironmentState}) {
 const {data, error, retry} = state;
 if (!data) {
  return error
   ? <div><p role="status">Couldn’t load the heat and altitude comparison. {error}</p>
    <button type="button" className="outline" onClick={retry}>Try again</button></div>
   : <p role="status">Loading heat and altitude…</p>;
 }
 const {rules} = data;
 const leftOut = leftOutSummary(data);
 return <div className="fueling-fade">
  <p>{data.rides.length} of {data.considered} outdoor {data.considered === 1 ? 'ride' : 'rides'} in the last {rules.days} days can be compared.</p>
  <p className="fueling-fade-caveat"><strong>A pattern, not a cause.</strong> This compares your own rides. Warmer or higher
   rides may also fall when you were fitter, fresher or riding longer, so it can’t show that heat or altitude made the difference.</p>
  {data.rides.length === 0
   ? <MissingData>A ride counts once it has power, heart rate and a recorded temperature or altitude, with enough steady riding to compare.</MissingData>
   : <>
    {CONDITIONS.map(condition => <section className="fueling-fade-measure" key={condition} aria-label={AXIS[condition].heading}>
     <h5>{AXIS[condition].heading}</h5>
     {MEASURES.map(measure => <Comparison key={measure} data={data} condition={condition} measure={measure}/>)}
    </section>)}
    <details className="fueling-fade-details">
     <summary>View compared rides ({data.rides.length})</summary>
     <div className="fueling-fade-table">
      <table>
       <caption>Compared rides, newest first</caption>
       <thead><tr><th scope="col">Ride</th><th scope="col">Temperature</th><th scope="col">Altitude</th>
        <th scope="col">{measureName(data, 'watts')}</th><th scope="col">Efficiency Factor</th></tr></thead>
       <tbody>{[...data.rides].reverse().map(ride => <tr key={ride.id}>
        <td><Link to={`/activities/${ride.id}`}>{ride.name}</Link><span>{rideDate(ride.date)}</span></td>
        <td>{ride.temperature === null ? 'Not recorded' : conditionValue('temperature', ride.temperature)}</td>
        <td>{ride.altitude === null ? 'Not recorded' : conditionValue('altitude', ride.altitude)}</td>
        <td>{ride.watts === null ? 'Not available' : measureValue('watts', ride.watts)}</td>
        <td>{ride.efficiency === null ? 'Not a steady ride' : measureValue('efficiency', ride.efficiency)}</td>
       </tr>)}</tbody>
      </table>
     </div>
    </details>
   </>}
  {leftOut && <p className="fueling-fade-missing">{leftOut}</p>}
  <RuleNote confirmed={rules.confirmed}>
   <p>Temperature and altitude are averages over each ride’s riding time, from your device. Indoor rides are left out: virtual
    altitude isn’t real, and a room with a fan isn’t comparable with the road.</p>
   <p>Power is each ride’s average at {data.band ? `${data.band.low} to ${data.band.high} bpm, the heart rates most of your rides spend time at` : 'the heart rates most of your rides spend time at'},
    from its steady minutes only, so an uneven ride can count. A ride needs {rules.min_minutes} such minutes. Efficiency Factor
    (normalized power ÷ average heart rate) uses whole rides, so only steady endurance rides count.</p>
   <p>Rides are split where they divide most evenly, with at least {rules.per_side} on each side and the two sides averaging at
    least {conditionValue('temperature', rules.temperature_gap)} or {conditionValue('altitude', rules.altitude_gap)} apart. A difference under {rules.change_pct}% is called about the same.</p>
  </RuleNote>
 </div>;
}

function Comparison({data, condition, measure}: {data: EnvironmentData; condition: EnvironmentCondition; measure: EnvironmentMeasure}) {
 const pattern = data.patterns[condition][measure];
 const points = data.rides.flatMap(ride => {
  const x = ride[condition];
  const y = ride[measure];
  return x === null || y === null ? [] : [{id: ride.id, x, y,
   label: `${ride.name}, ${rideDate(ride.date)}: ${conditionValue(condition, x)}, ${measureValue(measure, y)}`}];
 });
 const split = 'split' in pattern ? pattern.split : undefined;
 const {step, title} = AXIS[condition];
 return <div>
  <p><strong>{patternFinding(data, condition, measure)}</strong><br/>{patternBasis(data, condition, measure)}</p>
  {points.length > 0 && <RideScatter points={points}
   label={`${measureName(data, measure)} against average ${condition}, one link per ride`}
   x={{...roomForSplit(roundRange(points.map(point => point.x), step), split, step), title, tick: tick => tick.toLocaleString('en-US')}}
   y={{...roundRange(points.map(point => point.y), measure === 'watts' ? 20 : 0.1),
    title: measure === 'watts' ? 'Watts' : 'Efficiency Factor', tick: tick => measure === 'watts' ? String(tick) : tick.toFixed(1)}}
   split={split === undefined ? undefined : {at: split, label: conditionValue(condition, split)}}/>}
 </div>;
}
