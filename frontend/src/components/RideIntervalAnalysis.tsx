import React, {useState} from 'react';
import {analyzeRideFit, type RecordedAverage, type RideInterval} from '../api/rideAnalysis';
import {formatCadence, formatDuration, formatTarget, KIND_LABEL} from './workout/workoutFormat';

function RecordedMetric({value, unit}: {value: RecordedAverage | null; unit: string}) {
 if (!value) return <span>—</span>;
 return <><span>{value.average} {unit}</span><br/><small>{value.samples} {value.samples === 1 ? 'sample' : 'samples'}</small></>;
}

export default function RideIntervalAnalysis({rideId, workoutId}: {rideId: number; workoutId: number}) {
 const [file, setFile] = useState<File | null>(null);
 const [intervals, setIntervals] = useState<RideInterval[]>([]);
 const [pending, setPending] = useState(false);
 const [error, setError] = useState('');

 async function analyze(event: React.FormEvent) {
  event.preventDefault();
  if (!file || pending) return;
  setPending(true);
  setError('');
  setIntervals([]);
  try {
   setIntervals(await analyzeRideFit(rideId, workoutId, file));
  } catch (err) {
   setError(err.message);
  } finally {
   setPending(false);
  }
 }

 return (
  <section aria-labelledby="ride-interval-title" style={{marginTop:'16px', borderTop:'1px solid #252e3e', paddingTop:'14px'}}>
   <h4 id="ride-interval-title" style={{margin:'0 0 6px'}}>Interval analysis</h4>
   <p style={{margin:'0 0 10px', color:'#c7cedb', fontSize:'13px'}}>
    Use the original ride FIT file. Intervals start at the beginning of the recording, and pauses can shift later intervals. The file is used for this comparison only.
   </p>
   <form onSubmit={analyze} style={{display:'grid', gap:'8px'}}>
    <label htmlFor="ride-analysis-fit">Ride FIT file</label>
    <input id="ride-analysis-fit" type="file" accept=".fit" disabled={pending} style={{maxWidth:'100%'}}
     onChange={event => {
      setFile(event.target.files?.[0] ?? null);
      setIntervals([]);
      setError('');
     }}/>
    <div><button type="submit" disabled={!file || pending}>{pending ? 'Analyzing…' : 'Analyze FIT file'}</button></div>
   </form>
   {error && <p role="alert" style={{color:'#ff9090'}}>{error}</p>}
   <div role="status" style={{marginTop:'8px', fontSize:'13px'}}>
    {intervals.length > 0 && `${intervals.length} intervals analyzed`}
   </div>
   {intervals.length > 0 && (
    <div style={{overflowX:'auto'}} role="region" aria-label="Interval comparison" tabIndex={0}>
     <table className="wk-table" style={{minWidth:'420px'}}>
      <caption style={{textAlign:'left', color:'#c7cedb', padding:'8px 0'}}>
       Recorded averages within each planned window. A dash means there were no samples for that metric.
      </caption>
      <thead>
       <tr>
        <th scope="col">Planned step</th>
        <th scope="col">Planned target</th>
        <th scope="col">Actual power</th>
        <th scope="col">Actual HR</th>
        <th scope="col">Actual cadence</th>
       </tr>
      </thead>
      <tbody>
       {intervals.map(({step, start_seconds, actual}, index) => (
        <tr key={start_seconds}>
         <th scope="row">{index + 1}. {step.label || KIND_LABEL[step.kind]}<br/>{formatDuration(step)}</th>
         <td>{formatTarget(step.target, step.ramp)}{step.cadence && <><br/>{formatCadence(step)}</>}</td>
         <td><RecordedMetric value={actual.power} unit="W"/></td>
         <td><RecordedMetric value={actual.heart_rate} unit="bpm"/></td>
         <td><RecordedMetric value={actual.cadence} unit="rpm"/></td>
        </tr>
       ))}
      </tbody>
     </table>
    </div>
   )}
  </section>
 );
}
