import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getIntervalExecution, type IntervalExecutionData, type IntervalExecutionRide} from '../api/performance';
import {intervalExecutionFinding, intervalLeftOutNotes} from '../utils/intervalExecution';
import {minutes} from '../utils/repeatability';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import SeasonChart, {rideDate} from './SeasonChart';
import './repeatability.css';

export interface IntervalExecutionState {data?: IntervalExecutionData; error: string; retry: () => void}

// The rider's time in target on key sessions over the season. A failed load leaves the rest of Lab.
export function useIntervalExecution(): IntervalExecutionState {
 const [data, setData] = useState<IntervalExecutionData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getIntervalExecution({signal: controller.signal})
   .then(result => {
    if (!Array.isArray(result?.rides) || !result.rules) throw new Error('The reply had no rides.');
    if (!controller.signal.aborted) setData(result);
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load interval execution.'); });
  return () => controller.abort();
 }, [attempt]);
 return {data, error, retry: () => setAttempt(value => value + 1)};
}

export const intervalExecutionTitle = (state: IntervalExecutionState) => state.data ? intervalExecutionFinding(state.data) : undefined;

const target = (ride: IntervalExecutionRide) => ride.metric === 'power' ? 'power' : 'heart rate';

// Time in target per key session as a dot over the season, with every session in a table that links to its ride.
export default function IntervalExecution({state}: {state: IntervalExecutionState}) {
 const id = useId();
 const {data, error, retry} = state;
 if (!data) {
  return error
   ? <div><p role="status">Couldn’t load interval execution. {error}</p>
    <button type="button" className="outline" onClick={retry}>Try again</button></div>
   : <p role="status">Loading interval execution…</p>;
 }
 const {rules} = data;
 const start = new Date(Date.parse(`${data.today}T00:00:00Z`) - rules.days * 86_400_000).toISOString().slice(0, 10);
 return <div className="repeatability">
  {data.rides.length === 0
   ? <MissingData>No key sessions in the last {rules.days} days have interval time in target. Match a ride to a structured workout and its intervals are checked when the ride is analysed.</MissingData>
   : <>
    <section aria-labelledby={`${id}-trend`}>
     <h5 id={`${id}-trend`}>Time in target per key session</h5>
     <SeasonChart label="Interval time in target (%)" unit="%" rides={data.rides} value={ride => ride.within_pct}
      start={start} end={data.today} describe={ride => `${ride.within_pct}% in ${target(ride)} target`}/>
    </section>
    <details className="repeatability-rides">
     <summary>View key sessions ({data.rides.length})</summary>
     <div className="repeatability-table-wrap">
      <table>
       <caption>Interval time against target per key session, newest first</caption>
       <thead><tr>
        <th scope="col">Ride</th><th scope="col">In target</th><th scope="col">Below</th><th scope="col">Above</th>
       </tr></thead>
       <tbody>
        {[...data.rides].reverse().map(ride => <tr key={ride.id}>
         <th scope="row"><Link to={`/activities/${ride.id}`}>{ride.name}</Link><span>{rideDate(ride.date)}, {ride.workout}</span></th>
         <td>{ride.within_pct}% of {minutes(ride.targeted_seconds)} min ({target(ride)})</td>
         <td>{minutes(ride.below_seconds)} min</td>
         <td>{minutes(ride.above_seconds)} min</td>
        </tr>)}
       </tbody>
      </table>
     </div>
    </details>
   </>}
  {intervalLeftOutNotes(data).map(note => <p className="repeatability-note" key={note}>{note}</p>)}
  <RuleNote confirmed={rules.confirmed}>
   <p>Each key session’s work steps are compared with their targets when its ride is analysed: power when the workout
    sets a power target, heart rate otherwise. A session counts once at least {rules.coverage_pct}% of its planned work
    time was recorded against a target.</p>
   <p>The headline compares the share of interval time in target over the last {rules.recent_days} days with the rest of
    the last {rules.days} days, weighting each session by its time against target. Key sessions are your plan’s hard
    sessions and your own workouts planned at {rules.own_hard_pct}% of FTP or harder.</p>
  </RuleNote>
 </div>;
}
