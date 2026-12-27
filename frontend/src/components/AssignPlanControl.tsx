import BusyButton from './BusyButton';
import type {Athlete, WorkoutTemplateGroup, Workout} from '../types/types';
import React, {useState} from 'react';
import {X} from 'lucide-react';
import {dateKey, formatDay, parseDateKey, shiftDays, weekDays} from '../utils/calendarDates';
import {assignTrainingPlan} from '../api/coach';
import SearchableSelect from './SearchableSelect';

interface PendingAssignment {
 athleteId: number;
 athleteName: string;
 groupKey: string;
 groupName: string;
}

type AssignPlanControlProps =
 // Athlete is fixed (e.g. a roster row); the coach searches for a plan.
 | {
    mode?: 'plan';
    athleteId: number;
    athleteName: string;
    groups: WorkoutTemplateGroup[];
    onAssigned: (created: Workout[], startDate: string, athleteName: string, groupName: string) => void;
   }
 // Plan is fixed (e.g. a template row); the coach searches for an athlete.
 | {
    mode: 'athlete';
    groupKey: string;
    groupName: string;
    athletes: Athlete[];
    onAssigned: (created: Workout[], startDate: string, athleteName: string, groupName: string) => void;
   };

// Dropdown + confirm modal for assigning a training plan template to an
// athlete. Shared by the coach's roster page (My Athletes), the coach's
// per-athlete calendar view (Coach View), and the templates library page —
// each fixes one side (athlete or plan) and lets the coach search for the
// other, so the assign flow stays identical everywhere it appears.
export default function AssignPlanControl(props: AssignPlanControlProps) {
 const pickingAthlete = props.mode === 'athlete';
 const [pendingAssignment, setPendingAssignment] = useState<PendingAssignment | null>(null);
 const [assignStartDate, setAssignStartDate] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');

 const options = pickingAthlete
  ? props.athletes.map(a => ({value: String(a.id), label: a.label ?? a.name, sublabel: `${a.primary_goal} · ${a.ftp} W FTP`}))
  : props.groups.map(g => ({value: g.key, label: g.name, sublabel: g.description || undefined}));

 const openAssignConfirm = (selectedValue: string) => {
  setError('');
  if (pickingAthlete) {
   const athlete = props.athletes.find(a => String(a.id) === selectedValue);
   if (!athlete) return;
   setPendingAssignment({athleteId: athlete.id, athleteName: athlete.label ?? athlete.name, groupKey: props.groupKey, groupName: props.groupName});
  } else {
   const group = props.groups.find(g => g.key === selectedValue);
   if (!group) return;
   setPendingAssignment({athleteId: props.athleteId, athleteName: props.athleteName, groupKey: group.key, groupName: group.name});
  }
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
  const {athleteId, athleteName, groupKey, groupName} = pendingAssignment;
  setBusy(true);
  setError('');
  try {
   const created = await assignTrainingPlan(athleteId, groupKey, assignStartDate);
   props.onAssigned(created, assignStartDate, athleteName, groupName);
   setPendingAssignment(null);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 return (
  <>
   <SearchableSelect
    options={options}
    value=""
    onChange={openAssignConfirm}
    disabled={busy}
    placeholder={busy ? 'Assigning…' : pickingAthlete ? 'Assign to athlete…' : 'Assign a plan…'}
   />

   {error && <p role="alert" style={{color:'#ff9090', margin:'8px 0 0', width:'100%'}}>{error}</p>}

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
        Runs <strong style={{color:'#8ecbff'}}>{formatDay(assignStartDate)}</strong> through <strong style={{color:'#8ecbff'}}>{formatDay(dateKey(shiftDays(parseDateKey(assignStartDate), 6)))}</strong>. Picking any day snaps to that week's Monday, since each plan's schedule assumes a Monday start.
       </p>
      )}

      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px', marginTop:'22px'}}>
       <button onClick={() => setPendingAssignment(null)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>
        Cancel
       </button>
       <BusyButton
        onClick={handleConfirmAssign}
        aria-busy={busy} disabled={busy}
        style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
        Assign Plan
       </BusyButton>
      </div>
     </div>
    </div>
   )}
  </>
 );
}
