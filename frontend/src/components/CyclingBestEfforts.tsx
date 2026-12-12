import React, {useEffect, useRef, useState} from 'react';
import {analyzeStravaEfforts} from '../api/trends';
import type {BestEffort, ComparisonPeriod, CyclingComparison, EffortMetric} from '../api/trends';
import {parseDateKey} from '../utils/calendarDates';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import './cyclingBestEfforts.css';

const METRICS = [
 {key: 'power', label: 'Power'},
 {key: 'cadence', label: 'Cadence'},
 {key: 'distance', label: 'Distance'},
 {key: 'speed', label: 'Speed'},
] as const;
type Metric = typeof METRICS[number]['key'];
const BATCH_SIZE = 5;

function durationLabel(seconds: number) {
 if (seconds >= 3600) return `${seconds / 3600} h`;
 if (seconds >= 60) return `${seconds / 60} min`;
 return `${seconds} s`;
}

function EffortCell({record, formatValue, width}: {
 record?: BestEffort;
 formatValue: (value: number) => string;
 width: number;
}) {
 if (!record) return <td>—</td>;
 const date = parseDateKey(record.ride_date).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
 return <td>
  <strong>{formatValue(record.value)}</strong>
  <div className="effort-meter" aria-hidden="true"><i style={{width: `${width}%`}}/></div>
  <small className="effort-ride">{record.ride_name || 'Cycling ride'}</small>
  <small>{date}</small>
 </td>;
}

export default function CyclingBestEfforts({stats, first, second, onAnalyzed}: {
 stats: CyclingComparison;
 first: ComparisonPeriod;
 second: ComparisonPeriod;
 onAnalyzed: () => void;
}) {
 const unit = useDistanceUnit();
 const [metric, setMetric] = useState<Metric>('power');
 const [progress, setProgress] = useState('');
 const [error, setError] = useState('');
 const [completed, setCompleted] = useState<number[]>([]);
 const [skipped, setSkipped] = useState<number[]>([]);
 const [busy, setBusy] = useState(false);
 const active = useRef<AbortController>();
 useEffect(() => () => active.current?.abort(), []);

 const recordKey: EffortMetric = metric === 'speed' ? 'distance' : metric;
 const recordings = [stats.first.efforts, stats.second.efforts];
 const a = recordings[0]?.records[recordKey] ?? {};
 const b = recordings[1]?.records[recordKey] ?? {};
 const durations = [...new Set([...Object.keys(a), ...Object.keys(b)])].map(Number).sort((x, y) => x - y);
 const valueAt = (effort: BestEffort | undefined, seconds: number) => {
  if (!effort) return 0;
  return metric === 'speed' ? effort.value * 3.6 / seconds : effort.value;
 };
 const max = Math.max(1, ...durations.flatMap(seconds => [valueAt(a[seconds], seconds), valueAt(b[seconds], seconds)]));

 async function analyze(ids: number[]) {
  if (!ids.length || active.current) return;
  const controller = new AbortController();
  active.current = controller;
  setBusy(true);
  setError('');
  const done: number[] = [];
  let analyzedCount = 0;
  let removed = 0;
  let refused = 0;
  const unreadable: number[] = [];
  try {
   for (const [index, id] of ids.entries()) {
    if (controller.signal.aborted) return;
    setProgress(`Analyzing ride ${index + 1} of ${ids.length}…`);
    try {
     const result = await analyzeStravaEfforts(id, controller.signal);
     if (result.unavailable) removed += 1;
     else if (result.denied) refused += 1;
     else analyzedCount += 1;
    } catch (error) {
     const status = (error as {status?: number}).status;
     if (controller.signal.aborted || (status !== 404 && status !== 502)) throw error;
     if (status === 404) {
      removed += 1;  // Deleted here after the comparison loaded.
     } else {
      unreadable.push(id);  // Strava failed on this ride; try it again on a later visit.
      continue;
     }
    }
    done.push(id);
   }
   const parts = [`Analyzed ${analyzedCount} ${analyzedCount === 1 ? 'ride' : 'rides'}.`];
   if (removed) parts.push(`${removed} no longer available.`);
   if (refused) parts.push(`${refused} not shared by Strava.`);
   if (unreadable.length) parts.push(`${unreadable.length} could not be read from Strava.`);
   setProgress(parts.join(' '));
  } catch (error) {
   if (!controller.signal.aborted) {
    setError(error instanceof Error ? error.message : 'Could not analyze this ride.');
    setProgress('');
   }
  } finally {
   active.current = undefined;
   if (!controller.signal.aborted) {
    setBusy(false);
    if (unreadable.length) setSkipped(previous => [...previous, ...unreadable]);
    if (done.length) {
     setCompleted(previous => [...previous, ...done]);
     onAnalyzed();
    }
   }
  }
 }

 function format(value: number, seconds: number) {
  if (metric === 'distance') return formatDistance(value / 1000, unit, 2);
  if (metric === 'speed') {
   const kph = value * 3.6 / seconds;
   const speed = unit === 'mi' ? kph / 1.609344 : kph;
   return `${speed.toLocaleString(undefined, {maximumFractionDigits: 1})} ${unit === 'mi' ? 'mph' : 'km/h'}`;
  }
  return `${value.toLocaleString(undefined, {maximumFractionDigits: 1})} ${metric === 'power' ? 'W' : 'rpm'}`;
 }

 return <section className="cycling-efforts" aria-labelledby="cycling-efforts-title">
  <h2 id="cycling-efforts-title">Best efforts</h2>
  <div className="calendar-controls" role="group" aria-label="Best effort metric">
   {METRICS.map(option => <button key={option.key} type="button" aria-pressed={metric === option.key}
    onClick={() => setMetric(option.key)}>{option.label}</button>)}
  </div>
  <p className="comparison-note">Compares the best continuous effort at each duration. Distance and speed use the same recorded window.</p>
  <div className="effort-coverage">
   {[first, second].map((period, index) => {
    const data = recordings[index];
    const count = index === 0 ? stats.first.ride_count : stats.second.ride_count;
    const ids = (data?.next_ride_ids ?? []).filter(id => !completed.includes(id) && !skipped.includes(id)).slice(0, BATCH_SIZE);
    return <div key={index}>
     <strong>{period.label}</strong>
     <small>{data?.analyzed ?? 0} of {count} rides analyzed from samples</small>
     {!!data?.denied && <small>{data.denied} not shared by Strava. Reconnect Strava to try them again.</small>}
     {!!data?.pending && <button type="button" className="outline" disabled={busy || !ids.length}
      onClick={() => void analyze(ids)}>Analyze {ids.length > 0 ? ids.length + ' ' : ''}Strava {ids.length === 1 ? 'ride' : 'rides'}</button>}
    </div>;
   })}
  </div>
  {progress && <p role="status">{progress}</p>}
  {error && <p className="comparison-error" role="alert">{error}</p>}
  {durations.length ? <div className="comparison-table-wrap effort-table-wrap">
   <table className="comparison-table effort-table">
    <caption>Best {metric} by duration</caption>
    <thead><tr><th scope="col">Time</th><th scope="col">{first.label}</th><th scope="col">{second.label}</th></tr></thead>
    <tbody>{durations.map(seconds => <tr key={seconds}>
     <th scope="row">{durationLabel(seconds)}</th>
     <EffortCell record={a[seconds]} width={valueAt(a[seconds], seconds) / max * 100} formatValue={value => format(value, seconds)}/>
     <EffortCell record={b[seconds]} width={valueAt(b[seconds], seconds) / max * 100} formatValue={value => format(value, seconds)}/>
    </tr>)}</tbody>
   </table>
  </div> : <p>No {metric} efforts available in these periods. Analyze Strava rides or import original FIT activity files.</p>}
 </section>;
}
