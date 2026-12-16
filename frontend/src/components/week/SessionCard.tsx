import type {PlanSession, TrainingWeekResponse} from '../../types/types';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import BikeComputerPanel from '../BikeComputerPanel';
import WorkoutStepChart from '../workout/WorkoutStepChart';
import {conflictText} from '../../utils/dateAvailability';
import {complianceText, COMPLIANCE_LABEL} from '../../utils/workoutCompliance';
import {adjustSession, applySessionSwap, getSessionSwaps, type SessionAction, type SessionSwap} from '../../api/trainingWeek';
import {editOptions, formatMinutes, REPLACE_OPTIONS, sessionLine, shortDate} from './weekFormat';
import SessionHistory from '../SessionHistory';
import RuleNote from '../RuleNote';

type Panel = 'view' | 'why' | 'edit' | 'swap' | 'export' | null;

function Guidance({session}: {session: PlanSession}) {
 const g = session.guidance;
 const rows = [['Device target', g.primary], ['Heart rate', g.hr], ['Power', g.power], ['RPE', g.rpe], ['Talk test', g.talk], ['Camp', g.camp]]
  .filter(([, value]) => value);
 if (!rows.length) return null;
 return (
  <dl className="wk-facts" style={{marginTop:'10px'}}>
   {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
 );
}

function Exercises({session}: {session: PlanSession}) {
 return (
  <>
   <table className="wk-table">
    <thead><tr><th>Exercise</th><th>Sets × reps</th><th>Rest</th></tr></thead>
    <tbody>{session.exercises?.map(e => <tr key={e.name}><td>{e.name}</td><td>{e.sets} × {e.reps}</td><td>{e.rest}</td></tr>)}</tbody>
   </table>
   <p style={{margin:'8px 0 0'}}>Warm up 5 min first. Effort RPE {String(session.params.rpe || '')}. Breathe through every rep — no breath-holding, no lifting to failure.</p>
  </>
 );
}

function Editor({session, days, onChange}: {session: PlanSession; days: {date: string; weekday: string}[]; onChange: (r: TrainingWeekResponse) => void}) {
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [minutes, setMinutes] = useState(String(session.params.duration_min ?? session.duration_minutes));
 const options = editOptions(session);
 const run = async (action: SessionAction, value?: string | number) => {
  if (action === 'delete' && !window.confirm(`Delete “${session.title}”?`)) return;
  setBusy(true); setError('');
  try { onChange(await adjustSession(session.id, action, value)); }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };
 return (
  <fieldset className="wk-edit" disabled={busy}>
   <legend className="sr-only">Edit {session.title}</legend>
   <label>Move to
    <select value={session.date} onChange={e => run('move', e.target.value)}>
     {days.map(d => <option key={d.date} value={d.date}>{d.weekday} {shortDate(d.date)}</option>)}
    </select>
   </label>
   {options.duration && (
    <form className="wk-row" onSubmit={e => { e.preventDefault(); run('duration', Number(minutes)); }}>
     <label>Duration <input type="number" min={20} max={360} step={5} value={minutes} onChange={e => setMinutes(e.target.value)} style={{width:'80px'}}/> min</label>
     <button type="submit">Update</button>
    </form>
   )}
   {options.reps && (
    <div className="wk-row"><span>Intervals: {String(session.params.reps)}</span>
     <button type="button" onClick={() => run('reps', -1)} aria-label="One fewer interval">−1</button>
     <button type="button" onClick={() => run('reps', 1)} aria-label="One more interval">+1</button>
    </div>
   )}
   {options.intensity && (
    <div className="wk-row"><span>Intensity{Number(session.params.intensity) ? ` (${Number(session.params.intensity) > 0 ? '+' : ''}${session.params.intensity} step)` : ''}</span>
     <button type="button" onClick={() => run('intensity', -1)}>Easier</button>
     <button type="button" onClick={() => run('intensity', 1)}>Harder</button>
    </div>
   )}
   {options.replace && (
    <label>Replace with
     <select value="" onChange={e => e.target.value && run('replace', e.target.value)}>
      <option value="">Choose a workout…</option>
      {REPLACE_OPTIONS.filter(o => o.value !== session.session_type).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
     </select>
    </label>
   )}
   <div className="wk-row">
    {options.rest && <button type="button" onClick={() => run('rest')}>Make it a rest day</button>}
    <button type="button" onClick={() => run('delete')}>Delete</button>
   </div>
   <p style={{margin:0}}>Changes rebuild the structured workout, so the next Garmin download matches.</p>
   {error && <p role="alert" style={{color:'#ff9090', margin:0}}>{error}</p>}
  </fieldset>
 );
}

const SWAP_LABEL = {fit: 'Fit the day', shorter: 'Shorter', easier: 'Easier', moved: 'Another day'};

// Ready-made swaps that keep the session's purpose, each with the week's planned load before and after.
// Applying one is an ordinary edit, so the week reloads with it.
function Swaps({session, onChange}: {session: PlanSession; onChange: (r: TrainingWeekResponse) => void}) {
 const [swaps, setSwaps] = useState<SessionSwap[] | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 // Bumped after a swap is applied, so the options are worked out again from the changed session.
 const [version, setVersion] = useState(0);
 useEffect(() => {
  let current = true;
  setSwaps(null);
  getSessionSwaps(session.id).then(list => { if (current) setSwaps(list); })
   .catch(err => { if (current) setError(`Couldn’t load swaps: ${err.message}`); });
  return () => { current = false; };
 }, [session.id, version]);
 const apply = async (swap: SessionSwap) => {
  setBusy(true); setError('');
  try {
   onChange(await applySessionSwap(session.id, swap));
   setVersion(v => v + 1);
  }
  catch (err) {
   // A swap that no longer fits: say so and show the ones that do now.
   setError(err.message);
   setVersion(v => v + 1);
  }
  finally { setBusy(false); }
 };
 if (!swaps) return error ? <p role="alert" className="wk-warn">{error}</p> : <p className="wk-hint">Loading swaps…</p>;
 if (!swaps.length) return <>{error && <p role="alert" className="wk-warn">{error}</p>}
  <p className="wk-hint">No swap keeps this session’s purpose this week.</p></>;
 return <>{error && <p role="alert" className="wk-warn">{error}</p>}<ul className="wk-swaps">
  {swaps.map(swap => <li key={swap.kind}>
   <strong>{SWAP_LABEL[swap.kind]}</strong>: {swap.detail} ({formatMinutes(swap.minutes)}).
   {' '}Week’s planned load {swap.week_load_before} → {swap.week_load_after}.
   {' '}<button type="button" disabled={busy} onClick={() => apply(swap)}>Swap</button>
  </li>)}
 </ul></>;
}

export default function SessionCard({session, days, onChange}: {session: PlanSession; days: {date: string; weekday: string}[]; onChange: (r: TrainingWeekResponse) => void}) {
 const [panel, setPanel] = useState<Panel>(null);
 const toggle = (next: Panel) => setPanel(panel === next ? null : next);
 const strength = session.workout_type === 'Strength';
 const tab = (key: Exclude<Panel, null>, label: string) => (
  <button type="button" aria-expanded={panel === key} onClick={() => toggle(key)}>{label}</button>
 );
 return (
  <div className="wk-session">
   <h3>
    {session.title}
    {session.hard && <span className="wk-tag is-hard">Hard</span>}
    {session.status === 'completed' && <span className="wk-tag is-done">Done</span>}
    {session.status === 'missed' && <span className="wk-tag is-missed">Not recorded</span>}
    {session.edited && <span className="wk-tag">Edited</span>}
    {session.source === 'manual' && <span className="wk-tag" title="Scheduled by you in Calendar">Your workout</span>}
    {session.compliance && session.compliance.state !== 'missed' && session.compliance.state !== 'done' &&
     <span className={`wk-tag compliance-${session.compliance.state}`}>{COMPLIANCE_LABEL[session.compliance.state]}</span>}
   </h3>
   {session.compliance && session.compliance.state !== 'missed' && session.compliance.state !== 'done' &&
    <p className="wk-line">{complianceText(session.compliance)}</p>}
   <p className="wk-line">{sessionLine(session)}</p>
   {session.limiter && <p className="wk-line">{session.limiter}</p>}
   {session.limiter && session.limiter_how && <RuleNote confirmed={session.limiter_confirmed}><p>{session.limiter_how}</p></RuleNote>}
   {session.conflict && (
    <p className="wk-line wk-warn" role="status">
     Needs review: {conflictText(session.conflict)}
     {' '}{session.source === 'manual' ? 'Change it in Calendar.' : 'Use Swap to move or shorten it, or rebuild the week.'}
    </p>
   )}
   {session.fueling && session.status === 'planned' && (
    <p className="wk-line">Fuel: {session.fueling.per_hour} g carbohydrate an hour, about {session.fueling.total} g in all</p>
   )}
   {session.completed && (
    <p className="wk-line" style={{color:'#9cff78'}}>
     Completed: {session.completed.name} · {formatMinutes(session.completed.minutes)}
     {' '}({session.completed.difference_minutes >= 0 ? '+' : ''}{session.completed.difference_minutes} min vs plan)
     {session.completed.avg_hr ? ` · ${Math.round(session.completed.avg_hr)} bpm avg` : ''}
     {session.completed.avg_watts ? ` · ${Math.round(session.completed.avg_watts)} W avg` : ''}
     <span className="wk-src strava">Strava</span>
    </p>
   )}
   <div className="wk-actions">
    {(session.structure || strength) && tab('view', 'View workout')}
    {session.why && tab('why', 'Why this workout?')}
    {session.session_type && tab('edit', 'Edit')}
    {session.status === 'planned' && session.session_type && !['rest', 'strength'].includes(session.session_type) && tab('swap', 'Swap')}
    {session.exportable && tab('export', 'Export to Garmin')}
    {session.source === 'manual' && <Link to="/calendar">Edit in Calendar</Link>}
   </div>
   {panel === 'view' && (
    <div className="wk-panel">
     {strength ? <Exercises session={session}/> : session.structure && <WorkoutStepChart structure={session.structure}/>}
     <Guidance session={session}/>
     <SessionHistory workoutId={session.id}/>
    </div>
   )}
   {panel === 'why' && (
    <div className="wk-panel">
     <p style={{margin:0}}>{session.why} <span className="wk-src coach">Coach</span></p>
     {session.purpose && <p style={{margin:'8px 0 0', color:'#828d9d'}}>Purpose: {session.purpose}</p>}
     {session.edited && session.original && (
      <p style={{margin:'8px 0 0', color:'#ffb84d'}}>You changed this session; the reason above was written for “{session.original.title}”.</p>
     )}
    </div>
   )}
   {panel === 'edit' && <div className="wk-panel"><Editor session={session} days={days} onChange={onChange}/></div>}
   {panel === 'swap' && <div className="wk-panel"><Swaps session={session} onChange={onChange}/></div>}
   {panel === 'export' && <div className="wk-panel" style={{padding:0, border:0}}><BikeComputerPanel workoutId={session.id}/></div>}
  </div>
 );
}
