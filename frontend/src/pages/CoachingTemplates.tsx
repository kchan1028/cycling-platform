import {formatDay} from '../utils/calendarDates';
import AsyncButton from '../components/AsyncButton';
import type {Athlete, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronLeft, Download, Plus, Trash2} from 'lucide-react';
import {createCoachTemplate, deleteCoachTemplate, getCoachTemplates, getCoachedAthletes, type NewTemplateItem} from '../api/coach';
import AssignPlanControl from '../components/AssignPlanControl';
import TrainingPlanBuilder from '../components/TrainingPlanBuilder';
import PlanOverview from '../components/workout/PlanOverview';
import {downloadTrainingPlanFitZip} from '../api/deviceExport';

export default function CoachingTemplates() {
 const [groups, setGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [athletes, setAthletes] = useState<Athlete[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');

 const [showBuilder, setShowBuilder] = useState(false);
 const [savingTemplate, setSavingTemplate] = useState(false);

 useEffect(() => {
  setLoading(true);
  Promise.all([getCoachTemplates(), getCoachedAthletes()])
   .then(([templateGroups, roster]) => { setGroups(templateGroups); setAthletes(roster); })
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const handleSaveTemplate = async (name: string, description: string, items: NewTemplateItem[]) => {
  setError('');
  setMessage('');
  setSavingTemplate(true);
  try {
   const created = await createCoachTemplate(name, description, items);
   setGroups(previous => [...previous, created]);
   setShowBuilder(false);
   setMessage(`Saved "${created.name}" — it's now available to assign from My Athletes.`);
  } catch (err) { setError(err.message); }
  finally { setSavingTemplate(false); }
 };

 const handleDeleteTemplate = async (groupId: number) => {
  setError('');
  try {
   await deleteCoachTemplate(groupId);
   setGroups(previous => previous.filter(g => g.id !== groupId));
  } catch (err) { setError(err.message); }
 };

 return (
  <>
   <header>
    <div>
     <Link to="/coaching" style={{color:'#8ecbff', fontSize:'13px', textDecoration:'none', display:'flex', alignItems:'center', gap:'4px', marginBottom:'8px'}}>
      <ChevronLeft size={14}/> Back to My Athletes
     </Link>
     <span className="kicker">Coach Tools</span>
     <h1>Training Plan Templates</h1>
     <p>Built-in plans plus any you've created — assignable to any athlete on your roster.</p>
    </div>
    <button
     onClick={() => setShowBuilder(show => !show)}
     style={{background: showBuilder ? 'transparent' : '#8ecbff', color: showBuilder ? '#8ecbff' : '#0c1017', border: showBuilder ? '1px solid #252e3e' : 'none', padding:'10px 16px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap'}}>
     {showBuilder ? 'Cancel' : <><Plus size={16}/> Create a plan</>}
    </button>
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}
   {message && <p style={{color:'#9cff78', margin:'16px 0 0'}}>{message}</p>}

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', margin:'25px 0'}}>
    {showBuilder && (
     <TrainingPlanBuilder onSave={handleSaveTemplate} saving={savingTemplate} />
    )}

    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {groups.map(group => (
       <div key={group.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'10px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'10px', padding:'12px 16px'}}>
        <div style={{flex:'1 1 280px', minWidth:0}}>
         <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{group.name}</strong>
         {!group.created_by && <span style={{marginLeft:'8px', fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>Built-in</span>}
         <div style={{fontSize:'12px', color:'#828d9d'}}>{group.items.length} sessions{group.description ? ` · ${group.description}` : ''}</div>
         <PlanOverview items={group.items}/>
        </div>
        <div style={{display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap'}}>
         <AsyncButton title="Download this plan as a .zip of FIT workout files" aria-label={`Download ${group.name} as FIT files`}
          onClick={() => downloadTrainingPlanFitZip(group.id).catch(err => setError(err.message))}
          style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
          <Download size={14}/>
         </AsyncButton>
         <AssignPlanControl
          mode="athlete"
          groupKey={group.key}
          groupName={group.name}
          athletes={athletes}
          onAssigned={(created, startDate, athleteName) => {
           setError('');
           setMessage(`Added ${created.length} draft workouts to ${athleteName}'s calendar, starting ${formatDay(startDate)}. They're hidden from ${athleteName} until you review and publish from their Calendar page.`);
          }}
         />
         {group.created_by ? (
          <AsyncButton
           onClick={() => handleDeleteTemplate(group.id)}
           title="Delete this template"
           style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'7px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
           <Trash2 size={14}/>
          </AsyncButton>
         ) : null}
        </div>
       </div>
      ))}
     </div>
    )}
   </section>
  </>
 );
}
