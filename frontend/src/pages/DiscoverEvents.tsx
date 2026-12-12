import type {CalendarEvent} from '../types/types';
import React, {useEffect, useState} from 'react';
import {CalendarDays, MapPin, Search, Users} from 'lucide-react';
import EventDetailModal from '../components/EventDetailModal';
import {deleteEvent, discoverEvents, joinEvent, leaveEvent, updateEvent, type NewEventInput} from '../api/events';
import {eventDateRange} from '../utils/eventDates';

const EVENT_TYPE_LABEL: Record<string, string> = {race: 'Bike Race', run: 'Running Event', club: 'Club Event', other: 'Other'};

// Browse every announcement in the system — not just ones matching your own
// home location — and join one to add it to your own calendar.
export default function DiscoverEvents({viewerAthleteId}: {viewerAthleteId?: number}) {
 const [events, setEvents] = useState<CalendarEvent[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [query, setQuery] = useState('');
 const [viewEvent, setViewEvent] = useState<CalendarEvent | null>(null);
 const [busyId, setBusyId] = useState<number | null>(null);

 useEffect(() => {
  setLoading(true);
  discoverEvents()
   .then(setEvents)
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, []);

 const replaceEvent = (updated: CalendarEvent) => {
  setEvents(previous => previous.map(e => e.id === updated.id ? updated : e));
  setViewEvent(current => current && current.id === updated.id ? updated : current);
 };

 const handleToggleJoin = async (event: CalendarEvent, joining: boolean) => {
  setBusyId(event.id);
  setError('');
  try {
   const updated = joining ? await joinEvent(event.id) : await leaveEvent(event.id);
   replaceEvent(updated);
  } catch (err) { setError(err.message); }
  finally { setBusyId(null); }
 };

 const handleUpdateEvent = async (input: Partial<NewEventInput>) => {
  if (!viewEvent) return;
  setBusyId(viewEvent.id);
  try {
   const updated = await updateEvent(viewEvent.id, input);
   replaceEvent(updated);
  } catch (err) { setError(err.message); }
  finally { setBusyId(null); }
 };

 const handleDeleteEvent = async () => {
  if (!viewEvent) return;
  try {
   await deleteEvent(viewEvent.id);
   setEvents(previous => previous.filter(e => e.id !== viewEvent.id));
   setViewEvent(null);
  } catch (err) { setError(err.message); }
 };

 const needle = query.trim().toLowerCase();
 const filtered = needle
  ? events.filter(e => e.title.toLowerCase().includes(needle) || e.location.toLowerCase().includes(needle))
  : events;

 return (
  <>
   <header>
    <div>
     <span className="kicker">Discover</span>
     <h1>Find Events</h1>
     <p>Browse race, run, and club announcements from every location, and join the ones you want on your own calendar.</p>
    </div>
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}

   <div style={{position:'relative', margin:'20px 0'}}>
    <Search size={16} style={{position:'absolute', left:'14px', top:'50%', transform:'translateY(-50%)', color:'#828d9d'}}/>
    <input
     type="text"
     placeholder="Search by title or location…"
     value={query}
     onChange={e => setQuery(e.target.value)}
     style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px 10px 38px', borderRadius:'10px', outline:'none'}}
    />
   </div>

   <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
    {loading ? (
     <p style={{color:'#828d9d'}}>Loading…</p>
    ) : filtered.length === 0 ? (
     <div style={{textAlign:'center', padding:'30px 20px', color:'#828d9d'}}>
      <CalendarDays size={32} style={{margin:'0 auto 10px', opacity:0.5}}/>
      <p style={{margin:0}}>{events.length === 0 ? 'No events announced yet.' : 'No events match your search.'}</p>
     </div>
    ) : (
     <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
      {filtered.map(event => (
       <div key={event.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'12px', background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px 18px'}}>
        <button onClick={() => setViewEvent(event)} style={{background:'transparent', border:'none', textAlign:'left', cursor:'pointer', flex:'1 1 260px', padding:0}}>
         <div style={{display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap'}}>
          <strong style={{fontSize:'15px', color:'#f5f7fb'}}>{event.title}</strong>
          <span style={{fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>{EVENT_TYPE_LABEL[event.event_type] || event.event_type}</span>
         </div>
         <div style={{display:'flex', alignItems:'center', gap:'14px', flexWrap:'wrap', marginTop:'4px', fontSize:'12px', color:'#828d9d'}}>
          <span style={{display:'flex', alignItems:'center', gap:'4px'}}><CalendarDays size={13}/> {eventDateRange(event)}</span>
          {event.location && <span style={{display:'flex', alignItems:'center', gap:'4px'}}><MapPin size={13}/> {event.location}</span>}
          <span style={{display:'flex', alignItems:'center', gap:'4px'}}><Users size={13}/> {event.participant_count} joined</span>
         </div>
        </button>
        <button
         onClick={() => handleToggleJoin(event, !event.joined)}
         disabled={busyId === event.id}
         style={{background: event.joined ? 'transparent' : '#9cff78', color: event.joined ? '#828d9d' : '#0c1017', border: event.joined ? '1px solid #252e3e' : 'none', padding:'8px 16px', borderRadius:'10px', fontWeight:700, fontSize:'13px', cursor:'pointer', whiteSpace:'nowrap'}}>
         {busyId === event.id ? 'Please wait…' : event.joined ? '✓ Joined' : 'Join'}
        </button>
       </div>
      ))}
     </div>
    )}
   </section>

   {viewEvent && (
    <EventDetailModal
     event={viewEvent}
     canEdit={viewEvent.created_by === viewerAthleteId}
     onClose={() => setViewEvent(null)}
     onSave={handleUpdateEvent}
     onDelete={handleDeleteEvent}
     saving={busyId === viewEvent.id}
     onJoin={() => handleToggleJoin(viewEvent, true)}
     onLeave={() => handleToggleJoin(viewEvent, false)}
     joining={busyId === viewEvent.id}
    />
   )}
  </>
 );
}
