import AsyncButton from './AsyncButton';
import type {CalendarEvent} from '../types/types';
import type {NewEventInput} from '../api/events';
import React, {useState} from 'react';
import {Pencil, Trash2, Users, XCircle} from 'lucide-react';
import EventForm from './EventForm';
import RacePacing from './RacePacing';
import RaceResult from './RaceResult';
import {eventDateRange, PRIORITY_LABEL} from '../utils/eventDates';
import {raceTypeLabel} from '../utils/raceTypes';
import {useDialog} from '../hooks/useDialog';

const EVENT_TYPE_LABEL: Record<string, string> = {race: 'Bike Race', run: 'Running Event', club: 'Club Event', heat_camp: 'Heat camp', altitude_camp: 'Altitude camp', other: 'Other'};

// Click-through detail view for a calendar event: read-only for anyone who
// didn't create it, editable/deletable in place for whoever did (an
// athlete/coach's own event, or a coach's own assigned one). Announcements
// additionally show who's joined and let the viewer join/leave.
export default function EventDetailModal({event, canEdit, canDelete = canEdit, onClose, onSave, onDelete, saving, onJoin, onLeave, joining}: {
 event: CalendarEvent;
 canEdit: boolean;
 // A coach's event on the athlete's own calendar can be removed but not edited.
 canDelete?: boolean;
 onClose: () => void;
 onSave: (input: Partial<NewEventInput>) => void;
 onDelete: () => Promise<void>;
 saving: boolean;
 onJoin?: () => void;
 onLeave?: () => void;
 joining?: boolean;
}) {
 const [editing, setEditing] = useState(false);
 const dialogRef = useDialog(true, onClose);
 const isAnnouncement = event.visibility === 'announcement';

 return (
  <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1200, padding:'16px'}}>
   <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="event-detail-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'480px', width:'100%', maxHeight:'calc(100vh - 32px)', overflowY:'auto', boxSizing:'border-box'}}>
    <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
     <div>
      <span className="kicker">{EVENT_TYPE_LABEL[event.event_type] || event.event_type}{event.race_type && ` · ${raceTypeLabel(event.race_type)}`}{event.priority && ` · ${PRIORITY_LABEL[event.priority]}`}</span>
      <h3 id="event-detail-title" style={{margin:'4px 0 0', fontSize:'20px', color:'#f5f7fb'}}>{editing ? 'Edit Event' : event.title}</h3>
     </div>
     <button type="button" aria-label="Close" onClick={onClose} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
      <XCircle size={20}/>
     </button>
    </div>

    {editing ? (
     <EventForm
      onSave={onSave}
      saving={saving}
      submitLabel="Save Changes"
      initial={{title: event.title, description: event.description, event_type: event.event_type, event_date: event.event_date, end_date: event.end_date, priority: event.priority, race_type: event.race_type, location: event.location, link: event.link}}
      allowPriority={!isAnnouncement}
     />
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
      <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Date</small>
        <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{eventDateRange(event)}</strong>
       </div>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Location</small>
        <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{event.location || '—'}</strong>
       </div>
      </div>

      {event.description && <p style={{color:'#c7cedb', fontSize:'13px', margin:0, lineHeight:'1.5'}}>{event.description}</p>}

      {event.event_type === 'race' && !isAnnouncement && <RaceResult eventId={event.id}/>}
      {event.event_type === 'race' && !isAnnouncement && <RacePacing eventId={event.id} raceType={event.race_type}/>}

      {event.link && (
       <a href={event.link} target="_blank" rel="noopener noreferrer" style={{color:'#8ecbff', fontSize:'13px', overflowWrap:'anywhere'}}>{event.link} ↗</a>
      )}

      {event.visibility !== 'personal' && (
       <small style={{color:'#828d9d'}}>
        {isAnnouncement ? 'Sent as an announcement' : `Added by ${event.created_by_name}`}
       </small>
      )}

      {isAnnouncement && (
       <div style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', gap:'10px', flexWrap:'wrap'}}>
         <span style={{display:'flex', alignItems:'center', gap:'6px', fontSize:'13px', color:'#c7cedb'}}>
          <Users size={14}/> {event.participant_count} joined
         </span>
         {(onJoin || onLeave) && (
          <button
           onClick={event.joined ? onLeave : onJoin}
           disabled={joining}
           style={{background: event.joined ? 'transparent' : '#9cff78', color: event.joined ? '#828d9d' : '#0c1017', border: event.joined ? '1px solid #252e3e' : 'none', padding:'6px 14px', borderRadius:'8px', fontSize:'12px', fontWeight:700, cursor:'pointer'}}>
           {joining ? 'Please wait…' : event.joined ? 'Leave' : 'Join'}
          </button>
         )}
        </div>
        {event.participant_names.length > 0 && (
         <p style={{margin:'8px 0 0', fontSize:'12px', color:'#828d9d', overflowWrap:'anywhere'}}>{event.participant_names.join(', ')}</p>
        )}
       </div>
      )}
     </div>
    )}

    {canDelete && !editing && (
     <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:'20px', paddingTop:'16px', borderTop:'1px solid #252e3e'}}>
      <AsyncButton
       onClick={onDelete}
       style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
       <Trash2 size={14}/> Delete
      </AsyncButton>
      {canEdit && <button
       onClick={() => setEditing(true)}
       style={{background:'#171e2c', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
       <Pencil size={14}/> Edit
      </button>}
     </div>
    )}
   </div>
  </div>
 );
}
