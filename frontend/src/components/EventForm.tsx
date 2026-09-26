import type {NewEventInput} from '../api/events';
import React, {useState} from 'react';

const EVENT_TYPES: {value: NewEventInput['event_type']; label: string}[] = [
 {value: 'race', label: 'Bike Race'},
 {value: 'run', label: 'Running Event'},
 {value: 'club', label: 'Club Event'},
 {value: 'other', label: 'Other'},
];

// Form for a single-day calendar event (a race, run, or club meetup, as
// distinct from a training Workout). Shared by an athlete/coach adding one
// to their own calendar, a coach assigning one to a coached athlete, and an
// admin drafting a location-targeted announcement — each just customizes
// how the location field is labeled/required.
export default function EventForm({onSave, saving, initial, locationLabel = 'Location (optional)', locationPlaceholder = 'e.g. City Park Loop', locationRequired = false, locationHelp, submitLabel = 'Add Event'}: {
 onSave: (input: NewEventInput) => void;
 saving: boolean;
 // Prefills the form for editing an existing event rather than creating one.
 initial?: NewEventInput;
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
 const [location, setLocation] = useState(initial?.location || '');
 const [link, setLink] = useState(initial?.link || '');

 const handleSubmit = (event: React.FormEvent) => {
  event.preventDefault();
  onSave({title: title.trim(), description: description.trim(), event_type: eventType, event_date: eventDate, location: location.trim(), link: link.trim()});
 };

 return (
  <form onSubmit={handleSubmit} style={{display:'flex', flexDirection:'column', gap:'14px'}}>
   <div>
    <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Event Title</label>
    <input
     type="text"
     placeholder="e.g. Downtown Criterium"
     value={title}
     onChange={e => setTitle(e.target.value)}
     required
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
    />
   </div>

   <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px'}}>
    <div>
     <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Event Type</label>
     <select
      value={eventType}
      onChange={e => setEventType(e.target.value as NewEventInput['event_type'])}
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}>
      {EVENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
     </select>
    </div>
    <div>
     <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Date</label>
     <input
      type="date"
      value={eventDate}
      onChange={e => setEventDate(e.target.value)}
      required
      style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
     />
    </div>
   </div>

   <div>
    <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>{locationLabel}</label>
    <input
     type="text"
     placeholder={locationPlaceholder}
     value={location}
     onChange={e => setLocation(e.target.value)}
     required={locationRequired}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
    />
    {locationHelp && <small style={{color:'#828d9d', display:'block', marginTop:'4px'}}>{locationHelp}</small>}
   </div>

   <div>
    <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>External Link (optional)</label>
    <input
     type="url"
     placeholder="e.g. https://usacycling.org/race/12345"
     value={link}
     onChange={e => setLink(e.target.value)}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
    />
    <small style={{color:'#828d9d', display:'block', marginTop:'4px'}}>Registration page, club site, or route — shown as a link on the calendar.</small>
   </div>

   <div>
    <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Description (optional)</label>
    <textarea
     rows={2}
     placeholder="Any details worth noting"
     value={description}
     onChange={e => setDescription(e.target.value)}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none', resize:'vertical', fontFamily:'inherit'}}
    />
   </div>

   <div style={{display:'flex', justifyContent:'flex-end'}}>
    <button type="submit" disabled={saving} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
     {saving ? 'Saving…' : submitLabel}
    </button>
   </div>
  </form>
 );
}
