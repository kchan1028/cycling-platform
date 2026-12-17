import {useId, useState} from 'react';
import {saveCoachExplanation, type CoachExplanation, type CoachExplanationTopic} from '../api/goals';
import BusyButton from './BusyButton';
import './coachExplanationNote.css';

const MAX_CHARS = 500;
const PLACEHOLDER: Record<CoachExplanationTopic, string> = {
 goal: 'Why this target and date, e.g. the race it builds toward',
 limiter: 'What the limiter sessions are for, e.g. the climbs they prepare for',
};

// A coach's short note on the goal or the power profile limiter, with who wrote it and when. The rider and their
// active coaches read it; with athleteId (the coach's view) any active coach can write, change or remove it.
export default function CoachExplanationNote({topic, note, athleteId, goalRevision, onChange, onStale}: {
 topic: CoachExplanationTopic; note: CoachExplanation | null; athleteId?: number;
 // The goal note is saved against the goal the coach sees, never one set since.
 goalRevision?: string;
 // goalRevision is the goal the save was made against, so a late reply never lands on a goal set since.
 onChange: (note: CoachExplanation | null, goalRevision?: string) => void;
 // A save refused because another coach changed the note: reload it so the newer note is seen first.
 onStale: () => void;
}) {
 const id = useId();
 const [draft, setDraft] = useState<string | null>(null);
 // The note's version when the form opened: the save is made against it, never a newer one fetched since.
 const [draftVersion, setDraftVersion] = useState<string | null>(null);
 const [draftGoal, setDraftGoal] = useState<string | undefined>(undefined);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const coachView = athleteId !== undefined;
 if (!note && !coachView) return null;

 const save = async (body: string) => {
  setBusy(true); setError('');
  try { onChange(await saveCoachExplanation(athleteId!, topic, body, draftVersion, draftGoal), draftGoal); setDraft(null); }
  catch (err) {
   setError(err.message);
   if (err.status === 409) { setDraft(null); onStale(); }
  } finally { setBusy(false); }
 };
 const edit = () => { setError(''); setDraftVersion(note?.updated_at ?? null); setDraftGoal(goalRevision); setDraft(note?.body ?? ''); };
 const label = topic === 'goal' ? 'Coach’s note on this goal' : 'Coach’s note on the limiter';

 return <div className="coach-explanation" role="group" aria-labelledby={`${id}-title`}>
  <p className="chart-kind" id={`${id}-title`}>{label}</p>
  {note && draft === null && <>
   <p className="coach-explanation-body">{note.body}</p>
   <p className="coach-explanation-by">{note.by_you ? 'You' : note.by ?? 'A former coach'}, {
    new Date(note.updated_at).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'})}</p>
  </>}
  {coachView && (draft === null
   ? <button type="button" className="outline" disabled={busy} onClick={edit}>{note ? 'Change note' : 'Add a note'}</button>
   : <form onSubmit={event => { event.preventDefault(); save(draft); }}>
    <label htmlFor={`${id}-body`}>{note ? 'Change the note' : 'Note for your athlete'} ({MAX_CHARS - draft.length} characters left)</label>
    <textarea id={`${id}-body`} rows={3} maxLength={MAX_CHARS} value={draft} disabled={busy} placeholder={PLACEHOLDER[topic]}
     onChange={event => setDraft(event.target.value)}/>
    <div className="coach-explanation-actions">
     <BusyButton type="submit" aria-busy={busy} disabled={busy || !draft.trim()}>Save note</BusyButton>
     <button type="button" className="outline" disabled={busy} onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
     {note && <button type="button" className="outline" disabled={busy} onClick={() => save('')}>Remove note</button>}
    </div>
   </form>)}
  {error && <p role="alert" className="coach-explanation-error">{error}</p>}
 </div>;
}
