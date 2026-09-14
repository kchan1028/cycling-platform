import type {Workout, CalendarView} from '../types/types';
import React, {useState} from 'react';
import {X} from 'lucide-react';
import {dateKey, calendarDays, navigateDate} from '../utils/calendarDates';

export default function TrainingCalendar({date, onDateChange, workouts, onAdd, onOpen, onToggle, onDeleteDraft, readOnly}: {date: Date; onDateChange: (date: Date) => void; workouts: Workout[]; onAdd?: (date: string) => void; onOpen?: (workout: Workout) => void; onToggle?: (workout: Workout) => void; onDeleteDraft?: (workout: Workout) => void; readOnly?: boolean}) {
 const [view, setView] = useState<CalendarView>('week');
 const days = calendarDays(date, view);
 const keys = new Set(days.filter(day => view !== 'month' || day.getMonth() === date.getMonth()).map(dateKey));
 const selected = workouts.filter(workout => keys.has(workout.scheduled_date));
 const minutes = selected.reduce((sum, workout) => sum + workout.duration_minutes, 0);
 const tss = workout => workout.workout_type === 'Rest' ? 0 : Math.round(workout.duration_minutes / 60 * (workout.target_intensity ?? .65) ** 2 * 100);
 const format = (day, options) => day.toLocaleDateString(undefined, options);
 const title = view === 'month' ? format(date, {month: 'long', year: 'numeric'})
  : view === 'day' ? format(date, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})
  : format(days[0], {month: 'short', day: 'numeric', year: 'numeric'}) + ' – ' + format(days[6], {month: 'short', day: 'numeric', year: 'numeric'});
 return <section className="training-calendar" aria-label="Training calendar">
  <div className="calendar-toolbar">
   <h2 aria-live="polite">{title}</h2>
   <div className="calendar-controls" role="group" aria-label="Calendar view">
    {(['month', 'week', 'day'] as CalendarView[]).map(option => <button key={option} aria-pressed={view === option} onClick={() => setView(option)}>{option[0].toUpperCase() + option.slice(1)}</button>)}
   </div>
   <div className="calendar-controls">
    <button aria-label={'Previous ' + view} onClick={() => onDateChange(navigateDate(date, view, -1))}>‹ Previous</button>
    <button onClick={() => onDateChange(new Date())}>Today</button>
    <button aria-label={'Next ' + view} onClick={() => onDateChange(navigateDate(date, view, 1))}>Next ›</button>
   </div>
  </div>
  <div className="calendar-summary" aria-live="polite"><span>Scheduled: <strong>{Math.floor(minutes / 60)}h {minutes % 60}m</strong></span><span>Estimated load: <strong>{selected.reduce((sum, workout) => sum + tss(workout), 0)} TSS</strong></span><span>Completed: <strong>{selected.filter(workout => workout.status === 'completed').length} / {selected.length}</strong></span></div>
  <div className="calendar-scroll">
   <div className={'calendar-grid calendar-' + view}>
    {days.map(day => {
     const key = dateKey(day);
     const daily = workouts.filter(workout => workout.scheduled_date === key);
     const today = key === dateKey(new Date());
     return <section key={key} className={'calendar-cell' + (today ? ' calendar-today' : '') + (view === 'month' && day.getMonth() !== date.getMonth() ? ' calendar-outside' : '')} aria-label={format(day, {dateStyle: 'full'})}>
      <button className="calendar-date" aria-label={'View ' + format(day, {dateStyle: 'full'})} aria-current={today ? 'date' : undefined} onClick={() => {onDateChange(day); setView('day');}}>
       {format(day, {weekday: 'short', month: 'short', day: 'numeric'})}{today && <small>Today</small>}
      </button>
      <div className="calendar-workouts">
       {daily.length === 0 && <p className="calendar-empty">Rest / Open day</p>}
       {daily.map(workout => <article key={workout.id} className="calendar-workout" style={workout.is_draft ? {borderStyle:'dashed', borderColor:'#ffb84d'} : undefined}>
        {workout.is_draft && (
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', padding:'6px 10px 0'}}>
          <span style={{fontSize:'9px', textTransform:'uppercase', fontWeight:700, color:'#ffb84d', letterSpacing:'.04em'}}>Draft · not visible to athlete</span>
          {onDeleteDraft && (
           <button
            aria-label={'Remove draft: ' + workout.name}
            onClick={() => onDeleteDraft(workout)}
            style={{background:'transparent', border:'none', color:'#ff7070', cursor:'pointer', padding:'2px', display:'flex'}}>
            <X size={12}/>
           </button>
          )}
         </div>
        )}
        {readOnly ? (
         <div className="calendar-workout-open" style={{cursor:'default'}}>
          <small>{workout.workout_type}</small><strong>{workout.name}</strong><span>{workout.duration_minutes} min · {tss(workout)} TSS</span>
         </div>
        ) : (
         <button className="calendar-workout-open" onClick={() => onOpen(workout)}>
          <small>{workout.workout_type}</small><strong>{workout.name}</strong><span>{workout.duration_minutes} min · {tss(workout)} TSS</span>
         </button>
        )}
        {readOnly ? (
         <span className="calendar-status" style={{cursor:'default'}}>{workout.status === 'completed' ? '✓ Completed' : '○ Planned'}</span>
        ) : (
         <button className="calendar-status" aria-label={(workout.status === 'completed' ? 'Mark planned: ' : 'Mark completed: ') + workout.name} onClick={() => onToggle(workout)}>{workout.status === 'completed' ? '✓ Completed' : '○ Planned'}</button>
        )}
       </article>)}
      </div>
      {!readOnly && <button className="calendar-add" aria-label={'Add workout on ' + key} onClick={() => onAdd(key)}>+ Add workout</button>}
     </section>;
    })}
   </div>
  </div>
 </section>;
}
