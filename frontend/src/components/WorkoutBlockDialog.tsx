import React, {useState} from 'react';
import {XCircle} from 'lucide-react';
import BusyButton from './BusyButton';
import {useDialog} from '../hooks/useDialog';
import {dateKey, parseDateKey, shiftDays, weekDays} from '../utils/calendarDates';
import {applyWorkoutBlock, previewWorkoutBlock, type BlockMode, type BlockPreview, type BlockResult} from '../api/workoutBlocks';
import {blockActionLabel, blockConflictText, blockDay, blockPreviewSummary, SKIP_REASON} from '../utils/workoutBlock';

const field = {width: '100%', background: '#171e2c', border: '1px solid #252e3e', color: '#f5f7fb', padding: '10px 12px',
 borderRadius: '10px', boxSizing: 'border-box' as const};
const label = {fontSize: '12px', color: '#828d9d', display: 'block', marginBottom: '4px'};

// Move or copy every planned workout in a date range to a new start date: preview, then confirm.
// athleteId: a coached athlete's calendar (their active coach); omitted: the rider's own.
export default function WorkoutBlockDialog({calendarDate, athleteId, onClose, onApplied}: {
 calendarDate: Date;
 athleteId?: number;
 onClose: () => void;
 onApplied: (result: BlockResult) => void;
}) {
 const monday = weekDays(calendarDate)[0];
 const [mode, setMode] = useState<BlockMode>('move');
 const [start, setStart] = useState(dateKey(monday));
 const [end, setEnd] = useState(dateKey(shiftDays(monday, 6)));
 const [newStart, setNewStart] = useState(dateKey(shiftDays(monday, 7)));
 const [preview, setPreview] = useState<BlockPreview | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const dialogRef = useDialog(true, () => { if (!busy) onClose(); });

 // Any change to the choices makes the preview stale.
 const change = (set: (value: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
  set(e.target.value); setPreview(null); setError('');
 };

 const handlePreview = async (e: React.FormEvent) => {
  e.preventDefault();
  setBusy(true); setError('');
  try { setPreview(await previewWorkoutBlock({mode, start, end, new_start: newStart}, athleteId)); }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 const handleApply = async () => {
  if (!preview) return;
  setBusy(true); setError('');
  try { onApplied(await applyWorkoutBlock(preview, athleteId)); }
  catch (err) { setError(err.message); setPreview(null); }
  finally { setBusy(false); }
 };

 const newEnd = start && end && newStart
  ? dateKey(shiftDays(parseDateKey(newStart), Math.round((parseDateKey(end).getTime() - parseDateKey(start).getTime()) / 864e5)))
  : '';

 return (
  <div style={{position:'fixed', inset:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:'16px'}}>
   <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="workout-block-title" tabIndex={-1}
    style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'560px', width:'100%', maxHeight:'calc(100vh - 32px)', overflowY:'auto', boxSizing:'border-box'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'16px'}}>
     <div>
      <h3 id="workout-block-title" style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Move or copy workouts</h3>
      <small style={{color:'#828d9d'}}>Every planned workout in the dates you pick keeps its order, spacing and targets.</small>
     </div>
     <button type="button" aria-label="Close" onClick={onClose} disabled={busy} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
      <XCircle size={20}/>
     </button>
    </div>

    <form onSubmit={handlePreview}>
     {/* Locked while a request is out, so a reply always matches the choices on screen. */}
     <fieldset disabled={busy} style={{border:'none', padding:0, margin:0, minWidth:0}}>
     <fieldset style={{border:'none', padding:0, margin:'0 0 12px', display:'flex', gap:'16px'}}>
      <legend style={label}>What to do</legend>
      {(['move', 'copy'] as const).map(value => (
       <label key={value} style={{color:'#f5f7fb', display:'flex', gap:'6px', alignItems:'center'}}>
        <input type="radio" name="block-mode" value={value} checked={mode === value}
         onChange={() => { setMode(value); setPreview(null); setError(''); }}/>
        {value === 'move' ? 'Move' : 'Copy'}
       </label>
      ))}
     </fieldset>
     <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(140px, 1fr))', gap:'12px'}}>
      <label><span style={label}>From</span><input type="date" required value={start} onChange={change(setStart)} style={field}/></label>
      <label><span style={label}>To</span><input type="date" required value={end} min={start} onChange={change(setEnd)} style={field}/></label>
      <label><span style={label}>New start date</span><input type="date" required value={newStart} onChange={change(setNewStart)} style={field}/></label>
     </div>
     </fieldset>
     {newEnd && <p style={{color:'#828d9d', fontSize:'13px', margin:'10px 0 0'}}>New dates: {blockDay(newStart)} to {blockDay(newEnd)}.</p>}
     {!preview && (
      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px', marginTop:'18px'}}>
       <button type="button" onClick={onClose} disabled={busy} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>Cancel</button>
       <BusyButton type="submit" aria-busy={busy} disabled={busy}
        style={{background:'#8ecbff', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
        Preview
       </BusyButton>
      </div>
     )}
    </form>

    {error && <p role="alert" style={{color:'#ff9090', margin:'14px 0 0'}}>{error}</p>}

    {preview && (
     <section aria-label="Preview" style={{marginTop:'18px'}}>
      <p style={{color:'#f5f7fb', margin:'0 0 10px', fontWeight:600}}>
       {blockPreviewSummary(preview)}
      </p>
      {preview.placements.length > 0 && (
       <ul style={{listStyle:'none', padding:0, margin:0, display:'grid', gap:'8px'}}>
        {preview.placements.map(p => (
         <li key={p.id} style={{background:'#171e2c', border:'1px solid #202837', borderRadius:'10px', padding:'10px 12px'}}>
          <div style={{color:'#f5f7fb', fontWeight:600}}>{p.name}{p.is_draft && <span style={{color:'#828d9d', fontWeight:400}}> · draft</span>}</div>
          <div style={{color:'#c7cedb', fontSize:'13px'}}>{blockDay(p.date)} → <strong style={{color:'#8ecbff'}}>{blockDay(p.new_date)}</strong></div>
          {p.existing.length > 0 && (
           <div style={{color:'#828d9d', fontSize:'13px'}}>Already that day: {p.existing.map(e => e.name).join(', ')}</div>
          )}
          {p.conflict && <div style={{color:'#ffb84d', fontSize:'13px'}}>{blockConflictText(p.conflict)}</div>}
         </li>
        ))}
       </ul>
      )}
      {preview.skipped.length > 0 && (
       <div style={{marginTop:'12px'}}>
        <p style={{color:'#828d9d', fontSize:'13px', margin:'0 0 4px'}}>Left in place:</p>
        <ul style={{margin:0, paddingLeft:'18px', color:'#c7cedb', fontSize:'13px'}}>
         {preview.skipped.map(s => <li key={s.id}>{s.name}, {blockDay(s.date)} ({SKIP_REASON[s.reason] || s.reason})</li>)}
        </ul>
       </div>
      )}
      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px', marginTop:'18px'}}>
       <button type="button" onClick={onClose} disabled={busy} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>Cancel</button>
       <BusyButton type="button" onClick={handleApply} aria-busy={busy} disabled={busy || !preview.placements.length}
        style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
        {blockActionLabel(preview.mode, preview.placements.length)}
       </BusyButton>
      </div>
     </section>
    )}
   </div>
  </div>
 );
}
