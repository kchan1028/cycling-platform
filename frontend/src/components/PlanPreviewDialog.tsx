import React, {useEffect, useState} from 'react';
import {XCircle} from 'lucide-react';
import BusyButton from './BusyButton';
import {useDialog} from '../hooks/useDialog';
import {dateKey, parseDateKey, shiftDays} from '../utils/calendarDates';
import {blockDay} from '../utils/workoutBlock';
import {applyPlanChange, previewPlanChanges, type AppliedChange, type PlanEdit, type PlanPreview, type PreviewChange,
 type PreviewSession, type PreviewWeek} from '../api/planPreview';
import {appliedMessage, applyOrder, changeText, confirmNotes, conflictText, difference, editList, sessionLine} from '../utils/planPreview';

const field = {background: '#171e2c', border: '1px solid #252e3e', color: '#f5f7fb', padding: '8px 10px', borderRadius: '10px',
 boxSizing: 'border-box' as const, maxWidth: '100%'};
const muted = {color: '#828d9d', fontSize: '13px'};
const cell = {padding: '6px 8px', borderBottom: '1px solid #202837', textAlign: 'right' as const};
const quiet = {background: 'transparent', border: '1px solid #252e3e', color: '#828d9d', padding: '10px 16px', borderRadius: '10px', cursor: 'pointer'};
const strong = {border: 'none', padding: '10px 20px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', color: '#0c1017'};

const fixed = (value: number | null | undefined) => value == null ? '—' : value.toFixed(1);

// The control's value for a session: keep it, move it, skip it, or one of its shorter versions.
function choiceOf(edit?: PlanEdit): string {
 if (!edit) return 'keep';
 return edit.action === 'shorten' ? `shorten:${edit.option}` : edit.action;
}

function defaultMoveDate(session: PreviewSession, last: string): string {
 const next = dateKey(shiftDays(parseDateKey(session.date), 1));
 return next <= last ? next : dateKey(shiftDays(parseDateKey(session.date), -1));
}

function SessionRow({session, edit, preview, disabled, onEdit}: {
 session: PreviewSession; edit?: PlanEdit; preview: PlanPreview; disabled: boolean; onEdit: (edit: PlanEdit | null) => void;
}) {
 const choose = (e: React.ChangeEvent<HTMLSelectElement>) => {
  const value = e.target.value;
  if (value === 'keep') onEdit(null);
  else if (value === 'skip') onEdit({workout_id: session.id, action: 'skip'});
  else if (value === 'move') onEdit({workout_id: session.id, action: 'move', date: defaultMoveDate(session, preview.end)});
  else onEdit({workout_id: session.id, action: 'shorten', option: value.slice('shorten:'.length)});
 };
 const label = `${session.name}, ${blockDay(session.date)}`;
 return (
  <li style={{background: '#171e2c', border: '1px solid #202837', borderRadius: '10px', padding: '10px 12px',
   display: 'flex', flexWrap: 'wrap', gap: '8px 12px', alignItems: 'center', justifyContent: 'space-between'}}>
   <div style={{minWidth: '160px', flex: '1 1 200px'}}>
    <div style={{color: '#f5f7fb', fontWeight: 600}}>{session.name}</div>
    <div style={{color: '#c7cedb', fontSize: '13px'}}>{blockDay(session.date)} · {sessionLine(session)}</div>
   </div>
   <div style={{display: 'flex', flexWrap: 'wrap', gap: '8px'}}>
    <select aria-label={`Change for ${label}`} value={choiceOf(edit)} onChange={choose} disabled={disabled} style={field}>
     <option value="keep">Keep as planned</option>
     <option value="move">Move</option>
     <option value="skip">Skip</option>
     {session.shorten.map(option => (
      <option key={option.key} value={`shorten:${option.key}`}>
       Shorten to {option.minutes} min{option.load == null ? '' : ` (load ${Math.round(option.load)})`}
      </option>
     ))}
    </select>
    {edit?.action === 'move' && (
     <input type="date" aria-label={`New date for ${label}`} value={edit.date} min={preview.start} max={preview.end}
      disabled={disabled} required style={field}
      onChange={e => e.target.value && onEdit({...edit, date: e.target.value})}/>
    )}
   </div>
  </li>
 );
}

function WeekLine({saved, proposed}: {saved: PreviewWeek; proposed: PreviewWeek}) {
 const ramp = (week: PreviewWeek) => week.ramp == null ? '—' : `${week.ramp > 0 ? '+' : week.ramp < 0 ? '−' : ''}${Math.abs(week.ramp).toFixed(1)}${week.steep ? ' (steep)' : ''}`;
 return (
  <li style={{padding: '8px 0', borderBottom: '1px solid #202837'}}>
   <div style={{color: '#f5f7fb', fontWeight: 600}}>{blockDay(saved.start)} to {blockDay(saved.end)}</div>
   <div style={{color: '#c7cedb', fontSize: '13px'}}>
    Load {saved.planned_load} → {proposed.planned_load} · Fitness change {ramp(saved)} → {ramp(proposed)} · Form at the end {fixed(saved.form)} → {fixed(proposed.form)}
   </div>
   {proposed.steep && !saved.steep && <div style={{color: '#ffb84d', fontSize: '13px'}}>Steep ramp with these changes: think about an easier day.</div>}
  </li>
 );
}

function Comparison({preview}: {preview: PlanPreview}) {
 const {saved, proposed} = preview;
 const rows: [string, number | null | undefined, number | null | undefined, number][] = [
  ['Planned load', saved.planned_load, proposed.planned_load, 0],
  ...(preview.history ? [
   [`Fitness on ${blockDay(preview.end)}`, saved.end?.fitness, proposed.end?.fitness, 1],
   ['Fatigue', saved.end?.fatigue, proposed.end?.fatigue, 1],
   ['Form', saved.end?.form, proposed.end?.form, 1],
  ] as [string, number | undefined, number | undefined, number][] : []),
 ];
 const noEstimate = preview.sessions.filter(s => s.load == null);
 return (
  <section aria-label="Saved plan and changes compared" style={{marginTop: '18px'}}>
   <div style={{overflowX: 'auto'}}>
    <table style={{width: '100%', borderCollapse: 'collapse', color: '#f5f7fb', fontSize: '14px'}}>
     <caption style={{...muted, textAlign: 'left', marginBottom: '6px'}}>Next four weeks, {blockDay(preview.start)} to {blockDay(preview.end)}</caption>
     <thead>
      <tr><th scope="col" style={{...cell, textAlign: 'left'}}></th><th scope="col" style={cell}>Saved plan</th>
       <th scope="col" style={cell}>With changes</th><th scope="col" style={cell}>Difference</th></tr>
     </thead>
     <tbody>
      {rows.map(([name, before, after, decimals]) => (
       <tr key={name}>
        <th scope="row" style={{...cell, textAlign: 'left', fontWeight: 400, color: '#c7cedb'}}>{name}</th>
        <td style={cell}>{decimals ? fixed(before) : before ?? '—'}</td>
        <td style={cell}>{decimals ? fixed(after) : after ?? '—'}</td>
        <td style={cell}>{difference(before, after, decimals)}</td>
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   {preview.history && saved.start ? (
    <p style={{...muted, margin: '8px 0 0'}}>
     Both start from your recorded rides: fitness {saved.start.fitness.toFixed(1)}, fatigue {saved.start.fatigue.toFixed(1)} and
     form {saved.start.form.toFixed(1)} yesterday. Form is fitness minus fatigue.
    </p>
   ) : (
    <p role="status" style={{...muted, margin: '8px 0 0'}}>
     No recorded rides yet, so only planned load is compared. Fitness, fatigue and form need your ride history.
    </p>
   )}
   {noEstimate.length > 0 && (
    <p style={{color: '#ffb84d', fontSize: '13px', margin: '8px 0 0'}}>
     No load estimate for {noEstimate.map(s => `${s.name} (${blockDay(s.date)})`).join(', ')}, so {noEstimate.length === 1 ? 'it adds' : 'they add'} nothing to these numbers.
    </p>
   )}
   {preview.history && (
    <>
     <h4 style={{color: '#f5f7fb', margin: '14px 0 2px', fontSize: '15px'}}>Week by week: saved plan → with changes</h4>
     <ul style={{listStyle: 'none', padding: 0, margin: 0}}>
      {saved.weeks.map((week, i) => <WeekLine key={week.start} saved={week} proposed={proposed.weeks[i]}/>)}
     </ul>
    </>
   )}
  </section>
 );
}

function ChangeList({changes}: {changes: PreviewChange[]}) {
 return (
  <ul style={{margin: '8px 0 0', paddingLeft: '18px', color: '#c7cedb', fontSize: '14px'}}>
   {changes.map(c => (
    <li key={c.workout_id}>{changeText(c)}{c.conflict && <span style={{color: '#ffb84d'}}> · {conflictText(c)}</span>}</li>
   ))}
  </ul>
 );
}

// Try moving, skipping or shortening the next four weeks' sessions and compare the training load with the saved
// plan. Nothing is saved until the rider confirms; each change is then saved through its usual edit.
export default function PlanPreviewDialog({onClose, onApplied}: {onClose: () => void; onApplied: (message: string) => void}) {
 const [edits, setEdits] = useState<Record<number, PlanEdit>>({});
 const [preview, setPreview] = useState<{key: string; data: PlanPreview} | null>(null);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [notice, setNotice] = useState('');
 const [confirming, setConfirming] = useState(false);
 const [busy, setBusy] = useState(false);
 const dialogRef = useDialog(true, () => { if (!busy) onClose(); });
 const list = editList(edits);
 const key = JSON.stringify(list);

 useEffect(() => {
  const controller = new AbortController();
  setLoading(true); setError('');
  previewPlanChanges(JSON.parse(key), controller.signal)
   .then(data => setPreview({key, data}))
   .catch(err => { if (!controller.signal.aborted) setError(err.message); })
   .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  return () => controller.abort();
 }, [key]);

 const current = preview?.key === key ? preview.data : null;
 const shown = preview?.data ?? null;
 const edit = (id: number) => (next: PlanEdit | null) => {
  setNotice(''); setConfirming(false);
  setEdits(all => {
   const copy = {...all};
   if (next) copy[id] = next; else delete copy[id];
   return copy;
  });
 };

 const apply = async () => {
  if (!current) return;
  setBusy(true); setError(''); setNotice('');
  try {
   // Worked out again first: if the saved plan changed since, the rider sees the new numbers before anything is saved.
   const fresh = await previewPlanChanges(list);
   if (fresh.plan_token !== current.plan_token) {
    setPreview({key, data: fresh});
    setConfirming(false);
    setNotice('Your plan changed since this preview. Check the numbers again, then confirm.');
    return;
   }
   const applied: {change: PreviewChange; result: AppliedChange}[] = [];
   let failed: {change: PreviewChange; error: string} | undefined;
   for (const change of applyOrder(fresh.changes)) {
    try { applied.push({change, result: await applyPlanChange(change)}); }
    catch (err) { failed = {change, error: err.message}; break; }
   }
   onApplied(appliedMessage(applied, failed));
  } catch (err) {
   setError(err.message);
   setConfirming(false);
  } finally {
   setBusy(false);
  }
 };

 return (
  <div style={{position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '12px'}}>
   <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="plan-preview-title" tabIndex={-1}
    style={{background: '#121823', border: '1px solid #252e3e', borderRadius: '18px', padding: '20px', maxWidth: '720px', width: '100%',
     maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', boxSizing: 'border-box'}}>
    <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '12px'}}>
     <div>
      <h3 id="plan-preview-title" style={{margin: 0, fontSize: '20px', color: '#f5f7fb'}}>Preview plan changes</h3>
      <small style={{color: '#828d9d'}}>Try moving, skipping or shortening sessions in the next four weeks. Nothing is saved until you confirm.</small>
     </div>
     <button type="button" aria-label="Close" onClick={onClose} disabled={busy} style={{background: 'transparent', border: 'none', color: '#828d9d', cursor: 'pointer'}}>
      <XCircle size={20}/>
     </button>
    </div>

    {!shown && loading && <p role="status" style={muted}>Loading your next four weeks…</p>}
    {!shown && error && <p role="status" style={{color: '#ffb84d'}}>{error}</p>}

    {shown && !confirming && (
     <>
      {shown.sessions.length === 0 ? (
       <p style={{color: '#c7cedb'}}>No planned sessions in the next four weeks to change.</p>
      ) : (
       <ul aria-label="Planned sessions" style={{listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '8px'}}>
        {shown.sessions.map(session => (
         <SessionRow key={session.id} session={session} edit={edits[session.id]} preview={shown} disabled={busy}
          onEdit={edit(session.id)}/>
        ))}
       </ul>
      )}
      <p role="status" style={{...muted, minHeight: '1em', margin: '10px 0 0'}}>{loading ? 'Updating the preview…' : ''}</p>
      {notice && <p role="alert" style={{color: '#ffb84d', margin: '8px 0 0'}}>{notice}</p>}
      {error && (
       <p role="alert" style={{color: '#ff9090', margin: '8px 0 0'}}>
        {error} <button type="button" className="outline" onClick={() => { setEdits({}); setNotice(''); }}>Start again</button>
       </p>
      )}
      {/* The last preview stays on screen, faded, until the one for the current choices arrives. */}
      <div aria-busy={!current} style={{opacity: current ? 1 : 0.5}}><Comparison preview={current ?? shown}/></div>
      {current && current.changes.some(c => c.conflict) && (
       <div style={{marginTop: '12px'}}>
        <p style={{...muted, margin: 0}}>Availability:</p>
        <ChangeList changes={current.changes.filter(c => c.conflict)}/>
       </div>
      )}
      <div style={{display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', marginTop: '18px'}}>
       <button type="button" onClick={onClose} disabled={busy} style={quiet}>Discard</button>
       <button type="button" onClick={() => setConfirming(true)} disabled={busy || !current || !current.changes.length}
        style={{...strong, background: '#8ecbff'}}>
        Review {current?.changes.length ? `${current.changes.length} ` : ''}change{current?.changes.length === 1 ? '' : 's'}
       </button>
      </div>
     </>
    )}

    {current && confirming && (
     <section aria-label="Confirm changes">
      <h4 style={{color: '#f5f7fb', margin: '0 0 4px', fontSize: '16px'}}>Save these changes to your plan?</h4>
      <ChangeList changes={current.changes}/>
      {confirmNotes(current.changes).map(note => <p key={note} style={{...muted, margin: '8px 0 0'}}>{note}</p>)}
      <p style={{color: '#c7cedb', fontSize: '14px', margin: '10px 0 0'}}>
       Planned load {current.saved.planned_load} → {current.proposed.planned_load}
       {current.history && current.saved.end && current.proposed.end
        ? `; form on ${blockDay(current.end)} ${current.saved.end.form.toFixed(1)} → ${current.proposed.end.form.toFixed(1)}.` : '.'}
      </p>
      {error && <p role="alert" style={{color: '#ff9090', margin: '8px 0 0'}}>{error}</p>}
      <div style={{display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', marginTop: '18px'}}>
       <button type="button" onClick={() => setConfirming(false)} disabled={busy} style={quiet}>Back</button>
       <BusyButton type="button" onClick={apply} aria-busy={busy} disabled={busy} style={{...strong, background: '#9cff78'}}>
        Save {current.changes.length} change{current.changes.length === 1 ? '' : 's'}
       </BusyButton>
      </div>
     </section>
    )}
   </div>
  </div>
 );
}
