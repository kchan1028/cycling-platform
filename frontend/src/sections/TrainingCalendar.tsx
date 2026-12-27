import AsyncButton from '../components/AsyncButton';
import {formatDistance, useDistanceUnit} from '../utils/distance';
import type {CalendarEvent, DistanceUnit, Ride, Workout, CalendarView} from '../types/types';
import React, {useEffect, useState} from 'react';
import {useLocation} from 'react-router-dom';
import {X} from 'lucide-react';
import {dateKey, calendarDays, navigateDate, parseDateKey} from '../utils/calendarDates';
import {deviceBadges} from '../components/providers';
import {complianceText} from '../utils/workoutCompliance';
import type {DateException} from '../api/availability';
import {availabilityLabel, exceptionOn} from '../utils/dateAvailability';
import {eventDayLabel, eventOnDay, PRIORITY_LABEL} from '../utils/eventDates';
import RuleNote from '../components/RuleNote';

const EVENT_TYPE_ICON: Record<string, string> = {race: '🏁', run: '🏃', club: '🚴', other: '📌'};

// Rounds to whole minutes before splitting, so 1:59:31 reads 2h 00m, not 1h 60m.
const splitMinutes = (seconds: number) => {
 const total = Math.round(seconds / 60);
 return [Math.floor(total / 60), total % 60];
};

export const formatRideDuration = (seconds: number) => {
 const [h, m] = splitMinutes(seconds);
 return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`;
};

// A ride belongs to the day it started in the rider's own timezone.
const rideDay = (ride: Ride) => dateKey(new Date(ride.started_at));

// A recorded zero is shown; only a metric the ride didn't record (null) is left out.
export const rideSummary = (ride: Ride, distanceUnit?: DistanceUnit) => [
 formatRideDuration(ride.duration_seconds),
 ride.distance_km != null ? formatDistance(ride.distance_km, distanceUnit, 1, 1) : '',
 ride.avg_power != null ? `${Math.round(ride.avg_power)} W` : '',
].filter(Boolean).join(' · ');

export default function TrainingCalendar({date, onDateChange, workouts, events, rides, onOpenRide, onAdd, onOpen, onToggle, onDeleteDraft, onReschedule, onOpenEvent, readOnly, availability = [], workoutsKnown = true, openDaysKnown = true}: {date: Date; onDateChange: (date: Date) => void; workouts: Workout[]; events?: CalendarEvent[]; rides?: Ride[]; onOpenRide?: (ride: Ride) => void; onAdd?: (date: string) => void; onOpen?: (workout: Workout) => void; onToggle?: (workout: Workout) => Promise<void>; onDeleteDraft?: (workout: Workout) => Promise<void>; onReschedule?: (workout: Workout, newDate: string) => void; onOpenEvent?: (event: CalendarEvent) => void; readOnly?: boolean; availability?: DateException[]; workoutsKnown?: boolean; openDaysKnown?: boolean}) {
 const distanceUnit = useDistanceUnit();
 const location = useLocation();
 const [view, setView] = useState<CalendarView>('week');
 useEffect(() => {
  const key = new URLSearchParams(location.search).get('date');
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
  const parsed = parseDateKey(key);
  if (dateKey(parsed) === key) {
   onDateChange(parsed);
   setView('week');
  }
 }, [location.key, location.search, onDateChange]);
 const draggable = !readOnly && !!onReschedule;
 const [draggedWorkoutId, setDraggedWorkoutId] = useState<number | null>(null);
 const [dragOverKey, setDragOverKey] = useState<string | null>(null);
 const days = calendarDays(date, view);
 const keys = new Set(days.filter(day => view !== 'month' || day.getMonth() === date.getMonth()).map(dateKey));
 const selected = workouts.filter(workout => keys.has(workout.scheduled_date));
 const target = location.hash.slice(1);
 const targetVisible = selected.some(workout => target === `calendar-workout-${workout.id}`);
 useEffect(() => {
  if (!targetVisible) return;
  const card = document.getElementById(target);
  card?.focus({preventScroll: true});
  card?.scrollIntoView({block: 'nearest'});
 }, [location.key, target, targetVisible]);
 const minutes = selected.reduce((sum, workout) => sum + workout.duration_minutes, 0);
 const riddenSeconds = (rides || []).filter(ride => keys.has(rideDay(ride))).reduce((sum, ride) => sum + ride.duration_seconds, 0);
 // TSS is a bike-power metric, so it doesn't apply to Rest or Strength days.
 const tss = workout => workout.workout_type === 'Rest' || workout.workout_type === 'Strength' ? 0 : Math.round(workout.duration_minutes / 60 * (workout.target_intensity ?? .65) ** 2 * 100);
 const format = (day, options) => day.toLocaleDateString(undefined, options);
 const title = view === 'month' ? format(date, {month: 'long', year: 'numeric'})
  : view === 'day' ? format(date, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})
  : format(days[0], {month: 'short', day: 'numeric', year: 'numeric'}) + ' – ' + format(days[6], {month: 'short', day: 'numeric', year: 'numeric'});
 const year = date.getFullYear();
 const month = date.getMonth();
 const currentYear = new Date().getFullYear();
 const latestRideMonth = new Map<number, number>();
 let firstYear = Math.min(year, currentYear);
 let lastYear = Math.max(year, currentYear);
 const includeYear = (value: number) => {
  if (!Number.isFinite(value)) return;
  firstYear = Math.min(firstYear, value);
  lastYear = Math.max(lastYear, value);
 };
 for (const ride of rides ?? []) {
  const started = new Date(ride.started_at);
  const rideYear = started.getFullYear();
  includeYear(rideYear);
  latestRideMonth.set(rideYear, Math.max(latestRideMonth.get(rideYear) ?? 0, started.getMonth()));
 }
 for (const workout of workouts) includeYear(parseDateKey(workout.scheduled_date).getFullYear());
 for (const event of events ?? []) includeYear(parseDateKey(event.event_date).getFullYear());

 const jumpToMonth = (targetYear: number, targetMonth: number) => {
  onDateChange(new Date(targetYear, targetMonth, 1));
  setView('month');
 };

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
  <div className="calendar-period" role="group" aria-label="Jump to month and year">
   <label>Month
    <select value={month} onChange={event => jumpToMonth(year, Number(event.target.value))}>
     {Array.from({length: 12}, (_, index) => (
      <option key={index} value={index}>{format(new Date(year, index, 1), {month: 'long'})}</option>
     ))}
    </select>
   </label>
   <label>Year
    <select value={year} onChange={event => {
     const nextYear = Number(event.target.value);
     jumpToMonth(nextYear, latestRideMonth.get(nextYear) ?? month);
    }}>
     {Array.from({length: lastYear - firstYear + 1}, (_, index) => {
      const option = lastYear - index;
      return <option key={option} value={option}>{option}</option>;
     })}
    </select>
   </label>
  </div>
  {/* Each total and the open days are only shown once the workouts or rides behind them have loaded. */}
  {(workoutsKnown || rides) && <div className="calendar-summary" aria-live="polite">{workoutsKnown && <><span>Scheduled: <strong>{Math.floor(minutes / 60)}h {minutes % 60}m</strong></span><span>Estimated load: <strong>{selected.reduce((sum, workout) => sum + tss(workout), 0)} TSS</strong></span><span>Completed: <strong>{selected.filter(workout => workout.status === 'completed').length} / {selected.length}</strong></span></>}{rides && <span>Ridden: <strong>{splitMinutes(riddenSeconds)[0]}h {splitMinutes(riddenSeconds)[1]}m</strong></span>}</div>}
  <div className="calendar-scroll">
   <div className={'calendar-grid calendar-' + view}>
    {days.map(day => {
     const key = dateKey(day);
     const daily = workouts.filter(workout => workout.scheduled_date === key);
     const dailyEvents = (events || []).filter(evt => eventOnDay(evt, key));
     const dailyRides = (rides || []).filter(ride => rideDay(ride) === key).sort((a, b) => a.started_at.localeCompare(b.started_at));
     const today = key === dateKey(new Date());
     const exception = exceptionOn(availability, key);
     return <section key={key} className={'calendar-cell' + (today ? ' calendar-today' : '') + (view === 'month' && day.getMonth() !== date.getMonth() ? ' calendar-outside' : '') + (dragOverKey === key ? ' calendar-drop-target' : '')} aria-label={format(day, {dateStyle: 'full'})}
      onDragOver={draggable ? e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOverKey(key); } : undefined}
      onDragLeave={draggable ? e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverKey(current => current === key ? null : current); } : undefined}
      onDrop={draggable ? e => {
       e.preventDefault();
       setDragOverKey(null);
       const id = Number(e.dataTransfer.getData('text/plain'));
       const dropped = workouts.find(w => w.id === id);
       if (dropped && dropped.scheduled_date !== key) onReschedule(dropped, key);
       setDraggedWorkoutId(null);
      } : undefined}>
      <button className="calendar-date" aria-label={'View ' + format(day, {dateStyle: 'full'})} aria-current={today ? 'date' : undefined} onClick={() => {onDateChange(day); setView('day');}}>
       {format(day, {weekday: 'short', month: 'short', day: 'numeric'})}{today && <small>Today</small>}
      </button>
      {exception && (
       <p className={'calendar-availability' + (exception.hours === null ? ' is-blocked' : '')}>{availabilityLabel(exception)}</p>
      )}
      {dailyEvents.length > 0 && (
       <div className="calendar-events">
        {dailyEvents.map(evt => (
         onOpenEvent ? (
          <button key={evt.id} className={'calendar-event calendar-event-' + evt.event_type} onClick={() => onOpenEvent(evt)}>
           <span className="calendar-event-title">{EVENT_TYPE_ICON[evt.event_type] || '📌'} {evt.title}{evt.priority && <span className="calendar-event-priority" aria-label={PRIORITY_LABEL[evt.priority]}>{evt.priority}</span>}</span>
           {evt.end_date && <small className="calendar-event-location">{eventDayLabel(evt, key)}</small>}
           {evt.location && <small className="calendar-event-location">{evt.location}</small>}
          </button>
         ) : (
          <div key={evt.id} className={'calendar-event calendar-event-' + evt.event_type}>
           <span className="calendar-event-title">{EVENT_TYPE_ICON[evt.event_type] || '📌'} {evt.title}{evt.priority && <span className="calendar-event-priority" aria-label={PRIORITY_LABEL[evt.priority]}>{evt.priority}</span>}</span>
           {evt.end_date && <small className="calendar-event-location">{eventDayLabel(evt, key)}</small>}
           {evt.location && <small className="calendar-event-location">{evt.location}</small>}
          </div>
         )
        ))}
       </div>
      )}
      {dailyRides.length > 0 && (
       <div className="calendar-rides">
        {dailyRides.map(ride => {
         const body = <>
          <small>{ride.source === 'strava' ? 'Strava ride' : ride.source === 'wahoo' ? 'Wahoo ride' : 'Ride'}</small>
          <strong>{ride.name}</strong>
          <span>{rideSummary(ride, distanceUnit)}</span>
         </>;
         return onOpenRide
          ? <button key={ride.id} className="calendar-ride" aria-label={'Ride details: ' + ride.name} onClick={() => onOpenRide(ride)}>{body}</button>
          : <div key={ride.id} className="calendar-ride">{body}</div>;
        })}
       </div>
      )}
      <div className="calendar-workouts">
       {daily.length === 0 && dailyEvents.length === 0 && dailyRides.length === 0 && openDaysKnown && <p className="calendar-empty">Rest / Open day</p>}
       {daily.map(workout => <article key={workout.id} id={`calendar-workout-${workout.id}`} tabIndex={-1} className={'calendar-workout' + (workout.compliance ? ` compliance-${workout.compliance.state}` : '') + (draggedWorkoutId === workout.id ? ' calendar-dragging' : '')} style={workout.is_draft ? {borderStyle:'dashed', borderColor:'#ffb84d'} : undefined}
        draggable={draggable}
        onDragStart={draggable ? e => { setDraggedWorkoutId(workout.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(workout.id)); } : undefined}
        onDragEnd={draggable ? () => { setDraggedWorkoutId(null); setDragOverKey(null); } : undefined}>
        {workout.compliance && <p className={`calendar-compliance is-${workout.compliance.state}`}>{complianceText(workout.compliance)}</p>}
        {workout.plan?.limiter && <p className="calendar-limiter">{workout.plan.limiter}</p>}
        {workout.plan?.limiter && workout.plan.limiter_how && <div className="calendar-limiter">
         <RuleNote confirmed={workout.plan.limiter_confirmed}><p>{workout.plan.limiter_how}</p></RuleNote></div>}
        {workout.is_draft && (
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', padding:'6px 10px 0'}}>
          <span style={{fontSize:'9px', textTransform:'uppercase', fontWeight:700, color:'#ffb84d', letterSpacing:'.04em'}}>Draft · not visible to athlete</span>
          {onDeleteDraft && (
           <AsyncButton
            aria-label={'Remove draft: ' + workout.name}
            onClick={() => onDeleteDraft(workout)}
            style={{background:'transparent', border:'none', color:'#ff7070', cursor:'pointer', padding:'2px', display:'flex'}}>
            <X size={12}/>
           </AsyncButton>
          )}
         </div>
        )}
        {readOnly ? (
         <div className="calendar-workout-open" style={{cursor:'default'}}>
          <small>{workout.workout_type}</small><strong>{workout.name}</strong><span>{workout.duration_minutes} min · {tss(workout)} TSS{workout.fueling ? ` · ${workout.fueling.per_hour} g carbs/h (${workout.fueling.total} g)` : ''}</span>
         </div>
        ) : (
         <button className="calendar-workout-open" onClick={() => onOpen(workout)}>
          <small>{workout.workout_type}</small><strong>{workout.name}</strong><span>{workout.duration_minutes} min · {tss(workout)} TSS{workout.fueling ? ` · ${workout.fueling.per_hour} g carbs/h (${workout.fueling.total} g)` : ''}</span>
          {deviceBadges(workout.device_status).map(badge => (
           <em key={badge.provider} className={'calendar-device' + (badge.warning ? ' calendar-device-warning' : '')}>{badge.text}</em>
          ))}
         </button>
        )}
        {readOnly ? (
         <span className="calendar-status" style={{cursor:'default'}}>{workout.status === 'completed' ? '✓ Completed' : '○ Planned'}</span>
        ) : (
         <AsyncButton className="calendar-status" aria-label={(workout.status === 'completed' ? 'Mark planned: ' : 'Mark completed: ') + workout.name} onClick={() => onToggle(workout)}>{workout.status === 'completed' ? '✓ Completed' : '○ Planned'}</AsyncButton>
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
