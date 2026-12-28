import {useEffect, useState, type FormEvent} from 'react';
import {excludeSensor, getSensorCorrections, restoreSensor, type IntervalSensor, type RideTimelineData,
 type SensorCorrectionStatus} from '../api/rideAnalysis';
import {elapsedTime, parseElapsedTime} from '../utils/rideFormat';
import type {TimelineRange} from './RideTimeline';
import {STRAVA_ENABLED} from '../features';

const LABELS = {power: 'Power', heart_rate: 'Heart rate', cadence: 'Cadence'};
const UNITS = {power: 'W', heart_rate: 'bpm', cadence: 'rpm'};

export default function RideSensorCorrections({rideId, data, range, pending, outdated, onChanged}: {
 rideId: string; data?: RideTimelineData; range: TimelineRange; pending: boolean; outdated: boolean;
 onChanged: (states: SensorCorrectionStatus[]) => Promise<void>;
}) {
 const [open, setOpen] = useState(false);
 const [states, setStates] = useState<SensorCorrectionStatus[]>();
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [sensor, setSensor] = useState<IntervalSensor>('power');
 const [whole, setWhole] = useState(false);
 const [start, setStart] = useState('0:00');
 const [end, setEnd] = useState('');
 const [attempt, setAttempt] = useState(0);
 const current = data?.sensor_correction;
 const elapsed = Math.floor(data?.elapsed_seconds ?? 0);

 useEffect(() => {
  if (!open) return;
  const controller = new AbortController();
  setError('');
  getSensorCorrections(rideId, controller.signal).then(result => {
   if (!controller.signal.aborted) setStates(result);
  }).catch(error => {
   if (!controller.signal.aborted) setError(error.message);
  });
  return () => controller.abort();
 }, [rideId, attempt, open]);

 const averages = outdated ? undefined : current?.averages;
 const needsRefresh = (state: SensorCorrectionStatus) => state.needs_refresh && (
  outdated || current?.recording_key !== state.recording_key || current.revision !== state.revision
 );

 async function change(run: () => Promise<SensorCorrectionStatus[]>, success: string) {
  setBusy(true);
  setError('');
  setMessage('');
  try {
   const result = await run();
   setStates(result);
   setMessage(success);
   await onChanged(result);
  } catch (error) {
   setError(error instanceof Error ? error.message : 'Couldn’t update the sensor exclusion.');
  } finally {
   setBusy(false);
  }
 }

 const first = whole ? 0 : parseElapsedTime(start);
 const last = whole ? null : parseElapsedTime(end);
 const valid = whole || (Number.isInteger(first) && last !== null && Number.isInteger(last) && first >= 0 && last > first && last <= elapsed);
 function save(event: FormEvent) {
  event.preventDefault();
  if (current && valid && !pending && !busy) void change(() => excludeSensor(rideId, {
   recording_key: current.recording_key, recording_token: current.recording_token, sensor, start: first, end: last,
  }), 'Sensor exclusion saved.');
 }

 return <details className="ride-sensor-corrections" onToggle={event => setOpen(event.currentTarget.open)}>
  <summary>Sensor corrections{states?.some(state => state.exclusions.length) && ` (${states.reduce((count, state) => count + state.exclusions.length, 0)})`}</summary>
  <p>Exclude suspect readings from the analysis. The original recording and imported ride summary stay intact.</p>
  {error && <p role="alert">{error}</p>}
  {error && !states && <button className="outline" type="button" onClick={() => setAttempt(value => value + 1)}>Retry corrections</button>}
  {message && <p role="status">{message}</p>}
  {current && elapsed >= 1 && states ? <form className="ride-recorded-editor" aria-label="Exclude sensor readings" onSubmit={save}>
   <label>Sensor
    <select value={sensor} onChange={event => setSensor(event.target.value as IntervalSensor)}>
     {Object.entries(LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
   </label>
   <label>Scope
    <select value={whole ? 'whole' : 'range'} onChange={event => setWhole(event.target.value === 'whole')}>
     <option value="range">Time range</option>
     <option value="whole">Whole recording</option>
    </select>
   </label>
   {!whole && <>
    <label>Exclude from<input value={start} required onChange={event => setStart(event.target.value)}/></label>
    <label>Exclude until<input value={end} required placeholder="mm:ss" onChange={event => setEnd(event.target.value)}/></label>
    <small>Use mm:ss or h:mm:ss. The recording ends at {elapsedTime(elapsed)}.</small>
   </>}
   <div className="ride-recorded-actions">
    <button type="submit" disabled={!valid || pending || busy}>Exclude readings</button>
    {!whole && <button type="button" className="outline" disabled={pending || busy} onClick={() => {
     setStart(elapsedTime(Math.min(elapsed - 1, Math.floor(range.start))));
     setEnd(elapsedTime(Math.min(elapsed, Math.ceil(range.end))));
    }}>Use visible range</button>}
   </div>
  </form> : <p>Load a {STRAVA_ENABLED && 'Strava or '}FIT timeline to add an exclusion.</p>}
  {averages && <>
   <h4>Corrected sensor averages</h4>
   <dl className="ride-recorded-metrics">
    {(Object.keys(LABELS) as IntervalSensor[]).map(sensor => {
     const result = averages[sensor];
     return <div key={sensor}>
      <dt>{LABELS[sensor]}</dt>
      <dd>{result.average === null ? '—' : `${result.average} ${UNITS[sensor]}`}</dd>
      <dd><small>{elapsedTime(result.recorded_seconds)} recorded</small></dd>
     </div>;
    })}
   </dl>
  </>}
  {states?.filter(state => state.exclusions.length || needsRefresh(state)).map(state => <section key={state.recording_key}>
   <h4>{state.recording_key.startsWith('strava:') ? 'Strava recording' : 'FIT recording'}</h4>
   {needsRefresh(state) && <p>Load the original recording to refresh the analysis.</p>}
   <ul className="ride-sensor-exclusions">
    {state.exclusions.map(edit => <li key={edit.id}>
     <span>{LABELS[edit.sensor]} · {edit.end === null ? 'Whole recording' : `${elapsedTime(edit.start)} to ${elapsedTime(edit.end)}`}</span>
     <button type="button" className="outline" disabled={pending || busy}
      aria-label={`Restore ${LABELS[edit.sensor].toLowerCase()} readings`}
      onClick={() => void change(() => restoreSensor(rideId, edit.id), 'Sensor readings restored.')}>Restore</button>
    </li>)}
   </ul>
  </section>)}
 </details>;
}
