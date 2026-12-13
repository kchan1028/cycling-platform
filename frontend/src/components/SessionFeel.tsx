import React, {useState} from 'react';
import {saveSessionFeel} from '../api/rideAnalysis';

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

 return (
  <section className="ride-analysis-panel" aria-labelledby="ride-page-feel">
   <h2 id="ride-page-feel">How did it feel?</h2>
   <form onSubmit={save}>
    <fieldset disabled={saving} style={{border:'none', margin:0, padding:0, display:'grid', gap:'10px'}}>
     <legend className="sr-only">Rate this session</legend>
     <label style={{display:'grid', gap:'4px'}}>Effort (RPE)
      <select value={draftRpe} onChange={e => setDraftRpe(e.target.value)}>
       <option value="">Not rated</option>
       {Object.entries(SCALE).map(([value, label]) => <option key={value} value={value}>{value}, {label.toLowerCase()}</option>)}
      </select>
     </label>
     <label style={{display:'grid', gap:'4px'}}>Comment for your coach
      <textarea maxLength={500} rows={3} value={draftComment} placeholder="Legs, sleep, fuelling, anything that went wrong"
       onChange={e => setDraftComment(e.target.value)} style={{resize:'vertical'}}/>
     </label>
     <div><button type="submit">{saving ? 'Saving…' : 'Save'}</button></div>
    </fieldset>
   </form>
   <p aria-live="polite" style={{margin: status ? '8px 0 0' : 0}}>{status}</p>
  </section>
 );
}
