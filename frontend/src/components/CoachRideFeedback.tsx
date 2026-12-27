import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {addRideFeedback, deleteRideFeedback, getCoachedAthleteRides, updateRideFeedback, type CoachedRide} from '../api/coach';
import {formatRideDuration} from '../sections/TrainingCalendar';

const MAX_CHARS = 2000;
const fieldStyle: React.CSSProperties = {width:'100%', minHeight:'70px', padding:'8px', border:'1px solid #313b4c', borderRadius:'8px', background:'#171e2c', color:'#f5f7fb', font:'inherit', fontSize:'14px', boxSizing:'border-box'};

// The athlete's recent rides, where the coach leaves feedback the athlete reads on the ride.
export default function CoachRideFeedback({athleteId, athleteName, viewerId}: {athleteId: number; athleteName: string; viewerId?: number}) {
 const [rides, setRides] = useState<CoachedRide[] | null>(null);
 const [error, setError] = useState('');

 useEffect(() => {
  let current = true;
  setRides(null); setError('');
  getCoachedAthleteRides(athleteId).then(list => { if (current) setRides(list); }).catch(err => { if (current) setError(err.message); });
  return () => { current = false; };
 }, [athleteId]);

 const updateRide = (rideId: number, change: (ride: CoachedRide) => CoachedRide) =>
  setRides(list => list && list.map(ride => ride.id === rideId ? change(ride) : ride));

 return (
  <section aria-labelledby="recent-rides-title" style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginTop:'20px'}}>
   <h3 id="recent-rides-title" style={{margin:'0 0 4px'}}>Recent rides</h3>
   <p style={{margin:'0 0 12px', color:'#828d9d', fontSize:'13px'}}>Feedback you leave shows on the ride in {athleteName}’s calendar.</p>
   {error && <p role="alert" style={{color:'#ff9090'}}>{error}</p>}
   {!rides && !error && <p style={{color:'#828d9d'}}>Loading…</p>}
   {rides?.length === 0 && <p style={{color:'#828d9d'}}>No rides imported yet.</p>}
   {rides?.map(ride => (
    <RideFeedbackItem key={ride.id} athleteId={athleteId} ride={ride} viewerId={viewerId}
     onChange={change => updateRide(ride.id, change)}/>
   ))}
  </section>
 );
}

function RideFeedbackItem({athleteId, ride, viewerId, onChange}: {
 athleteId: number; ride: CoachedRide; viewerId?: number; onChange: (change: (ride: CoachedRide) => CoachedRide) => void;
}) {
 const [draft, setDraft] = useState('');
 const [editing, setEditing] = useState<{id: number; body: string} | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const started = new Date(ride.started_at);
 const power = ride.normalized_power ?? ride.avg_power;

 const run = async (action: () => Promise<void>) => {
  setBusy(true); setError('');
  try { await action(); } catch (err) { setError(err.message); } finally { setBusy(false); }
 };
 const add = () => run(async () => {
  const note = await addRideFeedback(athleteId, ride.id, draft);
  onChange(r => ({...r, feedback: [...r.feedback, note]}));
  setDraft('');
 });
 const save = () => editing && run(async () => {
  const note = await updateRideFeedback(athleteId, ride.id, editing.id, editing.body);
  onChange(r => ({...r, feedback: r.feedback.map(n => n.id === note.id ? note : n)}));
  setEditing(null);
 });
 const remove = (noteId: number) => run(async () => {
  await deleteRideFeedback(athleteId, ride.id, noteId);
  onChange(r => ({...r, feedback: r.feedback.filter(n => n.id !== noteId)}));
 });

 return (
  <details aria-label={ride.name} style={{borderTop:'1px solid #252e3e', padding:'10px 0'}}>
   <summary style={{cursor:'pointer', color:'#c7cedb', fontSize:'14px', overflowWrap:'anywhere'}}>
    <strong style={{color:'#f5f7fb'}}>{ride.name}</strong> · {started.toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short'})}
    {' '}· {formatRideDuration(ride.duration_seconds)}{ride.distance_km ? ` · ${ride.distance_km.toFixed(1)} km` : ''}{power ? ` · ${Math.round(power)} W` : ''}
    {ride.feedback.length > 0 && <span style={{color:'#ffb84d'}}> · {ride.feedback.length} note{ride.feedback.length === 1 ? '' : 's'}</span>}
   </summary>
   <div style={{display:'grid', gridTemplateColumns:'minmax(0,1fr)', overflowWrap:'anywhere', gap:'8px', marginTop:'10px'}}>
    {ride.has_page && <Link to={`/coaching/${athleteId}/rides/${ride.id}`} style={{fontSize:'13px', justifySelf:'start'}}>
     Open ride page<span className="sr-only"> for {ride.name}</span></Link>}
    {ride.feedback.map(note => editing?.id === note.id ? (
     <div key={note.id} style={{display:'grid', gap:'6px'}}>
      <label htmlFor={`edit-${note.id}`} style={{fontSize:'12px', color:'#828d9d'}}>Edit your feedback</label>
      <textarea id={`edit-${note.id}`} value={editing.body} maxLength={MAX_CHARS} disabled={busy} style={fieldStyle}
       onChange={event => setEditing({id: note.id, body: event.target.value})}/>
      <div style={{display:'flex', gap:'6px'}}>
       <button type="button" disabled={busy || !editing.body.trim()} onClick={save}>Save</button>
       <button type="button" className="outline" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
      </div>
     </div>
    ) : (
     <blockquote key={note.id} style={{margin:0, padding:'8px 10px', background:'#171e2c', borderRadius:'8px', fontSize:'14px', color:'#e6eaf2', whiteSpace:'pre-wrap'}}>
      {note.body}
      <footer style={{marginTop:'4px', color:'#828d9d', fontSize:'12px', display:'flex', gap:'8px', flexWrap:'wrap', alignItems:'center'}}>
       {note.author_name ?? note.coach_name}, {new Date(note.created_at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})}
       {note.coach_id === viewerId && !note.from_rider && (
        <>
         <button type="button" className="outline" disabled={busy || editing !== null} onClick={() => setEditing({id: note.id, body: note.body})}>Edit</button>
         <button type="button" className="outline" disabled={busy} onClick={() => remove(note.id)}>Delete</button>
        </>
       )}
      </footer>
     </blockquote>
    ))}
    <label htmlFor={`feedback-${ride.id}`} style={{fontSize:'12px', color:'#828d9d'}}>Feedback on {ride.name}</label>
    <textarea id={`feedback-${ride.id}`} value={draft} maxLength={MAX_CHARS} disabled={busy} style={fieldStyle}
     placeholder="What went well, what to change next time" onChange={event => setDraft(event.target.value)}/>
    {error && <p role="alert" style={{margin:0, color:'#ff9090', fontSize:'13px'}}>{error}</p>}
    <div><button type="button" disabled={busy || !draft.trim()} onClick={add}>{busy ? 'Saving…' : 'Send feedback'}</button></div>
   </div>
  </details>
 );
}
