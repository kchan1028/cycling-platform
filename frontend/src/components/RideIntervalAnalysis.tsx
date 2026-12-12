import React, {useState} from 'react';
import {analyzeRide, type RecordedAverage, type RideInterval} from '../api/rideAnalysis';
import {formatCadence, formatDuration, formatTarget, KIND_LABEL} from './workout/workoutFormat';

function RecordedMetric({value, unit}: {value: RecordedAverage | null; unit: string}) {
 if (!value) return <span title="No samples">—</span>;
 return <><span>{value.average} {unit}</span><br/><small>{value.samples} {value.samples === 1 ? 'sample' : 'samples'}</small></>;
}

export function RideIntervalResults({intervals, resultsSource, onFocus}: {
 intervals: RideInterval[];
 resultsSource: string;
 onFocus?: (start: number, duration: number) => void;
}) {
 return (
    <div className="ride-interval-results" role="region" aria-label="Interval comparison">
     <table className="ride-interval-table" role="table">
      <caption>
       {resultsSource} sample averages within each planned window. A dash means there were no samples for that metric.
      </caption>
      <thead role="rowgroup">
       <tr role="row">
        <th scope="col" role="columnheader">Planned step</th>
        <th scope="col" role="columnheader">Planned target</th>
        <th scope="col" role="columnheader">Actual power</th>
        <th scope="col" role="columnheader">Actual HR</th>
        <th scope="col" role="columnheader">Actual cadence</th>
       </tr>
      </thead>
      <tbody role="rowgroup">
       {intervals.map(({step, start_seconds, actual}, index) => (
        <tr key={start_seconds} role="row">
         <th scope="row" role="rowheader" className="ride-interval-step">
          {onFocus && step.duration.type === 'time'
           ? <button className="ride-interval-focus" type="button" onClick={() => {
            if (step.duration.type === 'time') onFocus(start_seconds, step.duration.seconds);
           }}>{index + 1}. {step.label || KIND_LABEL[step.kind]}</button>
           : <span>{index + 1}. {step.label || KIND_LABEL[step.kind]}</span>}
          <small>{formatDuration(step)}</small>
         </th>
         <td role="cell" className="ride-interval-target">
          <span className="ride-interval-mobile-label" aria-hidden="true">Planned target</span>
          <span>{formatTarget(step.target, step.ramp)}</span>{step.cadence && <><br/>{formatCadence(step)}</>}
         </td>
         <td role="cell"><span className="ride-interval-mobile-label" aria-hidden="true">Power</span><RecordedMetric value={actual.power} unit="W"/></td>
         <td role="cell"><span className="ride-interval-mobile-label" aria-hidden="true">Heart rate</span><RecordedMetric value={actual.heart_rate} unit="bpm"/></td>
         <td role="cell"><span className="ride-interval-mobile-label" aria-hidden="true">Cadence</span><RecordedMetric value={actual.cadence} unit="rpm"/></td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
 );
}

export default function RideIntervalAnalysis({rideId, workoutId, canAnalyzeStrava}: {
 rideId: number;
 workoutId: number;
 canAnalyzeStrava: boolean;
}) {
 const [file, setFile] = useState<File | null>(null);
 const [intervals, setIntervals] = useState<RideInterval[]>([]);
 const [pending, setPending] = useState<'strava' | 'fit' | null>(null);
 const [resultsSource, setResultsSource] = useState('');
 const [error, setError] = useState('');

 async function analyze(source: 'strava' | File) {
  if (pending) return;
  setPending(source === 'strava' ? 'strava' : 'fit');
  setError('');
  setIntervals([]);
  try {
   setIntervals(await analyzeRide(rideId, workoutId, source));
   setResultsSource(source === 'strava' ? 'Strava' : 'FIT');
  } catch (err) {
   setError(err.message);
  } finally {
   setPending(null);
  }
 }

 return (
  <section aria-labelledby="ride-interval-title" style={{marginTop:'16px', borderTop:'1px solid #252e3e', paddingTop:'14px'}}>
   <h4 id="ride-interval-title" style={{margin:'0 0 6px'}}>Interval analysis</h4>
   <p style={{margin:'0 0 10px', color:'#c7cedb', fontSize:'13px'}}>
    Intervals start at the beginning of the recording, and pauses can shift later intervals.
   </p>
   {canAnalyzeStrava && (
    <button type="button" disabled={pending !== null} onClick={() => void analyze('strava')} style={{marginBottom:'10px'}}>
     {pending === 'strava' ? 'Loading Strava samples…' : 'Analyze from Strava'}
    </button>
   )}
   <details className="ride-detail-disclosure ride-analysis-fit" open={!canAnalyzeStrava}>
    <summary tabIndex={0}>Analyze a FIT recording</summary>
    <form onSubmit={event => {
     event.preventDefault();
     if (file) void analyze(file);
    }}>
     <label htmlFor="ride-analysis-fit">Ride FIT file</label>
     <small style={{color:'#c7cedb'}}>Use the original ride FIT file.</small>
     <input id="ride-analysis-fit" type="file" accept=".fit" disabled={pending !== null} style={{maxWidth:'100%'}}
      onChange={event => {
       setFile(event.target.files?.[0] ?? null);
       setIntervals([]);
       setError('');
      }}/>
     <div><button type="submit" disabled={!file || pending !== null}>{pending === 'fit' ? 'Analyzing…' : 'Analyze FIT file'}</button></div>
    </form>
   </details>
   {error && <p role="alert" style={{color:'#ff9090'}}>{error}</p>}
   <div role="status" style={{marginTop:'8px', fontSize:'13px'}}>
    {intervals.length > 0 && `${intervals.length} intervals analyzed`}
   </div>
   {intervals.length > 0 && (
    <RideIntervalResults intervals={intervals} resultsSource={resultsSource}/>
   )}
  </section>
 );
}
