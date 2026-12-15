import BusyButton from './BusyButton';
import React, {useState} from 'react';
import {analyzeRide, type IntervalSensor, type IntervalTargetTime, type RecordedAverage, type RideInterval} from '../api/rideAnalysis';
import {elapsedTime} from '../utils/rideFormat';
import {formatCadence, formatDuration, formatTarget, KIND_LABEL} from './workout/workoutFormat';

const SENSORS: {metric: IntervalSensor; label: string; unit: string}[] = [
 {metric: 'power', label: 'Power', unit: 'W'},
 {metric: 'heart_rate', label: 'Heart rate', unit: 'bpm'},
 {metric: 'cadence', label: 'Cadence', unit: 'rpm'},
];

function durationLabel(seconds: number) {
 if (seconds >= 60) return elapsedTime(Math.round(seconds));
 if (seconds > 0 && seconds < 0.1) return '<0.1 s';
 return `${Math.round(seconds * 10) / 10} s`;
}

function TargetTime({time}: {time: IntervalTargetTime}) {
 if (!('within_seconds' in time)) {
  return <small>{time.status === 'missing_settings' ? 'Target settings unavailable' : 'No usable sensor time'}</small>;
 }
 const parts = [
  {key: 'below', label: 'Below', seconds: time.below_seconds},
  {key: 'within', label: 'In target', seconds: time.within_seconds},
  {key: 'above', label: 'Above', seconds: time.above_seconds},
 ];
 return <div className="ride-target-time">
  <div className="ride-target-bar" aria-hidden="true">
   {parts.map(({key, seconds}) => <span key={key} className={key} style={{flexGrow: seconds}}/>)}
  </div>
  <dl className="ride-target-times">
   {parts.map(({key, label, seconds}) => <div key={key}>
    <dt>{label}</dt><dd>{durationLabel(seconds)}</dd>
   </div>)}
  </dl>
  {time.status === 'low_coverage' && <small className="ride-target-low-coverage">Low coverage</small>}
 </div>;
}

function RecordedMetric({value, unit, recorded, duration, targetTime}: {
 value: RecordedAverage | null; unit: string; recorded?: number; duration?: number; targetTime?: IntervalTargetTime;
}) {
 return <>
  {value ? <span>{value.average} {unit}</span> : <span aria-label="No samples">—</span>}
  {recorded !== undefined && duration ? <small>{Math.floor(100 * recorded / duration)}% coverage</small> :
   value && <small>{value.samples} {value.samples === 1 ? 'sample' : 'samples'}</small>}
  {targetTime && <>
   {recorded !== undefined && <small>{durationLabel(recorded)} recorded</small>}
   <TargetTime time={targetTime}/>
  </>}
 </>;
}

export function RideIntervalResults({intervals, resultsSource, onFocus, elapsed}: {
 intervals: RideInterval[];
 resultsSource: string;
 elapsed?: number;
 onFocus?: (start: number, duration: number) => void;
}) {
 const hasCoverage = intervals.some(interval => interval.recorded_seconds);
 const hasTargetTimes = intervals.some(interval => Object.keys(interval.target_time ?? {}).length);
 const hasRamp = hasTargetTimes && intervals.some(interval => interval.step.ramp);
 const hasSingleTarget = intervals.some(({step, target_time}) => {
  if (step.cadence && step.cadence.low === step.cadence.high &&
   target_time?.cadence && 'within_seconds' in target_time.cadence) return true;
  if (step.ramp || !('low' in step.target) || step.target.low !== step.target.high) return false;
  const time = step.target.type.startsWith('power_') ? target_time?.power : target_time?.heart_rate;
  return !!time && 'within_seconds' in time;
 });
 return (
    <div className="ride-interval-results" role="region" aria-label="Interval comparison">
     <table className="ride-interval-table" role="table">
      <caption>
       {resultsSource} sample averages within each planned window. A dash means there were no samples for that metric.
       {hasCoverage && ' Pauses and gaps reduce sensor coverage.'}
       {hasTargetTimes && ' Low coverage means less than half of the step had usable readings.'}
       {hasRamp && ' A ramp counts power within 5% of its target at each point.'}
       {hasSingleTarget && ' Single-value targets allow 5% for power, 3 bpm for heart rate, and 3 rpm for cadence.'}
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
       {intervals.map(({step, start_seconds, actual, recorded_seconds, target_time, recording_end}, index) => {
        const duration = step.duration.type === 'time' ? step.duration.seconds : undefined;
        const endedEarly = recording_end || (elapsed !== undefined && duration !== undefined && start_seconds + duration > elapsed
         ? (start_seconds >= elapsed ? 'before_step' : 'during_step') : undefined);
        return <tr key={start_seconds} role="row">
         <th scope="row" role="rowheader" className="ride-interval-step">
          {onFocus && duration !== undefined && (elapsed === undefined || start_seconds < elapsed)
           ? <button className="ride-interval-focus" type="button" onClick={() => onFocus(start_seconds, duration)}>{index + 1}. {step.label || KIND_LABEL[step.kind]}</button>
           : <span>{index + 1}. {step.label || KIND_LABEL[step.kind]}</span>}
          <small>{formatDuration(step)}{elapsed !== undefined && ` · ${elapsedTime(start_seconds)}`}</small>
          {endedEarly && <small>{endedEarly === 'before_step' ? 'After recording' : 'Recording ended early'}</small>}
         </th>
         <td role="cell" className="ride-interval-target">
          <span className="ride-interval-mobile-label" aria-hidden="true">Planned target</span>
          <span>{formatTarget(step.target, step.ramp)}</span>{step.cadence && <><br/>{formatCadence(step)}</>}
         </td>
         {SENSORS.map(({metric, label, unit}) => <td key={metric} role="cell">
          <span className="ride-interval-mobile-label" aria-hidden="true">{label}</span>
          <RecordedMetric value={actual[metric]} unit={unit} recorded={recorded_seconds?.[metric]}
           duration={duration} targetTime={target_time?.[metric]}/>
         </td>)}
        </tr>
       })}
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
    <BusyButton type="button" aria-busy={pending === 'strava'} disabled={pending !== null} onClick={() => void analyze('strava')} style={{marginBottom:'10px'}}>
     {pending === 'strava' ? 'Loading Strava samples…' : 'Analyze from Strava'}
    </BusyButton>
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
     <div><BusyButton type="submit" aria-busy={pending === 'fit'} disabled={!file || pending !== null}>{pending === 'fit' ? 'Analyzing…' : 'Analyze FIT file'}</BusyButton></div>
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
