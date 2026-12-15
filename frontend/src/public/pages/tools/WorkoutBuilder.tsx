import BusyButton from '../../../components/BusyButton';
import type {CanonicalStructure} from '../../../types/types';
import React, {useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import StructuredWorkoutEditor from '../../../components/workout/StructuredWorkoutEditor';
import WorkoutStepChart from '../../../components/workout/WorkoutStepChart';
import {formatSeconds} from '../../../components/workout/workoutFormat';
import {AccountCta, AdSlot, NextSteps, PageHead, PublicLayout} from '../../components';
import {track} from '../../analytics';
import {downloadPublicFit} from '../../publicApi';
import {pageMeta} from '../../site';
import {estimateLoad, EXAMPLES, POWER_ZONES} from '../../training-data';

const meta = pageMeta('/tools/workout-builder/');
const PRESETS = ['classic', 'threshold', 'vo2', 'endurance', 'sprints', 'critSurges', 'recovery', 'openWarmup'];
const clone = (s: CanonicalStructure): CanonicalStructure => structuredClone(s);

export default function WorkoutBuilder() {
 const [name, setName] = useState(EXAMPLES.classic.name);
 const [structure, setStructure] = useState<CanonicalStructure>(() => clone(EXAMPLES.classic.structure));
 const [preset, setPreset] = useState('classic');
 const [ftpText, setFtpText] = useState('');
 const [status, setStatus] = useState<{tone: 'ok' | 'error'; text: string} | null>(null);
 const [busy, setBusy] = useState(false);
 const started = useRef(false);

 const ftp = Number(ftpText) >= 50 && Number(ftpText) <= 700 ? Number(ftpText) : null;
 const estimate = estimateLoad(structure);

 const edit = (next: CanonicalStructure) => {
  setStructure(next);
  setPreset('');
  if (!started.current) { started.current = true; track('calculator_started', {tool: 'workout_builder'}); }
 };

 const loadPreset = (key: string) => {
  setPreset(key);
  setName(EXAMPLES[key].name);
  setStructure(clone(EXAMPLES[key].structure));
  setStatus(null);
  track('workout_example_viewed', {example: key});
 };

 const download = async () => {
  setBusy(true); setStatus(null);
  try {
   await downloadPublicFit(name || 'Workout', structure);
   track('fit_downloaded', {source: 'workout_builder'});
   track('calculator_completed', {tool: 'workout_builder'});
   setStatus({tone: 'ok', text: 'FIT workout file downloaded to this device. Copy it to your Garmin Edge’s Garmin/NewFiles folder over USB.'});
  } catch (err) {
   setStatus({tone: 'error', text: err.message});
  } finally { setBusy(false); }
 };

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Build a structured ride from warmup, work, recovery, repeat and cooldown steps. See its profile, estimate its training load, and download it as a FIT workout file — free, with no account or subscription."/>
   <div className="wrap" style={{paddingTop: 28}}>
    <div className="chips" role="group" aria-label="Start from an example">
     {PRESETS.map(key => (
      <button key={key} type="button" className="chip" aria-pressed={preset === key} onClick={() => loadPreset(key)}>{EXAMPLES[key].name}</button>
     ))}
    </div>
   </div>
   <div className="wrap tool" style={{paddingTop: 0}}>
    <div className="embedded-editor">
     <div className="field">
      <label htmlFor="wname">Workout name</label>
      <input id="wname" value={name} maxLength={40} onChange={e => setName(e.target.value)} style={{maxWidth: '100%'}}/>
     </div>
     <StructuredWorkoutEditor value={structure} onChange={edit} ftp={ftp}/>
    </div>

    <div className="tool-results">
     <div className="result" aria-live="polite">
      <div className="stat-row">
       <div><span>Duration</span><strong>{estimate ? formatSeconds(estimate.seconds) : 'Lap-based'}</strong></div>
       <div><span>Avg. intensity</span><strong>{estimate?.intensity ? `${Math.round(estimate.intensity * 100)}%` : '—'}</strong></div>
       <div><span>Est. load</span><strong>{estimate?.load ?? '—'}</strong></div>
      </div>
      <WorkoutStepChart structure={structure} ftp={ftp}/>
      {estimate && estimate.byZone.size > 0 && (
       <div style={{marginTop: 14}}>
        <span className="small muted">Time by zone</span>
        <div style={{display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', marginTop: 6}}>
         {POWER_ZONES.filter(z => estimate.byZone.get(z.zone)).map(z => (
          <div key={z.zone} title={`${z.zone} ${z.name}: ${formatSeconds(estimate.byZone.get(z.zone)!)}`} style={{flexGrow: estimate.byZone.get(z.zone), background: z.color}}/>
         ))}
        </div>
        <p className="small muted num" style={{margin: '6px 0 0'}}>
         {POWER_ZONES.filter(z => estimate.byZone.get(z.zone)).map(z => `${z.zone} ${formatSeconds(estimate.byZone.get(z.zone)!)}`).join(' · ')}
        </p>
       </div>
      )}
     </div>
     <div className="field" style={{marginBottom: 0}}>
      <label htmlFor="bftp">Your FTP (optional)</label>
      <input id="bftp" type="number" min={50} max={700} placeholder="Shows targets in watts" value={ftpText} onChange={e => setFtpText(e.target.value)}/>
     </div>
     <div style={{display: 'flex', gap: 10, flexWrap: 'wrap'}}>
      <BusyButton type="button" className="btn btn-primary" onClick={download} aria-busy={busy} disabled={busy || structure.steps.length === 0}>{busy ? 'Generating…' : 'Download FIT workout'}</BusyButton>
      <AccountCta className="btn btn-ghost" event="tool_to_signup">Save it to a training plan</AccountCta>
     </div>
     {status && <p role={status.tone === 'error' ? 'alert' : 'status'} style={{margin: 0, color: status.tone === 'error' ? '#ffb84d' : '#c7cedb'}} className="small">{status.text}</p>}
     <p className="small muted" style={{margin: 0}}>Downloading creates a file on this device only; nothing is sent to Garmin, Wahoo or any account, and the workout isn’t stored.</p>
    </div>
   </div>

   <div className="wrap">
    <div className="prose">
     <h2 id="how">How to use it</h2>
     <ol>
      <li>Start from an example or add steps with the buttons under the editor.</li>
      <li>Give each step a duration — time, distance, or “lap button” to end it yourself — and a target.</li>
      <li>Use <strong>Repeat block</strong> for intervals; change the count instead of copying steps.</li>
      <li>Download the FIT workout and copy it to your bike computer (<Link to="/guides/export-workout-to-garmin/">how to get it onto a Garmin Edge</Link>).</li>
     </ol>

     <h2 id="interpret">Reading the results</h2>
     <ul>
      <li><strong>Duration</strong> adds up every timed step, including repeats. Distance or lap-based steps make it open-ended.</li>
      <li><strong>Average intensity</strong> is the time-weighted average of the %FTP targets (range midpoints). Ride files measure a finished ride with <Link to="/guides/normalized-power/">normalized power</Link> instead, which comes out higher for interval sessions.</li>
      <li><strong>Estimated load</strong> is hours × intensity² × 100 per step, summed — a training-stress-style estimate that assumes you ride each step at its target. It is shown only when every step is timed with a %FTP target.</li>
     </ul>

     <h2 id="limits">Limitations</h2>
     <ul>
      <li>Load estimates use planned targets, not your ride; real efforts vary.</li>
      <li>FIT has no ramp step, so ramps are exported as a steady low–high range.</li>
      <li>Heart-rate and zone targets rely on the zones and maximum heart rate set on your device.</li>
      <li>We have verified the file format against Garmin’s specification; how a particular device displays names and notes varies.</li>
     </ul>

     <h2 id="method">Methodology</h2>
     <p>
      The builder uses the same structured-workout model and FIT exporter as the SurgeIQ Lab app. Files are written with Garmin’s official
      FIT SDK as FIT <em>workout</em> files (file type “workout”), not activity files. See <Link to="/guides/fit-workout-files/" data-track="fit_info_viewed">what’s inside a FIT workout file</Link>.
     </p>

     <NextSteps items={[
      {to: '/guides/read-a-structured-workout/', label: 'Reading a structured workout', why: 'Notation, ranges, ramps and repeats.'},
      {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Turn %FTP targets into watts.'},
      {to: '/guides/fit-workout-files/', label: 'FIT workout files', why: 'How your download is built.', event: 'fit_info_viewed'},
      {to: '/guides/ftp-test/', label: 'Build an FTP test', why: 'The 20-minute and 8-minute tests as workouts.'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
