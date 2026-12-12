import React, {useId, useState} from 'react';
import {CalendarDays, ChevronLeft, ChevronRight, X} from 'lucide-react';
import {useDialog} from '../hooks/useDialog';
import {calendarDays, dateKey, parseDateKey} from '../utils/calendarDates';

const monthNames = Array.from({length: 12}, (_, month) =>
 new Date(2000, month, 1).toLocaleDateString(undefined, {month:'long'}));
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function isActivityDate(value: string) {
 return /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(parseDateKey(value)) === value;
}

export default function ActivityDateField({label, value, onChange, earliestYear, initialDate}: {
 label: string;
 value: string;
 onChange: (date: string) => void;
 earliestYear: number;
 initialDate: string;
}) {
 const [open, setOpen] = useState(false);
 const [touched, setTouched] = useState(false);
 const [visibleMonth, setVisibleMonth] = useState(() => new Date());
 const id = useId();
 const dialogRef = useDialog(open, () => setOpen(false));
 const invalid = touched && value !== '' && !isActivityDate(value);
 const currentYear = new Date().getFullYear();
 const year = visibleMonth.getFullYear();
 const month = visibleMonth.getMonth();
 const firstYear = Math.min(earliestYear, year, currentYear);
 const lastYear = Math.max(currentYear, year);
 const years = Array.from({length: lastYear - firstYear + 1}, (_, index) => lastYear - index);

 function openCalendar() {
  const date = isActivityDate(value) ? parseDateKey(value)
   : isActivityDate(initialDate) ? parseDateKey(initialDate) : new Date();
  setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  setOpen(true);
 }

 return (
  <div className="activity-date-field">
   <label htmlFor={id}>{label}</label>
   <div className="activity-date-input">
    <input id={id} type="text" value={value} placeholder="YYYY-MM-DD" maxLength={10}
     aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined}
     onChange={event => onChange(event.target.value)} onBlur={() => setTouched(true)}/>
    <button type="button" aria-label={`Open ${label.toLowerCase()} calendar`} aria-haspopup="dialog" aria-expanded={open} onClick={openCalendar}>
     <CalendarDays size={17} aria-hidden="true"/>
    </button>
   </div>
   {invalid && <small id={`${id}-error`}>Enter a date as YYYY-MM-DD.</small>}
   {open && (
    <div className="activity-date-overlay" onClick={event => { if (event.target === event.currentTarget) setOpen(false); }}>
     <div ref={dialogRef} className="activity-date-dialog" role="dialog" aria-modal="true"
      aria-labelledby={`${id}-title`} tabIndex={-1}>
      <div className="activity-date-heading">
       <h2 id={`${id}-title`}>Choose {label.toLowerCase()}</h2>
       <button type="button" className="outline" aria-label="Close calendar" onClick={() => setOpen(false)}><X size={17}/></button>
      </div>
      <div className="activity-date-month">
       <button type="button" className="outline" aria-label="Previous month" disabled={year === firstYear && month === 0}
        onClick={() => setVisibleMonth(new Date(year, month - 1, 1))}><ChevronLeft size={17}/></button>
       <select aria-label="Month" value={month} onChange={event => setVisibleMonth(new Date(year, Number(event.target.value), 1))}>
        {monthNames.map((name, index) => <option key={name} value={index}>{name}</option>)}
       </select>
       <select aria-label="Year" value={year} onChange={event => setVisibleMonth(new Date(Number(event.target.value), month, 1))}>
        {years.map(option => <option key={option} value={option}>{option}</option>)}
       </select>
       <button type="button" className="outline" aria-label="Next month" disabled={year === lastYear && month === 11}
        onClick={() => setVisibleMonth(new Date(year, month + 1, 1))}><ChevronRight size={17}/></button>
      </div>
      <div className="activity-date-grid" role="group" aria-label={`${monthNames[month]} ${year}`}>
       {weekdays.map(day => <span key={day} aria-hidden="true">{day}</span>)}
       {calendarDays(visibleMonth, 'month').map(date => {
        const key = dateKey(date);
        return date.getMonth() === month
         ? <button key={key} type="button" aria-label={date.toLocaleDateString(undefined, {dateStyle:'full'})}
             aria-pressed={key === value} aria-current={key === dateKey(new Date()) ? 'date' : undefined} onClick={() => {
              onChange(key);
              setOpen(false);
             }}>{date.getDate()}</button>
         : <span key={key} aria-hidden="true"/>;
       })}
      </div>
     </div>
    </div>
   )}
  </div>
 );
}
