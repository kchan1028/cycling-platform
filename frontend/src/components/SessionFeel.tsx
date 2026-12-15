import BusyButton from './BusyButton';
import React, {useRef, useState} from 'react';
import {saveSessionFeel} from '../api/rideAnalysis';
import './sessionFeel.css';

const SCALE: Record<number, string> = {
 1: 'Very easy', 2: 'Easy', 3: 'Easy', 4: 'Steady', 5: 'Steady', 6: 'Hard', 7: 'Hard', 8: 'Very hard', 9: 'Very hard', 10: 'Maximal',
};

// How hard the session felt (RPE 1-10) and a comment for the coach. The rider
// edits it; a coach reads it. It sets the load of a session without power or heart rate.
export default function SessionFeel({rideId, rpe, comment, coachView, onSaved}: {
 rideId: string; rpe: number | null | undefined; comment: string | undefined; coachView: boolean;
 onSaved?: (rpe: number | null) => void;
}) {
 const [saved, setSaved] = useState({rpe: rpe ?? null, comment: comment ?? ''});
 const [draftRpe, setDraftRpe] = useState(saved.rpe?.toString() ?? '');
 const [draftComment, setDraftComment] = useState(saved.comment);
 const [saving, setSaving] = useState(false);
 const [status, setStatus] = useState('');
 const chipsRef = useRef<HTMLDivElement>(null);

 if (coachView) {
  if (saved.rpe === null && !saved.comment) return null;
  return (
   <section className="ride-analysis-panel" aria-labelledby="ride-page-feel">
    <h2 id="ride-page-feel">How it felt</h2>
    {saved.rpe !== null && <p>RPE {saved.rpe} of 10, {SCALE[saved.rpe].toLowerCase()}</p>}
    {saved.comment && <blockquote style={{overflowWrap:'anywhere'}}>{saved.comment}</blockquote>}
   </section>
  );
 }

 const save = async (event: React.FormEvent) => {
  event.preventDefault();
  setSaving(true); setStatus('');
  try {
   const result = await saveSessionFeel(rideId, draftRpe ? Number(draftRpe) : null, draftComment);
   setSaved({rpe: result.rpe, comment: result.rider_comment});
   setDraftRpe(result.rpe?.toString() ?? '');
   setDraftComment(result.rider_comment);
   onSaved?.(result.rpe);
   setStatus('Saved.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setSaving(false);
  }
 };

 const rating = draftRpe ? Number(draftRpe) : null;
 const changed = rating !== saved.rpe || draftComment !== saved.comment;

 return (
  <section className="ride-analysis-panel session-feel" aria-labelledby="ride-page-feel">
   <h2 id="ride-page-feel">How did it feel?</h2>
   <p className="session-feel-hint">Your coach sees this. Effort also sets the load of a ride without power or heart rate.</p>
   <form onSubmit={save}>
    <fieldset disabled={saving} className="session-feel-fields">
     <legend className="sr-only">Rate this session</legend>
     <fieldset className="session-feel-scale">
      <legend>
       <span>Effort (RPE)</span>
       <span className="session-feel-readout" aria-hidden="true">
        {rating ? `${rating} · ${SCALE[rating]}` : 'Not rated'}
       </span>
      </legend>
      <div className="session-feel-chips" ref={chipsRef}>
       {Object.entries(SCALE).map(([value, label]) => (
        <label key={value} className="session-feel-chip" data-level={value}>
         <input type="radio" name={`rpe-${rideId}`} value={value} checked={draftRpe === value}
          aria-label={`${value}, ${label.toLowerCase()}`} onChange={e => setDraftRpe(e.target.value)}/>
         <span aria-hidden="true">{value}</span>
        </label>
       ))}
      </div>
      <div className="session-feel-ends" aria-hidden="true"><span>Very easy</span><span>Maximal</span></div>
      {draftRpe && <button type="button" className="session-feel-clear" onClick={() => {
       setDraftRpe('');
       chipsRef.current?.querySelector('input')?.focus();
      }}>Clear rating</button>}
     </fieldset>
     <label className="session-feel-comment">
      <span>Comment for your coach</span>
      <textarea maxLength={500} rows={3} value={draftComment} placeholder="Legs, sleep, fuelling, anything that went wrong"
       onChange={e => setDraftComment(e.target.value)}/>
      <span className="session-feel-count" aria-hidden="true">{draftComment.length}/500</span>
     </label>
     <div className="session-feel-actions">
      <BusyButton type="submit" aria-busy={saving} disabled={!changed}>{saving ? 'Saving…' : 'Save'}</BusyButton>
      <p aria-live="polite">{status}</p>
     </div>
    </fieldset>
   </form>
  </section>
 );
}
