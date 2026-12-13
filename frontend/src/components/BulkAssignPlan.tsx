import type {Athlete, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useRef, useState} from 'react';
import {Send} from 'lucide-react';
import {previewPlanAssignment, publishPlanAssignment, type PlanPreview, type PlanPreviewSession} from '../api/coach';
import {addDays, formatMinutes, shortDate} from './week/weekFormat';
import {dateKey} from '../utils/calendarDates';

const WEEKS_AHEAD = 8;
const field: React.CSSProperties = {background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'9px 10px', borderRadius:'10px'};

function upcomingMondays(): string[] {
 const today = new Date();
 const monday = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7)));
 return Array.from({length: WEEKS_AHEAD}, (_, week) => addDays(monday, 7 * week));
}

const line = (s: PlanPreviewSession) => `${shortDate(s.date)} · ${s.name} · ${formatMinutes(s.duration_minutes)}`;
const toggle = (list: number[], id: number) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];

// Assign one plan to several athletes at once: preview what it adds, replaces
// and keeps on each calendar, choose which athlete-edited sessions to replace,
// then publish. The server refuses a publish if anything changed after the preview.
export default function BulkAssignPlan({athletes, groups, onPublished}: {
 athletes: Athlete[]; groups: WorkoutTemplateGroup[]; onPublished: (summary: string) => void;
}) {
 const [mondays] = useState(upcomingMondays);
 const [groupKey, setGroupKey] = useState('');
 const [weekStart, setWeekStart] = useState(mondays[0]);
 const [chosen, setChosen] = useState<number[]>([]);
 const [preview, setPreview] = useState<PlanPreview | null>(null);
 const [replaceEdited, setReplaceEdited] = useState<number[]>([]);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 // Bumped whenever the choices change, so a preview answered for older choices is dropped.
 const selection = useRef(0);

 // An athlete removed from the roster drops out of the selection, and any
 // preview that included them is no longer the one that would be published.
 const rosterKey = athletes.map(a => a.id).join(',');
 useEffect(() => {
  const onRoster = new Set(athletes.map(a => a.id));
  if (chosen.every(id => onRoster.has(id))) return;
  selection.current += 1;
  setChosen(chosen.filter(id => onRoster.has(id)));
  setPreview(null); setReplaceEdited([]);
 }, [rosterKey]);

 const assignment = {group_key: groupKey, week_start: weekStart, athlete_ids: chosen};
 // Any change to the choices makes the preview out of date.
 const change = (apply: () => void) => { selection.current += 1; apply(); setPreview(null); setReplaceEdited([]); setError(''); };

 // True while the choices are still the ones a request was made for.
 const current = (asked: number) => asked === selection.current;

 // Applies the preview only if the choices it was asked for are still current.
 const loadPreview = async (asked: number) => {
  const result = await previewPlanAssignment(assignment);
  if (!current(asked)) return false;
  setPreview(result);
  setReplaceEdited([]);
  return true;
 };

 const runPreview = async () => {
  const asked = selection.current;
  setBusy(true); setError('');
  try { await loadPreview(asked); }
  catch (err) { if (current(asked)) { setError(err.message); setPreview(null); } }
  finally { setBusy(false); }
 };

 const publish = async () => {
  if (!preview) return;
  const asked = selection.current;
  setBusy(true); setError('');
  try {
   const result = await publishPlanAssignment(assignment, preview.preview_token, replaceEdited);
   const people = result.athletes.length === 1 ? (result.athletes[0].athlete.label ?? result.athletes[0].athlete.name) : `${result.athletes.length} athletes`;
   const failed = result.wahoo_removals_failed;
   const wahoo = failed ? ` ${failed} replaced session${failed === 1 ? ' is' : 's are'} still on Wahoo; we’ll keep trying to remove ${failed === 1 ? 'it' : 'them'}. If Wahoo keeps refusing, the athlete can delete ${failed === 1 ? 'it' : 'them'} in the Wahoo app.` : '';
   onPublished(`Published ${result.plan.name} to ${people}, starting ${shortDate(result.start)}.${wahoo}`);
   setPreview(null); setReplaceEdited([]); setChosen([]);
  } catch (err) {
   if (!current(asked)) return;                 // the coach changed the choices meanwhile
   if (err.status !== 409) { setError(err.message); return; }
   // A calendar or the plan changed after the preview: show the current one instead.
   try {
    if (await loadPreview(asked)) setError('Something changed since the preview. This is the updated preview; check it and publish again.');
   } catch (again) { if (current(asked)) { setError(again.message); setPreview(null); } }
  } finally {
   setBusy(false);
  }
 };

 return (
  <section aria-labelledby="bulk-assign-title" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'25px'}}>
   <h3 id="bulk-assign-title" style={{margin:'0 0 6px', fontSize:'18px'}}>Assign a plan to several athletes</h3>
   <p style={{margin:'0 0 14px', color:'#828d9d', fontSize:'13px'}}>Preview first. Completed sessions and athletes’ own sessions are always kept. Sessions an athlete edited are kept unless you tick them to be replaced.</p>
   <div style={{display:'flex', gap:'10px', flexWrap:'wrap', alignItems:'end'}}>
    <label style={{display:'grid', gap:'4px', fontSize:'12px', color:'#828d9d', flex:'1 1 200px'}}>Plan
     <select value={groupKey} disabled={busy} style={field} onChange={e => change(() => setGroupKey(e.target.value))}>
      <option value="">Choose a plan</option>
      {groups.map(g => <option key={g.key} value={g.key}>{g.name}</option>)}
     </select>
    </label>
    <label style={{display:'grid', gap:'4px', fontSize:'12px', color:'#828d9d'}}>Starting week
     <select value={weekStart} disabled={busy} style={field} onChange={e => change(() => setWeekStart(e.target.value))}>
      {mondays.map(m => <option key={m} value={m}>Mon {shortDate(m)}</option>)}
     </select>
    </label>
   </div>
   <fieldset disabled={busy} style={{border:'none', padding:0, margin:'12px 0 0'}}>
    <legend style={{fontSize:'12px', color:'#828d9d', marginBottom:'6px'}}>Athletes</legend>
    <div style={{display:'flex', gap:'6px 14px', flexWrap:'wrap'}}>
     {athletes.map(a => (
      <label key={a.id} style={{display:'flex', gap:'6px', alignItems:'center', color:'#c7cedb', fontSize:'14px'}}>
       <input type="checkbox" checked={chosen.includes(a.id)} onChange={() => change(() => setChosen(list => toggle(list, a.id)))}/> {a.label ?? a.name}
      </label>
     ))}
    </div>
   </fieldset>
   <div style={{marginTop:'14px'}}>
    <button type="button" className="outline" disabled={busy || !groupKey || chosen.length === 0} onClick={runPreview}>
     {busy && !preview ? 'Previewing…' : 'Preview'}
    </button>
   </div>
   {error && <p role="alert" style={{color:'#ffb84d', margin:'12px 0 0'}}>{error}</p>}

   {preview && (
    <div role="region" aria-label="Assignment preview" style={{marginTop:'16px', borderTop:'1px solid #252e3e', paddingTop:'14px'}}>
     <p style={{margin:'0 0 4px', color:'#c7cedb'}}>
      <strong>{preview.plan.name}</strong>: {shortDate(preview.start)} to {shortDate(preview.end)}. Added for each athlete:
     </p>
     {/* The plan's sessions are the same for every athlete, so they're listed once. */}
     <ul aria-label="Sessions added" style={{margin:'0 0 12px', paddingLeft:'18px', color:'#c7cedb', fontSize:'13px'}}>
      {(preview.athletes[0]?.add ?? []).map(s => <li key={`${s.date}-${s.name}`}>{line(s)}</li>)}
     </ul>
     {preview.athletes.map(entry => (
      <article key={entry.athlete.id} aria-label={entry.athlete.label ?? entry.athlete.name} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'12px', marginBottom:'10px', fontSize:'13px', color:'#c7cedb'}}>
       <strong style={{color:'#f5f7fb'}}>{entry.athlete.label ?? entry.athlete.name}</strong>
       <Group title="Replaced" sessions={entry.replace} empty="Nothing to replace."/>
       {entry.keep_edited.length > 0 && (
        <div style={{marginTop:'8px'}}>
         <span style={{color:'#ffb84d', fontWeight:600}}>Edited by {entry.athlete.label ?? entry.athlete.name}: kept unless ticked</span>
         {entry.keep_edited.map(s => (
          <label key={s.id} style={{display:'flex', gap:'6px', alignItems:'baseline', marginTop:'4px'}}>
           <input type="checkbox" checked={replaceEdited.includes(s.id!)} disabled={busy}
            onChange={() => setReplaceEdited(list => toggle(list, s.id!))}/>
           <span>Replace {line(s)} <span style={{color:'#ffb84d'}}>({(s.changes || []).join(', ')})</span></span>
          </label>
         ))}
        </div>
       )}
       <Group title="Kept: completed" sessions={entry.keep_completed}/>
       <Group title="Kept: athlete’s own or another coach’s" sessions={entry.keep_other}/>
      </article>
     ))}
     <button type="button" disabled={busy} onClick={publish}
      style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 18px', borderRadius:'10px', fontWeight:700, display:'flex', alignItems:'center', gap:'6px'}}>
      <Send size={16}/> {busy ? 'Publishing…' : `Publish to ${preview.athletes.length} athlete${preview.athletes.length === 1 ? '' : 's'}`}
     </button>
    </div>
   )}
  </section>
 );
}

function Group({title, sessions, empty}: {title: string; sessions: PlanPreviewSession[]; empty?: string}) {
 if (sessions.length === 0 && !empty) return null;
 return (
  <div style={{marginTop:'8px'}}>
   <span style={{color:'#828d9d', fontWeight:600}}>{title}</span>
   {sessions.length === 0 ? <p style={{margin:'2px 0 0', color:'#828d9d'}}>{empty}</p> : (
    <ul style={{margin:'2px 0 0', paddingLeft:'18px'}}>{sessions.map(s => <li key={s.id}>{line(s)}</li>)}</ul>
   )}
  </div>
 );
}
