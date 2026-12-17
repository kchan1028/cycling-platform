import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getRepeatability, type RepeatabilityData, type RepeatabilityRide} from '../api/performance';
import {daysBetween, effortsFinding, fadeFinding, leftOutNotes, minutes, thresholdFinding} from '../utils/repeatability';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './repeatability.css';

export interface RepeatabilityState {data?: RepeatabilityData; error: string; retry: () => void}

// The rider's own repeatability, or a coached athlete's with athleteId. A failed load leaves the rest of the page.
export function useRepeatability(athleteId?: number): RepeatabilityState {
 const [data, setData] = useState<RepeatabilityData>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getRepeatability({athleteId, signal: controller.signal})
   .then(result => {
    if (!Array.isArray(result?.rides) || !result.rules) throw new Error('The reply had no rides.');
    if (!controller.signal.aborted) setData(result);
   })
   .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load repeatability.'); });
  return () => controller.abort();
 }, [athleteId, attempt]);
 return {data, error, retry: () => setAttempt(value => value + 1)};
}

export const repeatabilityTitle = (state: RepeatabilityState) => state.data ? effortsFinding(state.data) : undefined;

const rideDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const monthLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

// Hard efforts and fade per ride, and the longest stretch at threshold, each charted over the season with
// every ride in a table. athleteId points ride links to the coach's view of the ride.
export default function Repeatability({state, athleteId}: {state: RepeatabilityState; athleteId?: number}) {
 const id = useId();
 const their = athleteId === undefined ? 'your' : 'their';
 const {data, error, retry} = state;
 if (!data) {
  return error
   ? <div><p role="status">Couldn’t load repeatability. {error}</p>
    <button type="button" className="outline" onClick={retry}>Try again</button></div>
   : <p role="status">Loading repeatability…</p>;
 }
 const ridePath = (rideId: number) => athleteId === undefined ? `/activities/${rideId}` : `/coaching/${athleteId}/rides/${rideId}`;
 const {rules} = data;
 const start = new Date(Date.parse(`${data.today}T00:00:00Z`) - rules.days * 86_400_000).toISOString().slice(0, 10);
 const notes = leftOutNotes(data);
 const counted = data.rides.filter(ride => ride.hard_efforts !== null);
 const fades = data.rides.filter(ride => ride.fade_pct !== null);
 const stretches = data.rides.filter(ride => ride.tte_seconds !== null);
 const latestCp = data.rides.at(-1)?.cp_watts;
 const shown = data.rides.filter(ride => ride.hard_efforts !== null || ride.tte_seconds !== null);
 return <div className="repeatability">
  {!data.rides.length && <MissingData>No rides with power in the last {rules.days} days have been checked. Ride with a power meter, then import from Strava or a FIT file.</MissingData>}
  {data.rides.length > 0 && <>
   <section aria-labelledby={`${id}-efforts`}>
    <h5 id={`${id}-efforts`}>{fadeFinding(data)}</h5>
    {counted.length > 0
     ? <SeasonChart label="Hard efforts per ride" unit="" rides={counted} value={ride => ride.hard_efforts!} start={start} end={data.today}
      describe={ride => `${ride.hard_efforts} hard efforts`}/>
     : <MissingData>No ride in the last {rules.days} days had a critical power estimate for its date, so hard efforts weren’t counted. A critical power test or a few hard efforts from 3 to 20 minutes give one.</MissingData>}
    {fades.length > 0 && <SeasonChart label={`Fade from first to ${ordinal(rules.fade_effort)} hard effort (%)`} unit="%" rides={fades}
     value={ride => ride.fade_pct!} start={start} end={data.today} describe={ride => `${ride.fade_pct}% fade`}/>}
   </section>
   <section aria-labelledby={`${id}-threshold`}>
    <h5 id={`${id}-threshold`}>{thresholdFinding(data)}</h5>
    {stretches.length > 0
     ? <SeasonChart label="Longest stretch at threshold (min)" unit=" min" rides={stretches} value={ride => minutes(ride.tte_seconds!)}
      start={start} end={data.today} describe={ride => `${minutes(ride.tte_seconds!)} min at ${ride.threshold_watts} W or more`}/>
     : <MissingData>{data.rides.some(ride => ride.threshold_watts !== null)
      ? `No ride in the last ${rules.days} days held ${rules.tte_share_pct}% of its threshold (the FTP for that day, or critical power without one) for ${rules.tte_min_minutes} minutes or more.`
      : `No ride in the last ${rules.days} days had an FTP or critical power for its date, so time at threshold wasn’t measured.`}</MissingData>}
   </section>
   {shown.length > 0 && <details className="repeatability-rides">
    <summary>View rides ({shown.length})</summary>
    <div className="repeatability-table-wrap">
     <table>
      <caption>Hard efforts and time at threshold per ride, newest first</caption>
      <thead><tr>
       <th scope="col">Ride</th><th scope="col">Hard efforts</th>
       <th scope="col">First and {ordinal(rules.fade_effort)}</th><th scope="col">Fade</th><th scope="col">At threshold</th>
      </tr></thead>
      <tbody>
       {[...shown].reverse().map(ride => <tr key={ride.id}>
        <th scope="row"><Link to={ridePath(ride.id)}>{ride.name}</Link><span>{rideDate(ride.date)}</span></th>
        <td>{ride.hard_efforts ?? 'No critical power'}</td>
        <td>{ride.effort_watts.length ? effortPair(ride, rules.fade_effort) : '–'}</td>
        <td>{ride.fade_pct === null ? '–' : `${ride.fade_pct}%`}</td>
        <td>{ride.tte_seconds === null ? '–' : `${minutes(ride.tte_seconds)} min at ${ride.threshold_watts} W (${ride.threshold_basis === 'cp' ? 'critical power' : 'FTP'})`}</td>
       </tr>)}
      </tbody>
     </table>
    </div>
   </details>}
  </>}
  {notes.map(note => <p className="repeatability-note" key={note}>{note}</p>)}
  <RuleNote confirmed={rules.confirmed}>
   <p>A hard effort is time above {their} critical power that uses at least {rules.w_prime_drop_pct}% of {their} W′, or averages
    {' '}{rules.cp_share_pct}% of critical power for {rules.min_seconds} seconds or more. Easing off for under {rules.gap_seconds} seconds
    keeps it one effort. {latestCp ? `${their === 'your' ? 'Your' : 'Their'} critical power on the latest ride was ${latestCp} W. ` : ''}Critical power and W′ are
    the ones in force on each ride’s date: {their} accepted critical power test, or the fit from {their} best efforts in the 90 days before.</p>
   <p>Fade compares the average power of the first and {ordinal(rules.fade_effort)} hard efforts on rides with at least {rules.fade_effort}.</p>
   <p>Time at threshold is the longest stretch at {rules.tte_share_pct}% or more of the FTP for that day (critical power when no FTP
    was set). Dips of up to {rules.tte_dip_seconds} seconds don’t end it. Stretches under {rules.tte_min_minutes} minutes aren’t shown.
    It can grow while {their} threshold watts stay flat.</p>
  </RuleNote>
 </div>;
}

// The coach's view on the athlete page: the same charts under the card's finding.
export function RepeatabilityPanel({athleteId}: {athleteId: number}) {
 const id = useId();
 const state = useRepeatability(athleteId);
 return <section className="repeatability-panel" aria-labelledby={`${id}-title`}>
  <h2 id={`${id}-title`}>{repeatabilityTitle(state) ?? 'Repeatability'}</h2>
  <Repeatability state={state} athleteId={athleteId}/>
 </section>;
}

function ordinal(value: number) {
 return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'][value - 1] ?? `${value}th`;
}

function effortPair(ride: RepeatabilityRide, effort: number) {
 const first = ride.effort_watts[0];
 const last = ride.effort_watts[effort - 1];
 return last === undefined ? `${first} W` : `${first} W, ${last} W`;
}

// One value per ride as a dot over the season, oldest on the left. The table above carries every value as text.
function SeasonChart({label, unit, rides, value, start, end, describe}: {
 label: string; unit: string; rides: RepeatabilityRide[]; value: (ride: RepeatabilityRide) => number;
 start: string; end: string; describe: (ride: RepeatabilityRide) => string;
}) {
 if (!rides.length) return null;
 const values = rides.map(value);
 const low = Math.min(0, ...values);
 const high = Math.max(1, ...values);
 const step = Math.max(1, Math.ceil((high - low) / 4));
 const top = Math.ceil(high / step) * step;
 const bottom = Math.floor(low / step) * step;
 const span = Math.max(1, daysBetween(start, end));
 const x = (ride: RepeatabilityRide) => 100 * Math.min(1, Math.max(0, daysBetween(start, ride.date) / span));
 const y = (amount: number) => 100 * (top - amount) / (top - bottom);
 const ticks = [bottom, (top + bottom) / 2, top].filter((tick, index, all) => all.indexOf(tick) === index);
 const latest = rides[rides.length - 1];
 const summary = `${label}: ${rides.length} rides from ${rideDate(rides[0].date)} to ${rideDate(latest.date)}, `
  + `lowest ${Math.min(...values)}${unit}, highest ${Math.max(...values)}${unit}, latest ${describe(latest)}.`;
 return <figure className="repeatability-chart">
  <figcaption>{label}</figcaption>
  <div className="repeatability-plot" role="img" aria-label={summary}>
   {ticks.map(tick => <div className="repeatability-gridline" key={tick} style={{top: `${y(tick)}%`}} aria-hidden="true">
    <span>{Math.round(tick * 10) / 10}</span>
   </div>)}
   {rides.map((ride, index) => <span key={ride.id} className="repeatability-dot" aria-hidden="true"
    style={{left: `${x(ride)}%`, top: `${y(values[index])}%`}}/>)}
  </div>
  <div className="repeatability-ticks" aria-hidden="true"><span>{monthLabel(start)}</span><span>{monthLabel(end)}</span></div>
 </figure>;
}
