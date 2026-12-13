import type {CalendarEvent} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Megaphone, Plus} from 'lucide-react';
import EventForm from '../components/EventForm';
import EventDetailModal from '../components/EventDetailModal';
import {createAnnouncement, deleteAnnouncement, getAnnouncements, joinEvent, leaveEvent, updateAnnouncement, type NewEventInput} from '../api/events';
import {eventDateRange} from '../utils/eventDates';

const EVENT_TYPE_LABEL: Record<string, string> = {race: 'Bike Race', run: 'Running Event', club: 'Club Event', heat_camp: 'Heat camp', altitude_camp: 'Altitude camp', other: 'Other'};

export default function AdminAnnouncements() {
 const [announcements, setAnnouncements] = useState<CalendarEvent[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [showBuilder, setShowBuilder] = useState(false);
 const [saving, setSaving] = useState(false);
 const [viewEvent, setViewEvent] = useState<CalendarEvent | null>(null);
 const [busy, setBusy] = useState(false);

 useEffect(() => {
  setLoading(true);
  getAnnouncements()
   .then(setAnnouncements)
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const replaceAnnouncement = (updated: CalendarEvent) => {
  setAnnouncements(previous => previous.map(a => a.id === updated.id ? updated : a));
  setViewEvent(current => current && current.id === updated.id ? updated : current);
 };

 const handleCreate = async (input: NewEventInput) => {
  setError('');
  setMessage('');
  setSaving(true);
  try {
   const created = await createAnnouncement(input);
   setAnnouncements(previous => [created, ...previous]);
   setShowBuilder(false);
   setMessage(`Sent "${created.title}" to every athlete whose home location is "${created.location}".`);
  } catch (err) { setError(err.message); }
  finally { setSaving(false); }
 };

 const handleUpdate = async (input: Partial<NewEventInput>) => {
  if (!viewEvent) return;
  setBusy(true);
  setError('');
  try {
   const updated = await updateAnnouncement(viewEvent.id, input);
   replaceAnnouncement(updated);
   setMessage(`Updated "${updated.title}".`);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 const handleDelete = async () => {
  if (!viewEvent) return;
  setError('');
  try {
   await deleteAnnouncement(viewEvent.id);
   setAnnouncements(previous => previous.filter(a => a.id !== viewEvent.id));
   setViewEvent(null);
  } catch (err) { setError(err.message); }
 };

 const handleToggleJoin = async (joining: boolean) => {
  if (!viewEvent) return;
  setBusy(true);
  try {
   const updated = joining ? await joinEvent(viewEvent.id) : await leaveEvent(viewEvent.id);
   replaceAnnouncement(updated);
  } catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 return (
  <>
   <header>
    <div>
     <span className="kicker">Admin Tools</span>
     <h1>Event Announcements</h1>
     <p>Broadcast a race, run, or club event to every athlete whose home location matches. Any admin can view, edit, or delete any announcement here — not just the one who sent it.</p>
    </div>
    <button
     onClick={() => setShowBuilder(show => !show)}
     style={{background: showBuilder ? 'transparent' : '#8ecbff', color: showBuilder ? '#8ecbff' : '#0c1017', border: showBuilder ? '1px solid #252e3e' : 'none', padding:'10px 16px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap'}}>
     {showBuilder ? 'Cancel' : <><Plus size={16}/> New announcement</>}
    </button>
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}
   {message && <p style={{color:'#9cff78', margin:'16px 0 0'}}>{message}</p>}

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', margin:'25px 0'}}>
    {showBuilder && (
     <div style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'20px', marginBottom:'20px'}}>
      <EventForm
       allowPriority={false}
       onSave={handleCreate}
       saving={saving}
       locationLabel="Target Home Location"
       locationPlaceholder="e.g. Denver, CO"
       locationRequired
       locationHelp="Matched exactly (case-insensitive) against each athlete's home location — set on their profile. Only athletes with a matching location will see this on their calendar."
       submitLabel="Broadcast Announcement"
      />
     </div>
    )}

    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : announcements.length === 0 ? (
     <div style={{textAlign:'center', padding:'30px 20px', color:'#828d9d'}}>
      <Megaphone size={32} style={{margin:'0 auto 10px', opacity:0.5}}/>
      <p style={{margin:0}}>No announcements sent yet.</p>
     </div>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {announcements.map(event => (
       <button
        key={event.id}
        onClick={() => setViewEvent(event)}
        style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'10px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'10px', padding:'12px 16px', width:'100%', textAlign:'left', cursor:'pointer', font:'inherit', color:'inherit'}}>
        <div>
         <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{event.title}</strong>
         <span style={{marginLeft:'8px', fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>{EVENT_TYPE_LABEL[event.event_type] || event.event_type}</span>
         <div style={{fontSize:'12px', color:'#828d9d'}}>{eventDateRange(event)} · Targets "{event.location}" · Sent by {event.created_by_name} · {event.participant_count} joined</div>
        </div>
       </button>
      ))}
     </div>
    )}
   </section>

   {viewEvent && (
    <EventDetailModal
     event={viewEvent}
     canEdit
     onClose={() => setViewEvent(null)}
     onSave={handleUpdate}
     onDelete={handleDelete}
     saving={busy}
     onJoin={() => handleToggleJoin(true)}
     onLeave={() => handleToggleJoin(false)}
     joining={busy}
    />
   )}
  </>
 );
}
