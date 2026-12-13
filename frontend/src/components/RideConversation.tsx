import React, {useState} from 'react';
import type {RideFeedbackNote} from '../types/types';
import {deleteReply, replyToCoach} from '../api/rideAnalysis';

const MAX_CHARS = 2000;

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});

// The conversation between the athlete and each coach about this ride, one thread
// per coach, oldest first. The athlete replies and deletes their own replies; a
// coach reads it here and writes from the coaching page.
export default function RideConversation({rideId, notes, coachView, replyCoachIds = []}: {
 rideId: string; notes: RideFeedbackNote[]; coachView: boolean; replyCoachIds?: number[];
}) {
 const [messages, setMessages] = useState(notes);
 const [drafts, setDrafts] = useState<Record<number, string>>({});
 const [busy, setBusy] = useState(false);
 const [status, setStatus] = useState('');
 if (!messages.length) return null;

 const threads = new Map<number, RideFeedbackNote[]>();
 for (const note of messages) {
  const key = note.coach_id ?? 0;
  threads.set(key, [...(threads.get(key) ?? []), note]);
 }

 const send = async (coachId: number) => {
  const body = (drafts[coachId] ?? '').trim();
  if (!body) return;
  setBusy(true); setStatus('');
  try {
   const reply = await replyToCoach(rideId, coachId, body);
   setMessages(current => [...current, reply]);
   setDrafts(current => ({...current, [coachId]: ''}));
   setStatus('Reply sent.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setBusy(false);
  }
 };

 const remove = async (note: RideFeedbackNote) => {
  setBusy(true); setStatus('');
  try {
   await deleteReply(rideId, note.id);
   setMessages(current => current.filter(message => message.id !== note.id));
   setStatus('Reply deleted.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setBusy(false);
  }
 };

 return (
  <section className="ride-analysis-panel" aria-labelledby="ride-page-feedback">
   <h2 id="ride-page-feedback">Coach feedback</h2>
   {[...threads.entries()].map(([coachId, thread]) => (
    <div key={coachId} style={{display:'grid', gap:'8px', marginBottom:'12px'}}>
     {thread.map(note => (
      <blockquote key={note.id} style={{margin:0, whiteSpace:'pre-wrap', overflowWrap:'anywhere',
       ...(note.from_rider ? {borderLeftColor:'#8ecbff'} : {})}}>
       {note.body}
       <footer>
        <span>{note.author_name ?? note.coach_name}</span>, <time dateTime={note.created_at}>{when(note.created_at)}</time>
        {!coachView && note.from_rider && (
         <> · <button type="button" className="outline" disabled={busy} onClick={() => remove(note)}>Delete</button></>
        )}
       </footer>
      </blockquote>
     ))}
     {!coachView && replyCoachIds.includes(coachId) && (
      <form onSubmit={event => { event.preventDefault(); send(coachId); }} style={{display:'grid', gap:'6px'}}>
       <label htmlFor={`reply-${coachId}`}>Reply to {thread[0].coach_name}</label>
       <textarea id={`reply-${coachId}`} rows={2} maxLength={MAX_CHARS} disabled={busy} value={drafts[coachId] ?? ''}
        onChange={event => setDrafts(current => ({...current, [coachId]: event.target.value}))}/>
       <div><button type="submit" disabled={busy || !(drafts[coachId] ?? '').trim()}>{busy ? 'Sending…' : 'Send reply'}</button></div>
      </form>
     )}
    </div>
   ))}
   <p aria-live="polite" style={{margin:0}}>{status}</p>
  </section>
 );
}
