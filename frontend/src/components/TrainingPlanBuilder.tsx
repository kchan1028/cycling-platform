import BusyButton from './BusyButton';
import React, {useState} from 'react';
import {Trash2} from 'lucide-react';
import type {NewTemplateItem} from '../api/coach';
import StructuredWorkoutEditor, {defaultStructure} from './workout/StructuredWorkoutEditor';
import WorkoutStepChart from './workout/WorkoutStepChart';
import {formatSeconds, totalSeconds} from './workout/workoutFormat';

export const PLAN_WORKOUT_TYPES = ['Endurance', 'Sweet Spot', 'VO2', 'Threshold', 'Sprint', 'Anaerobic', 'Durability', 'Repeatability', 'Tempo', 'Strength', 'Recovery', 'Rest'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MAX_WEEKS = 12;
const NON_RIDE_TYPES = ['Strength', 'Rest'];

const blankItem = (dayOffset: number): NewTemplateItem => ({
 day_offset: dayOffset,
 title: '',
 workout_type: 'Endurance',
 duration_minutes: 60,
 target_intensity: 0.68,
 notes: '',
 structure: defaultStructure(),
});

// Multi-week training plan builder: one row per workout (week, day, category).
// Rides are built from structured steps (the canonical workout that the plan
// view, athlete calendar and FIT export all use); Strength/Rest keep a
// duration, effort and notes. Shared by a coach authoring a plan
// to assign onto their roster (CoachingTemplates) and an athlete authoring
// their own plan to apply to their own calendar (Calendar).
export default function TrainingPlanBuilder({onSave, saving, namePlaceholder = 'e.g. Gravel Race Prep', submitLabel = 'Save Template'}: {
 onSave: (name: string, description: string, items: NewTemplateItem[]) => void;
 saving: boolean;
 namePlaceholder?: string;
 submitLabel?: string;
}) {
 const [templateName, setTemplateName] = useState('');
 const [templateDescription, setTemplateDescription] = useState('');
 const [templateItems, setTemplateItems] = useState<NewTemplateItem[]>([blankItem(0)]);
 const [openEditor, setOpenEditor] = useState<number | null>(0);

 const updateItem = (index: number, changes: Partial<NewTemplateItem>) => {
  setTemplateItems(previous => previous.map((item, i) => i === index ? {...item, ...changes} : item));
 };

 const handleSubmit = (event: React.FormEvent) => {
  event.preventDefault();
  onSave(templateName.trim(), templateDescription.trim(), templateItems.map(item =>
   NON_RIDE_TYPES.includes(item.workout_type) ? {...item, structure: null} : item));
 };

 return (
  <form onSubmit={handleSubmit} style={{display:'flex', flexDirection:'column', gap:'14px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'20px', marginBottom:'20px'}}>
   <div style={{display:'grid', gridTemplateColumns:'1fr 2fr', gap:'12px'}}>
    <div>
     <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Plan Name</label>
     <input
      type="text"
      placeholder={namePlaceholder}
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
    {templateItems.map((item, index) => {
     const isStrength = item.workout_type === 'Strength';
     const isRide = !NON_RIDE_TYPES.includes(item.workout_type);
     const week = Math.floor(item.day_offset / 7);
     const structure = item.structure || defaultStructure();
     const seconds = isRide ? totalSeconds(structure) : null;
     const fieldStyle: React.CSSProperties = {width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'};
     return (
     <div key={index} style={{display:'flex', flexDirection:'column', gap:'8px', background:'#121823', border:'1px solid #202837', borderRadius:'10px', padding:'12px'}}>
      <div style={{display:'grid', gridTemplateColumns: isRide ? '0.7fr 1fr 1.6fr 1fr auto' : '0.7fr 1fr 1.6fr 1fr 0.8fr 0.8fr auto', gap:'8px', alignItems:'end'}}>
      <div>
       <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Week</small>
       <select value={week} onChange={e => updateItem(index, {day_offset: Number(e.target.value) * 7 + item.day_offset % 7})} style={fieldStyle}>
        {Array.from({length: MAX_WEEKS}, (_, w) => <option key={w} value={w}>Week {w + 1}</option>)}
       </select>
      </div>
      <div>
       <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Day</small>
       <select value={item.day_offset % 7} onChange={e => updateItem(index, {day_offset: week * 7 + Number(e.target.value)})} style={fieldStyle}>
        {DAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
       </select>
      </div>
      <div>
       <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Workout Title</small>
       <input
        type="text"
        placeholder={isStrength ? 'e.g. Lower Body Strength' : 'e.g. Sweet Spot 3x12'}
        value={item.title}
        onChange={e => updateItem(index, {title: e.target.value})}
        required
        style={fieldStyle}
       />
      </div>
      <div>
       <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Category</small>
       <select value={item.workout_type} onChange={e => updateItem(index, {workout_type: e.target.value})} style={fieldStyle}>
        {PLAN_WORKOUT_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
       </select>
      </div>
      {!isRide && (
       <>
        <div>
         <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Minutes</small>
         <input type="number" min={0} max={1440} value={item.duration_minutes}
          onChange={e => updateItem(index, {duration_minutes: Number(e.target.value)})} style={fieldStyle}/>
        </div>
        <div>
         <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>{isStrength ? 'Effort (RPE)' : '—'}</small>
         <input type="number" min={0} max={10} disabled={!isStrength} value={Math.round(item.target_intensity * 10)}
          onChange={e => updateItem(index, {target_intensity: Number(e.target.value) / 10})} style={fieldStyle}/>
        </div>
       </>
      )}
      <button
       type="button"
       onClick={() => setTemplateItems(previous => previous.filter((_, i) => i !== index))}
       disabled={templateItems.length === 1}
       title="Remove this workout"
       style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'7px', borderRadius:'6px', cursor: templateItems.length === 1 ? 'not-allowed' : 'pointer', opacity: templateItems.length === 1 ? 0.4 : 1}}>
       <Trash2 size={14}/>
      </button>
      </div>
      {isRide && (openEditor === index ? (
       <StructuredWorkoutEditor value={structure} onChange={next => updateItem(index, {structure: next})}/>
      ) : (
       <button type="button" onClick={() => setOpenEditor(index)} aria-label={`Edit steps for ${item.title || 'this workout'}`}
        style={{background:'transparent', border:'1px dashed #252e3e', borderRadius:'8px', padding:'6px', cursor:'pointer', textAlign:'left'}}>
        <WorkoutStepChart structure={structure} compact/>
        <small style={{color:'#8ecbff', fontSize:'11px'}}>{seconds === null ? 'Includes lap/distance steps' : formatSeconds(seconds)} · Edit steps</small>
       </button>
      ))}
      <div>
       <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>{isStrength ? 'Exercises (sets x reps, load)' : 'Coach notes (optional)'}</small>
       <textarea
        rows={isStrength ? 3 : 2}
        placeholder={isStrength ? 'e.g. Back Squat 4x6 @ 70kg\nRomanian Deadlift 3x8\nPlank 3x45s' : 'Purpose of the session, fuelling, terrain…'}
        value={item.notes}
        onChange={e => updateItem(index, {notes: e.target.value})}
        style={{...fieldStyle, fontFamily:'inherit', resize:'vertical'}}
       />
      </div>
     </div>
     );
    })}
   </div>

   <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
    <button
     type="button"
     onClick={() => {
      setTemplateItems(previous => [...previous, blankItem(Math.min(MAX_WEEKS * 7 - 1, (previous[previous.length - 1]?.day_offset ?? -1) + 1))]);
      setOpenEditor(templateItems.length);
     }}
     style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 14px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>
     + Add a workout
    </button>
    <BusyButton
     type="submit"
     aria-busy={saving} disabled={saving}
     style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
     {saving ? 'Saving…' : submitLabel}
    </BusyButton>
   </div>
  </form>
 );
}
