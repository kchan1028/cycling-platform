import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import {saveComparisonRoute} from '../api/rideAnalysis';
import {elapsedTime} from '../utils/rideFormat';
import type {RepeatRide, RepeatSessions} from '../types/types';

const powerSources = {measured: 'Measured', estimated: 'Estimated', unknown: 'Source unknown'};

export default function RepeatRideComparison({ride, initial, from}: {
 ride: RepeatRide; initial: RepeatSessions; from: string;
}) {
 const [data, setData] = useState(initial);
 const [kind, setKind] = useState<'workout' | 'route'>(initial.workout ? 'workout' : 'route');
 const [label, setLabel] = useState(initial.route?.name ?? '');
 const [saving, setSaving] = useState(false);
 const [status, setStatus] = useState('');
 const [error, setError] = useState('');
 const group = data[kind];

 async function saveRoute(routeLabel: string) {
  setSaving(true);
  setStatus('');
  setError('');
  try {
   const result = await saveComparisonRoute(ride.id, routeLabel);
   setData(result);
   setLabel(result.route?.name ?? '');
   setStatus(result.route ? 'Route saved.' : 'Route removed from this ride.');
  } catch (error) {
   setError(error instanceof Error ? error.message : 'Could not save the route. Try again.');
  } finally {
   setSaving(false);
  }
 }

 return <section className="ride-analysis-panel ride-repeats" aria-labelledby="ride-repeat-title">
  <h2 id="ride-repeat-title">Repeat comparisons</h2>
  <div className="ride-repeats-switch" role="group" aria-label="Compare by">
   <button type="button" className={kind === 'workout' ? '' : 'outline'}
    aria-pressed={kind === 'workout'} onClick={() => setKind('workout')}>Same workout</button>
   <button type="button" className={kind === 'route' ? '' : 'outline'}
    aria-pressed={kind === 'route'} onClick={() => setKind('route')}>Same route</button>
  </div>

  {group ? <>
   <h3>{group.name}</h3>
   <p>{group.count} {group.count === 1 ? 'ride' : 'rides'} including this one.
    {group.count > group.recent.length + 1 && ` Showing the ${group.recent.length} most recent earlier rides.`}</p>
   <table className="ride-repeats-table" aria-label={kind === 'workout' ? 'Rides with this workout' : 'Rides on this route'}>
    <thead><tr>
     <th scope="col">Ride</th><th scope="col">Avg power</th><th scope="col">Avg HR</th><th scope="col">RPE</th>
    </tr></thead>
    <tbody>{[ride, ...group.recent].map(row => <tr key={row.id}>
     <th scope="row">
      {row.id === ride.id ? 'This ride' : <Link to={`/activities/${row.id}`} state={{from}}>{row.name}</Link>}
      <small>{new Date(row.started_at).toLocaleDateString(undefined, {dateStyle: 'medium'})}</small>
      <small>{elapsedTime(row.duration_seconds)} moving</small>
     </th>
     <td>{row.avg_power == null ? '—' : <>
      {Math.round(row.avg_power)} W<small>{powerSources[row.avg_power_source ?? 'unknown']}</small>
     </>}</td>
     <td>{row.avg_hr == null ? '—' : `${Math.round(row.avg_hr)} bpm`}</td>
     <td>{row.rpe == null ? '—' : `${row.rpe}/10`}</td>
    </tr>)}</tbody>
   </table>
  </> : kind === 'workout' && <p>Link a workout to this ride from the Training Calendar to compare it with earlier sessions.</p>}

  {kind === 'route' && <form className="ride-repeats-route" onSubmit={event => {
   event.preventDefault();
   if (label.trim() && !saving) void saveRoute(label);
  }}>
   <label htmlFor="ride-repeat-route">{data.route ? 'Change route name' : 'Route name'}</label>
   <p id="ride-route-help">Use the same route name on each ride you’d like to compare.</p>
   <input id="ride-repeat-route" list="ride-repeat-route-options" aria-describedby="ride-route-help"
    value={label} maxLength={80} disabled={saving} onChange={event => setLabel(event.target.value)}/>
   <datalist id="ride-repeat-route-options">
    {data.route_options.map(option => <option key={option} value={option}/>)}
   </datalist>
   <div className="ride-repeats-switch">
    <button type="submit" disabled={saving || !label.trim() || label.trim() === data.route?.name}>
     {saving ? 'Saving…' : 'Save route'}
    </button>
    {data.route && <button type="button" className="outline" disabled={saving}
     onClick={() => void saveRoute('')}>Remove route</button>}
   </div>
   {status && <p role="status">{status}</p>}
   {error && <p className="ride-analysis-error" role="alert">{error}</p>}
  </form>}
 </section>;
}
