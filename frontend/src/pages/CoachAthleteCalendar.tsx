import type {Athlete, Workout} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link, useParams} from 'react-router-dom';
import {ChevronLeft, Send} from 'lucide-react';
import TrainingCalendar from '../sections/TrainingCalendar';
import {deleteDraftWorkout, getCoachedAthleteWorkouts, publishDraftPlan} from '../api/coach';

export default function CoachAthleteCalendar() {
 const {athleteId} = useParams();
 const [athlete, setAthlete] = useState<Athlete | null>(null);
 const [workouts, setWorkouts] = useState<Workout[]>([]);
 const [calendarDate, setCalendarDate] = useState(new Date());
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [publishing, setPublishing] = useState(false);

 useEffect(() => {
  setLoading(true);
  getCoachedAthleteWorkouts(Number(athleteId))
   .then(data => { setAthlete(data.athlete); setWorkouts(data.workouts); })
   .catch(err => setError(err.message))
   .finally(() => setLoading(false));
 }, [athleteId]);

 const draftCount = workouts.filter(w => w.is_draft).length;

 const handleDeleteDraft = async (workout: Workout) => {
  setError('');
  try {
   await deleteDraftWorkout(Number(athleteId), workout.id);
   setWorkouts(previous => previous.filter(w => w.id !== workout.id));
  } catch (err) { setError(err.message); }
 };

 const handlePublish = async () => {
  setPublishing(true);
  setError('');
  setMessage('');
  try {
   const published = await publishDraftPlan(Number(athleteId));
   const publishedIds = new Set(published.map((w: Workout) => w.id));
   setWorkouts(previous => previous.map(w => publishedIds.has(w.id) ? {...w, is_draft: false} : w));
   setMessage(`Published ${published.length} workouts — ${athlete?.name} can now see them.`);
  } catch (err) { setError(err.message); }
  finally { setPublishing(false); }
 };

 return (
  <>
   <header>
    <div>
     <Link to="/coaching" style={{color:'#8ecbff', fontSize:'13px', textDecoration:'none', display:'flex', alignItems:'center', gap:'4px', marginBottom:'8px'}}>
      <ChevronLeft size={14}/> Back to My Athletes
     </Link>
     <span className="kicker">Coach View</span>
     <h1>{athlete ? `${athlete.name}'s Calendar` : 'Athlete Calendar'}</h1>
     <p>Draft workouts you've assigned stay hidden from {athlete?.name || 'the athlete'} until you publish them. Remove any you don't want before then.</p>
    </div>
    {draftCount > 0 && (
     <button
      onClick={handlePublish}
      disabled={publishing}
      style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 18px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap'}}>
      <Send size={16}/> {publishing ? 'Publishing…' : `Publish ${draftCount} Draft Workout${draftCount === 1 ? '' : 's'}`}
     </button>
    )}
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}
   {message && <p style={{color:'#9cff78', margin:'16px 0 0'}}>{message}</p>}

   {loading ? (
    <p style={{color:'#828d9d', marginTop:'20px'}}>Loading…</p>
   ) : (
    <div style={{marginTop:'20px'}}>
     <TrainingCalendar date={calendarDate} onDateChange={setCalendarDate} workouts={workouts} onDeleteDraft={handleDeleteDraft} readOnly />
    </div>
   )}
  </>
 );
}
