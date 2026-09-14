import type {Athlete, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {CalendarDays, ClipboardList, UserPlus, Users, X} from 'lucide-react';
import {dateKey, parseDateKey, shiftDays, weekDays} from '../utils/calendarDates';
import {
 addCoachedAthlete,
 assignTrainingPlan,
 getCoachTemplates,
 getCoachedAthletes,
 removeCoachedAthlete,
} from '../api/coach';

interface PendingAssignment {
 athleteId: number;
 athleteName: string;
 groupKey: string;
 groupName: string;
}

export default function Coaching() {
 const [athletes, setAthletes] = useState<Athlete[]>([]);
 const [groups, setGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [username, setUsername] = useState('');
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [busyAthleteId, setBusyAthleteId] = useState<number | null>(null);
 const [pendingAssignment, setPendingAssignment] = useState<PendingAssignment | null>(null);
 const [assignStartDate, setAssignStartDate] = useState('');

 useEffect(() => {
  setLoading(true);
  Promise.all([getCoachedAthletes(), getCoachTemplates()])
   .then(([roster, templateGroups]) => { setAthletes(roster); setGroups(templateGroups); })
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const handleAddAthlete = async (event: React.FormEvent) => {
  event.preventDefault();
  setError('');
  setMessage('');
  try {
   const added = await addCoachedAthlete(username.trim());
   setAthletes(previous => [...previous, added]);
   setUsername('');
  } catch (err) { setError(err.message); }
 };

 const handleRemoveAthlete = async (athleteId: number) => {
  setError('');
  try {
   await removeCoachedAthlete(athleteId);
   setAthletes(previous => previous.filter(a => a.id !== athleteId));
  } catch (err) { setError(err.message); }
 };

 const openAssignConfirm = (athlete: Athlete, groupKey: string) => {
  const group = groups.find(g => g.key === groupKey);
  if (!group) return;
  setError('');
  setMessage('');
  setPendingAssignment({athleteId: athlete.id, athleteName: athlete.name, groupKey, groupName: group.name});
  setAssignStartDate(dateKey(weekDays(new Date())[0]));
 };

 // Snap whatever date the coach picks to that week's Monday, since each
 // template's day_offset (0 = Monday) assumes the plan starts on one.
 const handleStartDateChange = (value: string) => {
  if (!value) { setAssignStartDate(value); return; }
  setAssignStartDate(dateKey(weekDays(parseDateKey(value))[0]));
 };

 const handleConfirmAssign = async () => {
  if (!pendingAssignment) return;
  const {athleteId, groupKey, athleteName} = pendingAssignment;
  setBusyAthleteId(athleteId);
  setError('');
  try {
   const created = await assignTrainingPlan(athleteId, groupKey, assignStartDate);
   setMessage(`Added ${created.length} draft workouts to ${athleteName}'s calendar, starting ${assignStartDate}. They're hidden from ${athleteName} until you review and publish from their Calendar page.`);
   setPendingAssignment(null);
  } catch (err) { setError(err.message); }
  finally { setBusyAthleteId(null); }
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
    <h3 style={{margin:'0 0 14px', fontSize:'18px'}}>Add an athlete</h3>
    <form onSubmit={handleAddAthlete} style={{display:'flex', gap:'10px', flexWrap:'wrap'}}>
     <input
      type="text"
      placeholder="Athlete's username"
      value={username}
      onChange={e => setUsername(e.target.value)}
      required
      style={{flex:'1 1 220px', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
     />
     <button type="submit" style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 18px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <UserPlus size={16}/> Add athlete
     </button>
    </form>
   </section>

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
    <h3 style={{margin:'0 0 16px', fontSize:'18px'}}>Roster ({athletes.length})</h3>

    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : athletes.length === 0 ? (
     <div style={{textAlign:'center', padding:'30px 20px', color:'#828d9d'}}>
      <Users size={32} style={{margin:'0 auto 10px', opacity:0.5}}/>
      <p style={{margin:0}}>No athletes yet. Add one by their username above.</p>
     </div>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'12px'}}>
      {athletes.map(athlete => (
       <div key={athlete.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'12px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px 18px'}}>
        <div>
         <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{athlete.name}</strong>
         <div style={{fontSize:'12px', color:'#828d9d'}}>{athlete.primary_goal} · {athlete.ftp} W FTP</div>
        </div>
        <div style={{display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap'}}>
         <Link
          to={`/coaching/${athlete.id}`}
          title="View calendar"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', fontSize:'13px', textDecoration:'none'}}>
          <CalendarDays size={15}/> Calendar
         </Link>
         <select
          defaultValue=""
          disabled={busyAthleteId === athlete.id}
          onChange={e => { openAssignConfirm(athlete, e.target.value); e.target.value = ''; }}
          style={{background:'#121823', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', fontSize:'13px', cursor:'pointer'}}>
          <option value="" disabled>{busyAthleteId === athlete.id ? 'Assigning…' : 'Assign a plan…'}</option>
          {groups.map(group => (
           <option key={group.key} value={group.key}>{group.name}</option>
          ))}
         </select>
         <button
          onClick={() => handleRemoveAthlete(athlete.id)}
          title="Remove from roster"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'8px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
          <X size={16}/>
         </button>
        </div>
       </div>
      ))}
     </div>
    )}
   </section>

   {pendingAssignment && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'440px', width:'100%'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 style={{margin:0, fontSize:'19px', color:'#f5f7fb'}}>Assign "{pendingAssignment.groupName}"</h3>
        <small style={{color:'#828d9d'}}>to {pendingAssignment.athleteName}</small>
       </div>
       <button onClick={() => setPendingAssignment(null)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <X size={20}/>
       </button>
      </div>

      <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Week starting (Monday)</label>
      <input
       type="date"
       value={assignStartDate}
       onChange={e => handleStartDateChange(e.target.value)}
       style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
      />
      {assignStartDate && (
       <p style={{color:'#828d9d', fontSize:'13px', margin:'10px 0 0'}}>
        Runs <strong style={{color:'#8ecbff'}}>{assignStartDate}</strong> through <strong style={{color:'#8ecbff'}}>{dateKey(shiftDays(parseDateKey(assignStartDate), 6))}</strong>. Picking any day snaps to that week's Monday, since each plan's schedule assumes a Monday start.
       </p>
      )}

      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px', marginTop:'22px'}}>
       <button onClick={() => setPendingAssignment(null)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>
        Cancel
       </button>
       <button
        onClick={handleConfirmAssign}
        disabled={busyAthleteId === pendingAssignment.athleteId}
        style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
        {busyAthleteId === pendingAssignment.athleteId ? 'Assigning…' : 'Assign Plan'}
       </button>
      </div>
     </div>
    </div>
   )}
  </>
 );
}
