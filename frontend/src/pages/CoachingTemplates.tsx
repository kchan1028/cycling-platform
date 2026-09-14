import type {WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronLeft, Plus, Trash2} from 'lucide-react';
import {createCoachTemplate, deleteCoachTemplate, getCoachTemplates, type NewTemplateItem} from '../api/coach';

const WORKOUT_TYPES = ['Endurance', 'Sweet Spot', 'VO2', 'Threshold', 'Sprint', 'Anaerobic', 'Durability', 'Repeatability', 'Tempo', 'Recovery', 'Rest'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const blankItem = (dayOffset: number): NewTemplateItem => ({
 day_offset: dayOffset,
 title: '',
 workout_type: 'Endurance',
 duration_minutes: 60,
 target_intensity: 0.68,
 notes: '',
});

export default function CoachingTemplates() {
 const [groups, setGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');

 const [showBuilder, setShowBuilder] = useState(false);
 const [templateName, setTemplateName] = useState('');
 const [templateDescription, setTemplateDescription] = useState('');
 const [templateItems, setTemplateItems] = useState<NewTemplateItem[]>([blankItem(0)]);
 const [savingTemplate, setSavingTemplate] = useState(false);

 useEffect(() => {
  setLoading(true);
  getCoachTemplates()
   .then(setGroups)
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const updateItem = (index: number, changes: Partial<NewTemplateItem>) => {
  setTemplateItems(previous => previous.map((item, i) => i === index ? {...item, ...changes} : item));
 };

 const handleSaveTemplate = async (event: React.FormEvent) => {
  event.preventDefault();
  setError('');
  setMessage('');
  setSavingTemplate(true);
  try {
   const created = await createCoachTemplate(templateName.trim(), templateDescription.trim(), templateItems);
   setGroups(previous => [...previous, created]);
   setTemplateName('');
   setTemplateDescription('');
   setTemplateItems([blankItem(0)]);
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
     <form onSubmit={handleSaveTemplate} style={{display:'flex', flexDirection:'column', gap:'14px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'20px', marginBottom:'20px'}}>
      <div style={{display:'grid', gridTemplateColumns:'1fr 2fr', gap:'12px'}}>
       <div>
        <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Plan Name</label>
        <input
         type="text"
         placeholder="e.g. Gravel Race Prep"
         value={templateName}
         onChange={e => setTemplateName(e.target.value)}
         required
         style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
        />
       </div>
       <div>
        <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Description (optional)</label>
        <input
         type="text"
         placeholder="What is this plan for?"
         value={templateDescription}
         onChange={e => setTemplateDescription(e.target.value)}
         style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
        />
       </div>
      </div>

      <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
       {templateItems.map((item, index) => (
        <div key={index} style={{display:'grid', gridTemplateColumns:'1fr 1.6fr 1fr 0.8fr 0.8fr auto', gap:'8px', alignItems:'end', background:'#121823', border:'1px solid #202837', borderRadius:'10px', padding:'12px'}}>
         <div>
          <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Day</small>
          <select
           value={item.day_offset}
           onChange={e => updateItem(index, {day_offset: Number(e.target.value)})}
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}>
           {DAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
          </select>
         </div>
         <div>
          <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Workout Title</small>
          <input
           type="text"
           placeholder="e.g. Sweet Spot 3x12"
           value={item.title}
           onChange={e => updateItem(index, {title: e.target.value})}
           required
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
          />
         </div>
         <div>
          <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Category</small>
          <select
           value={item.workout_type}
           onChange={e => updateItem(index, {workout_type: e.target.value})}
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}>
           {WORKOUT_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
          </select>
         </div>
         <div>
          <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Minutes</small>
          <input
           type="number"
           min={0}
           max={1440}
           value={item.duration_minutes}
           onChange={e => updateItem(index, {duration_minutes: Number(e.target.value)})}
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
          />
         </div>
         <div>
          <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>% FTP</small>
          <input
           type="number"
           min={0}
           max={300}
           value={Math.round(item.target_intensity * 100)}
           onChange={e => updateItem(index, {target_intensity: Number(e.target.value) / 100})}
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
          />
         </div>
         <button
          type="button"
          onClick={() => setTemplateItems(previous => previous.filter((_, i) => i !== index))}
          disabled={templateItems.length === 1}
          title="Remove this day"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'7px', borderRadius:'6px', cursor: templateItems.length === 1 ? 'not-allowed' : 'pointer', opacity: templateItems.length === 1 ? 0.4 : 1}}>
          <Trash2 size={14}/>
         </button>
        </div>
       ))}
      </div>

      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
       <button
        type="button"
        onClick={() => setTemplateItems(previous => [...previous, blankItem(previous.length % 7)])}
        style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 14px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>
        + Add a day
       </button>
       <button
        type="submit"
        disabled={savingTemplate}
        style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
        {savingTemplate ? 'Saving…' : 'Save Template'}
       </button>
      </div>
     </form>
    )}

    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {groups.map(group => (
       <div key={group.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'10px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'10px', padding:'12px 16px'}}>
        <div>
         <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{group.name}</strong>
         {!group.created_by && <span style={{marginLeft:'8px', fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>Built-in</span>}
         <div style={{fontSize:'12px', color:'#828d9d'}}>{group.items.length} sessions{group.description ? ` · ${group.description}` : ''}</div>
        </div>
        {group.created_by ? (
         <button
          onClick={() => handleDeleteTemplate(group.id)}
          title="Delete this template"
          style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'7px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
          <Trash2 size={14}/>
         </button>
        ) : null}
       </div>
      ))}
     </div>
    )}
   </section>
  </>
 );
}
