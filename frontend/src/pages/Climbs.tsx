import React, {useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {getClimb, getClimbs, type Climb, type ClimbEffort} from '../api/climbs';
import {useDistanceUnit} from '../utils/distance';
import {elapsedTime} from '../utils/rideFormat';
import {changeText, climbFacts, effortFacts} from '../utils/climbFormat';
import './monthlyRecap.css';
import './climbs.css';

const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});

function EffortLink({effort, from}: {effort: ClimbEffort; from: string}) {
 return <Link to={`/activities/${effort.ride_id}`} state={{from}}>{effort.ride_name}</Link>;
}

function ClimbList({climbs}: {climbs: Climb[]}) {
 const unit = useDistanceUnit();
 if (!climbs.length) return <p className="recap-panel">No climbs found yet. Climbs are found on outdoor rides with distance,
  elevation and GPS (from Strava or a kept FIT file) once they have been scanned.</p>;
 return <ul className="climb-list">{climbs.map(climb => <li key={climb.id} className="recap-panel">
  <h2><Link to={`/performance/climbs?climb=${climb.id}`}>{climbFacts(climb, unit)}</Link></h2>
  <p>{climb.efforts} effort{climb.efforts === 1 ? '' : 's'} · Best <strong>{elapsedTime(climb.best.seconds)}</strong> on {shortDay(climb.best.date)}
   {climb.efforts > 1 && <> · Latest <strong>{elapsedTime(climb.latest.seconds)}</strong> on {shortDay(climb.latest.date)}</>}</p>
  {climb.change && <p className="climb-change">{changeText(climb.change)}.</p>}
  <p>Latest: <EffortLink effort={climb.latest} from="/performance/climbs"/></p>
 </li>)}</ul>;
}

function ClimbDetail({id}: {id: number}) {
 const unit = useDistanceUnit();
 const [data, setData] = useState<{climb: Climb; efforts: ClimbEffort[]} | null>(null);
 const [error, setError] = useState('');
 useEffect(() => {
  const controller = new AbortController();
  setData(null); setError('');
  getClimb(id, controller.signal).then(setData).catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [id]);
 if (error) return <p role="alert">{error}</p>;
 if (!data) return <p role="status">Loading the climb…</p>;
 const from = `/performance/climbs?climb=${id}`;
 return <section className="recap-panel" aria-labelledby="climb-title">
  <h1 id="climb-title">{climbFacts(data.climb, unit)}</h1>
  {data.climb.change && <p className="climb-change">{changeText(data.climb.change)}.</p>}
  <ol className="climb-efforts">{data.efforts.map(effort => <li key={effort.id}>
   <strong>{elapsedTime(effort.seconds)}</strong>{effort.id === data.climb.best.id && <span className="climb-best"> Best</span>}
   {' '}· {shortDay(effort.date)} · <EffortLink effort={effort} from={from}/>
   <br/><small>{effortFacts(effort)}</small>
  </li>)}</ol>
  <p>Open a ride to see the climb on its timeline.</p>
 </section>;
}

export default function ClimbsPage() {
 const [search] = useSearchParams();
 const selected = Number(search.get('climb')) || null;
 const [climbs, setClimbs] = useState<Climb[] | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  if (selected) return;
  const controller = new AbortController();
  setError('');
  getClimbs(controller.signal).then(reply => setClimbs(reply.climbs))
   .catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [selected, attempt]);

 return <section className="monthly-recap climbs-page">
  {selected ? <Link className="training-analysis-link" to="/performance/climbs">All climbs</Link>
   : <Link className="training-analysis-link" to="/performance/trends">Performance Trends</Link>}
  {selected ? <ClimbDetail id={selected}/> : <>
   <header><h1>Climbs</h1><p>Your times on climbs found on outdoor rides, newest first. The same climb counts across rides
    when it starts and ends in the same places.</p></header>
   {error && <div><p role="alert">{error}</p>
    <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Try again</button></div>}
   {!climbs && !error && <p role="status">Loading your climbs…</p>}
   {climbs && <ClimbList climbs={climbs}/>}
  </>}
 </section>;
}
