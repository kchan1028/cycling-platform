import React, {useEffect, useRef, useState} from 'react';
import {deletePastGoal, getPastGoals, type PastGoal, type PastGoalsReply} from '../api/goals';
import {formatGoalValue, goalLine, pastGoalOutcome, shortDate} from '../utils/goalProgress';

// Goals that were removed or replaced, as they stood when they closed. The rider can delete them; an active coach
// (athleteId set) sees them with the rider's training data consent. refreshKey changes whenever the current goal
// does, so a goal just closed shows up.
export default function PastGoals({athleteId, athleteName, refreshKey}: {athleteId?: number; athleteName?: string; refreshKey: string}) {
 const coachView = athleteId !== undefined;
 const [reply, setReply] = useState<PastGoalsReply | null>(null);
 const [loadFailed, setLoadFailed] = useState(false);
 // Deleted here, so a list fetched before the delete finished never brings one back.
 const deleted = useRef(new Set<number>());

 useEffect(() => {
  let current = true;
  setLoadFailed(false);
  getPastGoals(athleteId).then(value => {
   if (current) setReply(value.goals ? {...value, goals: value.goals.filter(past => !deleted.current.has(past.id))} : value);
  }).catch(() => { if (current) setLoadFailed(true); });
  return () => { current = false; };
 }, [athleteId, refreshKey]);

 if (loadFailed) return <p role="status" className="goal-progress-note">Past goals couldn’t be loaded.</p>;
 if (!reply) return null;
 if (reply.goals === null) {
  return <p className="goal-progress-note">Past goals show once {athleteName ?? 'the athlete'} gives training data consent.</p>;
 }
 if (!reply.goals.length) return null;
 const removed = (id: number) => {
  deleted.current.add(id);
  setReply(latest => latest && latest.goals ? {...latest, goals: latest.goals.filter(past => past.id !== id)} : latest);
 };
 return <details className="past-goals">
  <summary>Past goals ({reply.goals.length})</summary>
  <p className="goal-progress-note">Goals {coachView ? 'removed or replaced' : 'you or your coach removed or replaced'}, as they stood
   then. {coachView ? `Only ${athleteName ?? 'the athlete'} and their coaches see them.` : 'Only you and your coach see them.'}</p>
  <ul>{reply.goals.map(past => <PastGoalItem key={past.id} past={past} coachView={coachView} onDeleted={() => removed(past.id)}/>)}</ul>
 </details>;
}

function PastGoalItem({past, coachView, onDeleted}: {past: PastGoal; coachView: boolean; onDeleted: () => void}) {
 const [asking, setAsking] = useState(false);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const remove = async () => {
  setBusy(true); setError('');
  try { await deletePastGoal(past.id); onDeleted(); }
  catch (err) { setError(err.message); setBusy(false); }
 };
 const closedOn = shortDate(past.closed_on);
 return <li>
  <p className="past-goal-line">{goalLine(past)}</p>
  <p className="past-goal-outcome">{pastGoalOutcome(past)}</p>
  <p className="goal-progress-note">
   {past.last_value === null ? 'No value recorded when it closed.' : `${formatGoalValue(past.metric, past.last_value)} when it closed.`}
   {' '}{past.closing === 'replaced' ? 'Replaced' : 'Removed'} {who(past.closed_by, coachView)}on {closedOn}.
  </p>
  {!coachView && (asking ? <div className="goal-progress-actions">
   <span>Delete this past goal for good?</span>
   <button type="button" disabled={busy} onClick={remove}>Delete</button>
   <button type="button" className="outline" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
  </div> : <button type="button" className="outline" onClick={() => setAsking(true)}>Delete</button>)}
  {error && <p role="alert" className="goal-progress-error">{error}</p>}
 </li>;
}

function who(person: PastGoal['closed_by'], coachView: boolean) {
 if (person === 'you') return 'by you ';
 if (person === 'athlete') return 'by the athlete ';
 if (person === 'coach') return coachView ? 'by another coach ' : 'by your coach ';
 return '';
}
