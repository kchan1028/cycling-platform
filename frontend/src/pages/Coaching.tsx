import {formatDay} from '../utils/calendarDates';
import BusyButton from '../components/BusyButton';
import AsyncButton from '../components/AsyncButton';
import type {Athlete, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import CoachRoster from '../components/CoachRoster';
import TeamReport from '../components/TeamReport';
import FollowUpQueue from '../components/FollowUpQueue';
import BulkAssignPlan from '../components/BulkAssignPlan';
import {Link} from 'react-router-dom';
import {CalendarDays, ClipboardList, UserPlus, Users, X} from 'lucide-react';
import AssignPlanControl from '../components/AssignPlanControl';
import {
 addCoachedAthlete,
 getCoachInvitations,
 getCoachTemplates,
 getCoachedAthletes,
 removeCoachedAthlete,
} from '../api/coach';

export default function Coaching() {
 const [athletes, setAthletes] = useState<Athlete[]>([]);
 const [invitations, setInvitations] = useState<{id: number; athlete_id: number; name: string}[]>([]);
 const [groups, setGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [inviting, setInviting] = useState(false);
 const [email, setEmail] = useState('');
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 // Bumped when an assignment changes the athletes' weeks, so the roster reloads.
 const [rosterVersion, setRosterVersion] = useState(0);

 useEffect(() => {
  setLoading(true);
  Promise.all([getCoachedAthletes(), getCoachTemplates(), getCoachInvitations()])
   .then(([roster, templateGroups, pending]) => { setAthletes(roster); setGroups(templateGroups); setInvitations(pending); })
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const handleAddAthlete = async (event: React.FormEvent) => {
  event.preventDefault();
  if (inviting) return;
  setInviting(true);
  setError('');
  setMessage('');
  try {
   const invited = await addCoachedAthlete(email.trim());
   setInvitations(previous => [...previous, invited]);
   setMessage(`Invitation sent to ${invited.name}. They’ll join your roster once they accept it from their profile.`);
   setEmail('');
  } catch (err) { setError(err.message); }
  finally { setInviting(false); }
 };

 const handleRemoveAthlete = async (athleteId: number) => {
  setError('');
  try {
   await removeCoachedAthlete(athleteId);
   setAthletes(previous => previous.filter(a => a.id !== athleteId));
   setInvitations(previous => previous.filter(i => i.athlete_id !== athleteId));
  } catch (err) { setError(err.message); }
 };

 return (
  <>
   <header>
    <div>
     <span className="kicker">Coach Tools</span>
     <h1>My Athletes</h1>
     <p>Add athletes to your roster and assign a training plan straight onto their calendar.</p>
    </div>
    <Link
     to="/coaching/templates"
     style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'10px 16px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap', textDecoration:'none'}}>
     <ClipboardList size={16}/> Training Plan Templates
    </Link>
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}
   {message && <p style={{color:'#9cff78', margin:'16px 0 0'}}>{message}</p>}

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', margin:'25px 0'}}>
    <h3 style={{margin:'0 0 6px', fontSize:'18px'}}>Invite an athlete</h3>
    <p style={{margin:'0 0 14px', color:'#828d9d', fontSize:'13px'}}>You’ll see their profile and calendar only after they accept the invitation.</p>
    <form onSubmit={handleAddAthlete} style={{display:'flex', gap:'10px', flexWrap:'wrap'}}>
     <input
      type="text"
      inputMode="email"
      aria-label="Athlete's email address"
      placeholder="Athlete's email address"
      autoCapitalize="none"
      spellCheck={false}
      disabled={inviting}
      value={email}
      onChange={e => setEmail(e.target.value)}
      required
      style={{flex:'1 1 220px', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
     />
     <BusyButton type="submit" disabled={inviting} aria-busy={inviting} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 18px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <UserPlus size={16}/> Send invitation
     </BusyButton>
    </form>
   </section>

   {invitations.length > 0 && (
    <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'25px'}}>
     <h3 style={{margin:'0 0 12px', fontSize:'18px'}}>Waiting for acceptance ({invitations.length})</h3>
     <ul style={{listStyle:'none', margin:0, padding:0, display:'grid', gap:'8px'}}>
      {invitations.map(invite => (
       <li key={invite.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'10px', padding:'10px 14px'}}>
        <span style={{color:'#c7cedb'}}>{invite.name}</span>
        <AsyncButton onClick={() => handleRemoveAthlete(invite.athlete_id)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'6px 10px', borderRadius:'8px', cursor:'pointer', fontSize:'12px'}}>Cancel invitation</AsyncButton>
       </li>
      ))}
     </ul>
    </section>
   )}

   {athletes.length > 0 && groups.length > 0 && (
    <BulkAssignPlan athletes={athletes} groups={groups}
     onPublished={summary => { setMessage(summary); setError(''); setRosterVersion(v => v + 1); }}/>
   )}
   {athletes.length > 0 && <FollowUpQueue reloadKey={`${athletes.map(a => a.id).join(',')}:${rosterVersion}`}/>}
   <CoachRoster reloadKey={`${athletes.map(a => a.id).join(',')}:${rosterVersion}`}/>
   {athletes.length > 0 && <TeamReport reloadKey={`${athletes.map(a => a.id).join(',')}:${rosterVersion}`}/>}
   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
    <h3 style={{margin:'0 0 16px', fontSize:'18px'}}>Roster ({athletes.length})</h3>

    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : athletes.length === 0 ? (
     <div style={{textAlign:'center', padding:'30px 20px', color:'#828d9d'}}>
      <Users size={32} style={{margin:'0 auto 10px', opacity:0.5}}/>
      <p style={{margin:0}}>No athletes yet. Invite one by their email address above.</p>
     </div>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'12px'}}>
      {athletes.map(athlete => (
       <div key={athlete.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'12px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px 18px'}}>
        <div>
         <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{athlete.label ?? athlete.name}</strong>
         <div style={{fontSize:'12px', color:'#828d9d'}}>{athlete.primary_goal} · {athlete.ftp} W FTP</div>
        </div>
        <div style={{display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap'}}>
         <Link
          to={`/coaching/${athlete.id}`}
          title="View calendar"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px', textDecoration:'none'}}>
          <CalendarDays size={15}/> Calendar
         </Link>
         <AssignPlanControl
          athleteId={athlete.id}
          athleteName={athlete.label ?? athlete.name}
          groups={groups}
          onAssigned={(created, startDate, athleteName) => {
           setRosterVersion(v => v + 1);
           setError('');
           setMessage(`Added ${created.length} draft workouts to ${athleteName}'s calendar, starting ${formatDay(startDate)}. They're hidden from ${athleteName} until you review and publish from their Calendar page.`);
          }}
         />
         <AsyncButton
          onClick={() => handleRemoveAthlete(athlete.id)}
          title="Remove from roster"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'8px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
          <X size={16}/>
         </AsyncButton>
        </div>
       </div>
      ))}
     </div>
    )}
   </section>
  </>
 );
}
