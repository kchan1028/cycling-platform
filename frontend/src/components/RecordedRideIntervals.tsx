import {useEffect, useState, type ReactNode} from 'react';
import {loadRecordedIntervals, removeRecordedInterval, saveRecordedInterval, type RecordedInterval, type RecordingInput, type RideTimelineData} from '../api/rideAnalysis';
import {elapsedTime, parseElapsedTime} from '../utils/rideFormat';
import type {TimelineRange} from './RideTimeline';
import BusyButton from './BusyButton';

type Editor = {original?: RecordedInterval; name: string; start: string; end: string};

const SENSOR_LABELS = [
 ['power', 'Power', 'W'],
 ['heart_rate', 'Heart rate', 'bpm'],
 ['cadence', 'Cadence', 'rpm'],
] as const;

function roundedRange({start, end}: TimelineRange, elapsed: number): TimelineRange {
 const first = Math.max(0, Math.min(Math.floor(elapsed) - 1, Math.floor(start)));
 return {start: first, end: Math.min(Math.floor(elapsed), Math.max(first + 1, Math.ceil(end)))};
}

export default function RecordedRideIntervals({rideId, recording, range, renderTimeline, onFocus, refreshRevision = 0}: {
 rideId: string;
 recording?: {data: RideTimelineData; input: RecordingInput};
 range: TimelineRange;
 refreshRevision?: number;
 renderTimeline: (selection?: TimelineRange, onSelectRange?: (range: TimelineRange) => void) => ReactNode;
 onFocus: (start: number, duration: number) => void;
}) {
 const [items, setItems] = useState<RecordedInterval[]>();
 const [attempt, setAttempt] = useState(0);
 const [editor, setEditor] = useState<Editor>();
 const [confirmRemove, setConfirmRemove] = useState<number>();
 const [pending, setPending] = useState<string>();
 const busy = pending !== undefined;
 const [loadError, setLoadError] = useState('');
 const [actionError, setActionError] = useState('');
 const [message, setMessage] = useState('');
 const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

 useEffect(() => {
  const controller = new AbortController();
  setLoadError('');
  loadRecordedIntervals(rideId, controller.signal).then(intervals => {
   if (!controller.signal.aborted) setItems(intervals);
  }).catch(error => {
   if (!controller.signal.aborted) setLoadError(error.message);
  });
  return () => controller.abort();
 }, [rideId, attempt, refreshRevision]);

 const elapsed = recording?.data.elapsed_seconds ?? 0;
 const lastsASecond = elapsed >= 1;
 const currentSource = recording?.input === 'strava' ? 'strava' : recording ? 'fit' : undefined;
 const recordingKey = recording?.data.sensor_correction?.recording_key ?? currentSource;
 const canChangeBounds = lastsASecond && (!editor?.original || currentSource === editor.original.source);
 const start = editor ? parseElapsedTime(editor.start) : 0;
 const end = editor ? parseElapsedTime(editor.end) : 0;
 const changed = !!editor && (!editor.original ||
  start !== editor.original.start_seconds || end !== editor.original.end_seconds);
 const validBounds = Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= elapsed;
 const boundaryError = !editor || !canChangeBounds || validBounds ? '' :
  !Number.isInteger(start) || !Number.isInteger(end) ? 'Enter both times as mm:ss or h:mm:ss.' :
  end <= start ? 'The end must come after the start.' : 'The end is after the recording.';
 const selection = editor && validBounds && canChangeBounds ? {start, end} : undefined;
 const laps = recording?.data.lap_ranges ?? [];
 const canSelect = items !== undefined && lastsASecond && !busy;
 const suggestions = (recording?.data.suggested_intervals ?? []).map(interval => ({
  ...interval, key: `${recordingKey}:${interval.start}:${interval.end}:${interval.kind}`,
 })).filter(interval => !dismissed.has(interval.key) && !items?.some(saved =>
  saved.source === currentSource && saved.start_seconds === interval.start && saved.end_seconds === interval.end));

 function dismiss(key: string) {
  setDismissed(previous => new Set([...previous, key]));
 }

 function begin(next: Editor) {
  setActionError('');
  setMessage('');
  setConfirmRemove(undefined);
  setEditor(next);
 }

 function applyRange(next: TimelineRange, name = '') {
  const picked = roundedRange(next, elapsed);
  const times = {start: elapsedTime(picked.start), end: elapsedTime(picked.end)};
  if (editor && canChangeBounds) {
   setEditor({...editor, ...times, name: editor.name || name});
  } else {
   begin({name, ...times});
  }
 }

 function save(event: React.FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (!editor || busy || !editor.name.trim() || (changed && (!recording || !canChangeBounds || !validBounds))) return;
  void persist(editor.name.trim(), editor.original?.id,
   changed && recording ? {start, end, recording: recording.input} : undefined);
 }

 async function persist(name: string, id: number | undefined,
  bounds: Parameters<typeof saveRecordedInterval>[3], suggestionKey?: string) {
  if (busy) return;
  setPending(suggestionKey ?? 'editor');
  setActionError('');
  setMessage('');
  try {
   const saved = await saveRecordedInterval(rideId, id, name, bounds);
   setItems(previous => [...(previous ?? []).filter(interval => interval.id !== saved.id), saved]
    .sort((left, right) => left.start_seconds - right.start_seconds || left.id - right.id));
   if (!suggestionKey) setEditor(undefined);
   setMessage('Interval saved.');
  } catch (error) {
   setActionError(error.message);
  } finally {
   setPending(undefined);
  }
 }

 async function remove(id: number) {
  if (busy) return;
  setPending('remove');
  setActionError('');
  try {
   await removeRecordedInterval(rideId, id);
   setItems(previous => previous?.filter(interval => interval.id !== id));
   if (editor?.original?.id === id) setEditor(undefined);
   setConfirmRemove(undefined);
   setMessage('Interval removed.');
  } catch (error) {
   setActionError(error.message);
  } finally {
   setPending(undefined);
  }
 }

 return <>
  {renderTimeline(selection, canSelect ? applyRange : undefined)}
  <section className="ride-recorded-intervals" aria-labelledby="ride-recorded-title">
   <div className="ride-recorded-header">
    <h3 id="ride-recorded-title">Recorded intervals</h3>
    {canSelect && <div>
     <button type="button" className="outline" onClick={() => {
      const selected = roundedRange(range, elapsed);
      begin({name: '', start: elapsedTime(selected.start), end: elapsedTime(selected.end)});
     }}>Add interval</button>
     {laps.length > 0 && <select aria-label="Start from a recorded lap" value="" onChange={event => {
      if (!event.target.value) return;
      const index = Number(event.target.value);
      applyRange(laps[index], `Lap ${index + 1}`);
     }}>
      <option value="">Choose a recorded lap</option>
      {laps.map((lap, index) => <option key={lap.start} value={index}>
       Lap {index + 1} · {elapsedTime(lap.start)}–{elapsedTime(lap.end)}
      </option>)}
     </select>}
    </div>}
   </div>

   {loadError && <div>
    <p role="alert">Couldn’t load intervals. {loadError}</p>
    <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Retry intervals</button>
   </div>}
   {!items && !loadError && <p role="status">Loading intervals…</p>}
   {message && <p role="status">{message}</p>}
   {actionError && <p role="alert" className="ride-analysis-error">{actionError}</p>}
   {recording && <details className="ride-suggestions">
    <summary>Suggested intervals{suggestions.length ? ` (${suggestions.length})` : ''}</summary>
    {suggestions.length ? <ul className="ride-recorded-list">
     {suggestions.map(interval => {
      const duration = interval.end - interval.start;
      const name = interval.kind === 'work' ? 'Work' : 'Recovery';
      return <li key={interval.key}>
       <div className="ride-recorded-header">
        <div>
         <h4>{name}</h4>
         <p>{duration < 60 ? `${duration} s` : elapsedTime(duration)} · {interval.average_w} W average</p>
        </div>
        <div className="ride-recorded-actions">
         <button type="button" className="outline" onClick={() => onFocus(interval.start, duration)}>Show on timeline</button>
         <BusyButton type="button" className="outline" disabled={!canSelect} aria-busy={pending === interval.key}
          onClick={() => void persist(name, undefined, {
           start: interval.start, end: interval.end, recording: recording.input,
          }, interval.key)}>Save interval</BusyButton>
         <button type="button" className="outline" disabled={busy} onClick={() => dismiss(interval.key)}>Dismiss</button>
        </div>
       </div>
      </li>;
     })}
    </ul> : <p>No interval suggestions. Suggestions need sustained changes in measured power.</p>}
   </details>}
   {editor && <form key={editor.original?.id ?? 'new'} className="ride-recorded-editor"
    aria-label={editor.original ? 'Edit recorded interval' : 'Add recorded interval'} onSubmit={save}>
    <label>
     Interval name
     <input autoFocus required maxLength={100} value={editor.name} disabled={busy}
      onChange={event => setEditor({...editor, name: event.target.value})}/>
    </label>
    <label>
     Interval start
     <input value={editor.start} required disabled={busy || !canChangeBounds} aria-describedby="ride-interval-time-format" aria-invalid={!!boundaryError}
      onChange={event => setEditor({...editor, start: event.target.value})}/>
    </label>
    <label>
     Interval end
     <input value={editor.end} required disabled={busy || !canChangeBounds} aria-describedby="ride-interval-time-format" aria-invalid={!!boundaryError}
      onChange={event => setEditor({...editor, end: event.target.value})}/>
    </label>
    <small id="ride-interval-time-format">{boundaryError || (canChangeBounds
     ? `Use mm:ss or h:mm:ss. The recording ends at ${elapsedTime(elapsed)}.`
     : `Load the original ${editor.original?.source === 'strava' ? 'Strava' : 'FIT'} recording to change the start or end.`)}</small>
    <div className="ride-recorded-actions">
     <button type="submit" disabled={busy || !editor.name.trim() || (changed && (!canChangeBounds || !validBounds))}>
      {busy ? 'Saving…' : 'Save interval'}
     </button>
     <button type="button" className="outline" disabled={busy} onClick={() => {setEditor(undefined); setActionError('');}}>Cancel</button>
    </div>
   </form>}

   {items?.length === 0 && !editor && <p>{lastsASecond
    ? 'Select a range on the trace or add an interval by time.'
    : 'Load a ride timeline to add an interval.'}</p>}
   {!!items?.length && <ul className="ride-recorded-list">
    {items.map(interval => <li key={interval.id}>
     <div className="ride-recorded-header">
      <div>
       <h4>{interval.name}</h4>
       <p>{elapsedTime(interval.start_seconds)}–{elapsedTime(interval.end_seconds)} · {elapsedTime(interval.end_seconds - interval.start_seconds)} · {interval.source === 'strava' ? 'Strava' : 'FIT'}</p>
      </div>
      <div className="ride-recorded-actions">
       {recording && currentSource === interval.source && interval.start_seconds < elapsed &&
        <button type="button" className="outline"
         onClick={() => onFocus(interval.start_seconds, interval.end_seconds - interval.start_seconds)}>Show on timeline</button>}
       <button type="button" className="outline" disabled={busy} aria-label={`Edit ${interval.name}`}
        onClick={() => begin({original: interval, name: interval.name,
         start: elapsedTime(interval.start_seconds), end: elapsedTime(interval.end_seconds)})}>Edit</button>
       <button type="button" className="outline" disabled={busy} aria-label={`Remove ${interval.name}`}
        onClick={() => {setActionError(''); setMessage(''); setConfirmRemove(interval.id);}}>Remove</button>
      </div>
     </div>
     {confirmRemove === interval.id && <div className="ride-recorded-confirm">
      <p>Remove this saved interval?</p>
      <button type="button" disabled={busy} onClick={() => void remove(interval.id)}>Remove interval</button>
      <button type="button" className="outline" disabled={busy} onClick={() => setConfirmRemove(undefined)}>Keep interval</button>
     </div>}
     {interval.needs_refresh ? <p>Load the original recording to refresh this interval’s sensor values.</p> :
     <dl className="ride-recorded-metrics">
      {SENSOR_LABELS.map(([metric, label, unit]) => {
       const value = interval.metrics[metric];
       return <div key={metric}>
        <dt>{label}</dt>
        <dd>{value.average === null ? '—' : `${value.average} ${unit}`}</dd>
        <dd><small>{value.recorded_seconds > 0 && value.recorded_seconds < 1
         ? '<1 s recorded' : `${elapsedTime(value.recorded_seconds)} recorded`}</small></dd>
       </div>;
      })}
     </dl>}
    </li>)}
   </ul>}
  </section>
 </>;
}
