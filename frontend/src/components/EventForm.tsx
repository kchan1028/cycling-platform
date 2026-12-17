import BusyButton from './BusyButton';
import type {NewEventInput} from '../api/events';
import React, {useId, useState} from 'react';
import {PRIORITY_LABEL, type RacePriority} from '../utils/eventDates';
import {RACE_TYPES, type RaceType} from '../utils/raceTypes';

const EVENT_TYPES: {value: NewEventInput['event_type']; label: string}[] = [
 {value: 'race', label: 'Bike Race'},
 {value: 'run', label: 'Running Event'},
 {value: 'club', label: 'Club Event'},
 {value: 'heat_camp', label: 'Heat camp'},
 {value: 'altitude_camp', label: 'Altitude camp'},
 {value: 'other', label: 'Other'},
];

// Form for a calendar event (a race, run, or club meetup, as
// distinct from a training Workout). Shared by an athlete/coach adding one
// to their own calendar, a coach assigning one to a coached athlete, and an
// admin drafting a location-targeted announcement — each just customizes
// how the location field is labeled/required.
export default function EventForm({onSave, saving, initial, allowPriority = true, locationLabel = 'Location (optional)', locationPlaceholder = 'e.g. City Park Loop', locationRequired = false, locationHelp, submitLabel = 'Add Event'}: {
 onSave: (input: NewEventInput) => void;
 saving: boolean;
 // Prefills the form for editing an existing event rather than creating one.
 initial?: NewEventInput;
 // Races on a rider's own calendar can be ranked A, B or C; shared announcements can't.
 allowPriority?: boolean;
 locationLabel?: string;
 locationPlaceholder?: string;
 locationRequired?: boolean;
 locationHelp?: string;
 submitLabel?: string;
}) {
 const [title, setTitle] = useState(initial?.title || '');
 const [description, setDescription] = useState(initial?.description || '');
 const [eventType, setEventType] = useState<NewEventInput['event_type']>(initial?.event_type || 'race');
 const [eventDate, setEventDate] = useState(initial?.event_date || '');
 const [endDate, setEndDate] = useState(initial?.end_date || '');
 const [priority, setPriority] = useState<RacePriority>(initial?.priority || '');
 const [raceType, setRaceType] = useState<RaceType | ''>(initial?.race_type || '');
 const [location, setLocation] = useState(initial?.location || '');
 const [link, setLink] = useState(initial?.link || '');
 const uid = useId();
 const fid = (name: string) => `${uid}-${name}`;

 const handleSubmit = (event: React.FormEvent) => {
  event.preventDefault();
  onSave({title: title.trim(), description: description.trim(), event_type: eventType, event_date: eventDate, end_date: endDate && endDate !== eventDate ? endDate : null,
   priority: eventType === 'race' && allowPriority ? priority : '', race_type: eventType === 'race' ? raceType : '', location: location.trim(), link: link.trim()});
 };

 return (
  <form onSubmit={handleSubmit} style={{display:'flex', flexDirection:'column', gap:'14px'}}>
   <div>
    <label htmlFor={fid('title')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Event Title</label>
    <input
     id={fid('title')}
     type="text"
     placeholder="e.g. Downtown Criterium"
     value={title}
     onChange={e => setTitle(e.target.value)}
     required
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
    />
   </div>

   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px'}}>
    <div>
     <label htmlFor={fid('type')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Event Type</label>
     <select
      id={fid('type')}
      value={eventType}
      onChange={e => setEventType(e.target.value as NewEventInput['event_type'])}
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}>
      {EVENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
     </select>
    </div>
    <div>
     <label htmlFor={fid('date')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Date</label>
     <input
      id={fid('date')}
      type="date"
      value={eventDate}
      onChange={e => setEventDate(e.target.value)}
      required
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
     />
    </div>
   </div>

   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px'}}>
    <div>
     <label htmlFor={fid('end-date')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Last day (optional)</label>
     <input
      id={fid('end-date')}
      type="date"
      value={endDate}
      min={eventDate || undefined}
      onChange={e => setEndDate(e.target.value)}
      aria-describedby={fid('end-date-help')}
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
     />
     <small id={fid('end-date-help')} style={{color:'#828d9d', display:'block', marginTop:'4px'}}>For a stage race or other event over several days.</small>
    </div>
    {eventType === 'race' && allowPriority && (
     <div>
      <label htmlFor={fid('priority')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Race priority</label>
      <select
       id={fid('priority')}
       value={priority}
       onChange={e => setPriority(e.target.value as RacePriority)}
       aria-describedby={fid('priority-help')}
       style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}>
       <option value="">Not ranked</option>
       {(['A', 'B', 'C'] as const).map(rank => <option key={rank} value={rank}>{PRIORITY_LABEL[rank]}</option>)}
      </select>
      <small id={fid('priority-help')} style={{color:'#828d9d', display:'block', marginTop:'4px'}}>A: a season goal. B: a short taper. C: train through it.</small>
     </div>
    )}
   </div>

   {eventType === 'race' && (
    <div>
     <label htmlFor={fid('race-type')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Race type</label>
     <select
      id={fid('race-type')}
      value={raceType}
      onChange={e => setRaceType(e.target.value as RaceType | '')}
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}>
      <option value="">Not set</option>
      {RACE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
     </select>
    </div>
   )}

   <div>
    <label htmlFor={fid('location')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>{locationLabel}</label>
    <input
     id={fid('location')}
     type="text"
     placeholder={locationPlaceholder}
     value={location}
     onChange={e => setLocation(e.target.value)}
     required={locationRequired}
     aria-describedby={locationHelp ? fid('location-help') : undefined}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
    />
    {locationHelp && <small id={fid('location-help')} style={{color:'#828d9d', display:'block', marginTop:'4px'}}>{locationHelp}</small>}
   </div>

   <div>
    <label htmlFor={fid('link')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>External Link (optional)</label>
    <input
     id={fid('link')}
     type="url"
     placeholder="e.g. https://usacycling.org/race/12345"
     value={link}
     onChange={e => setLink(e.target.value)}
     aria-describedby={fid('link-help')}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
    />
    <small id={fid('link-help')} style={{color:'#828d9d', display:'block', marginTop:'4px'}}>Registration page, club site, or route — shown as a link on the calendar.</small>
   </div>

   <div>
    <label htmlFor={fid('description')} style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Description (optional)</label>
    <textarea
     id={fid('description')}
     rows={2}
     placeholder="Any details worth noting"
     value={description}
     onChange={e => setDescription(e.target.value)}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', resize:'vertical', fontFamily:'inherit'}}
    />
   </div>

   <div style={{display:'flex', justifyContent:'flex-end'}}>
    <BusyButton type="submit" aria-busy={saving} disabled={saving} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
     {submitLabel}
    </BusyButton>
   </div>
  </form>
 );
}
