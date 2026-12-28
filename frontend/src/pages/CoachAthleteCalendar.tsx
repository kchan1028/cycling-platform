import {formatDay} from '../utils/calendarDates';
import type {Athlete, CalendarEvent, WeekSuggestion, Workout, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link, useLocation, useParams} from 'react-router-dom';
import {CalendarPlus, ChevronLeft, CopyPlus, Send, XCircle} from 'lucide-react';
import TrainingCalendar from '../sections/TrainingCalendar';
import AssignPlanControl from '../components/AssignPlanControl';
import WorkoutBlockDialog from '../components/WorkoutBlockDialog';
import {blockResultMessage} from '../utils/workoutBlock';
import AthleteProfilePanel from '../components/AthleteProfilePanel';
import PowerProfile from '../components/PowerProfile';
import {RepeatabilityPanel} from '../components/Repeatability';
import {RecoveryPanel} from '../components/Recovery';
import {limiterNote} from '../utils/powerProfile';
import RiderProfileComparison from '../components/RiderProfileComparison';
import ChartHeading from '../components/ChartHeading';
import {riderProfileFinding} from '../utils/riderProfile';
import CoachRideFeedback from '../components/CoachRideFeedback';
import GoalProgress from '../components/GoalProgress';
import WeekSuggestions from '../components/week/WeekSuggestions';
import SeasonPlan from '../components/week/SeasonPlan';
import CalendarFeedPanel from '../components/CalendarFeedPanel';
import {AvailabilityList} from '../components/week/DateAvailability';
import {getCoachedAvailability, type Availability} from '../api/availability';
import TrainingBlockReview from '../components/week/TrainingBlockReview';
import EventForm from '../components/EventForm';
import EventDetailModal from '../components/EventDetailModal';
import {EVENTS_ENABLED} from '../features';
import {applyCoachedWeekSuggestions, deleteDraftWorkout, getCoachTemplates, getCoachedAthleteWorkouts, publishDraftPlan, type AthleteProfile} from '../api/coach';
import {assignEvent, deleteEvent, updateEvent, type NewEventInput} from '../api/events';

// One page per athlete: switching athletes remounts it, so nothing from the
// previous athlete (calendar, profile, a form mid-edit) can show for the next.
export default function CoachAthleteCalendar({viewerAthleteId}: {viewerAthleteId?: number}) {
 const {athleteId} = useParams();
 return <AthleteCalendar key={athleteId} athleteId={athleteId} viewerAthleteId={viewerAthleteId}/>;
}

function AthleteCalendar({athleteId, viewerAthleteId}: {athleteId?: string; viewerAthleteId?: number}) {
 const [athlete, setAthlete] = useState<Athlete | null>(null);
 const [suggestions, setSuggestions] = useState<WeekSuggestion[]>([]);
 const [workouts, setWorkouts] = useState<Workout[]>([]);
 const [events, setEvents] = useState<CalendarEvent[]>([]);
 const [groups, setGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [profile, setProfile] = useState<AthleteProfile | null>(null);
 const [calendarDate, setCalendarDate] = useState(new Date());
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [publishing, setPublishing] = useState(false);
 const [showAddEventModal, setShowAddEventModal] = useState(false);
 const [viewEvent, setViewEvent] = useState<CalendarEvent | null>(null);
 const [savingEvent, setSavingEvent] = useState(false);
 const [availability, setAvailability] = useState<Availability | null>(null);
 const [showBlockDialog, setShowBlockDialog] = useState(false);
 // The power profile's relative limiters, offered to the coach when they edit the athlete's limiters.
 const [profileLimiters, setProfileLimiters] = useState('');
 const [powerProfileLoaded, setPowerProfileLoaded] = useState(false);
 // The rider profile heading, kept with the athlete it was worked out for so another athlete's never shows.
 const [riderFinding, setRiderFinding] = useState<{athleteId: number; text: string}>();
 const {hash} = useLocation();
 const panelsShown = athlete?.id === Number(athleteId);

 // The team table links to #power-profile and #goal. The panels load after the page, and the power profile
 // pushes the goal down when it arrives, so scroll once the page shows them and again once the profile has loaded.
 useEffect(() => {
  if (panelsShown && (hash === '#power-profile' || hash === '#goal')) document.getElementById(hash.slice(1))?.scrollIntoView();
 }, [hash, panelsShown, powerProfileLoaded]);

 useEffect(() => {
  // A reply for an athlete the coach has already left is ignored.
  let current = true;
  setLoading(true);
  Promise.all([getCoachedAthleteWorkouts(Number(athleteId)), getCoachTemplates()])
   .then(([data, templateGroups]) => {
    if (!current) return;
    setAthlete(data.athlete); setProfile(data.profile ?? null); setWorkouts(data.workouts); setEvents(data.events || []); setGroups(templateGroups);
    setSuggestions(data.suggestions ?? []);
   })
   .catch(err => { if (current) setError(err.message); })
   .finally(() => { if (current) setLoading(false); });
  // The athlete's dates they can't ride or have less time on; the calendar works without them.
  getCoachedAvailability(Number(athleteId)).then(a => { if (current) setAvailability(a); }).catch(() => {});
  return () => { current = false; };
 }, [athleteId]);

 const handleCreateEvent = async (input: NewEventInput) => {
  setSavingEvent(true);
  setError('');
  try {
   const created = await assignEvent(Number(athleteId), input);
   setEvents(previous => [...previous, created]);
   setShowAddEventModal(false);
   setMessage(`Added "${created.title}" to ${athlete?.name}'s calendar.`);
  } catch (err) { setError(err.message); }
  finally { setSavingEvent(false); }
 };

 const handleDeleteEvent = async (event: CalendarEvent) => {
  setError('');
  try {
   await deleteEvent(event.id);
   setEvents(previous => previous.filter(e => e.id !== event.id));
   setViewEvent(null);
  } catch (err) { setError(err.message); }
 };

 const handleUpdateEvent = async (input: Partial<NewEventInput>) => {
  if (!viewEvent) return;
  setSavingEvent(true);
  setError('');
  try {
   const updated = await updateEvent(viewEvent.id, input);
   setEvents(previous => previous.map(e => e.id === updated.id ? updated : e));
   setViewEvent(null);
   setMessage(`Updated "${updated.title}".`);
  } catch (err) { setError(err.message); }
  finally { setSavingEvent(false); }
 };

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
     <h1>{athlete ? `${athlete.label ?? athlete.name}'s Calendar` : 'Athlete Calendar'}</h1>
     <p>Draft workouts you've assigned stay hidden from {athlete?.name || 'the athlete'} until you publish them. Remove any you don't want before then.</p>
     {athlete && <Link className="training-analysis-link" to={`/coaching/${athlete.id}/analysis`}>Training Analysis</Link>}{athlete && ' · '}
     {athlete && <Link className="training-analysis-link" to={`/coaching/${athlete.id}/climbs`}>Climbs</Link>}
    </div>
    <div style={{display:'flex', gap:'10px', alignItems:'center', flexWrap:'wrap'}}>
     {athlete && (
      <AssignPlanControl
       athleteId={athlete.id}
       athleteName={athlete.label ?? athlete.name}
       groups={groups}
       onAssigned={(created, startDate, athleteName) => {
        setError('');
        setWorkouts(previous => [...previous, ...created]);
        setMessage(`Added ${created.length} draft workouts to ${athleteName}'s calendar, starting ${formatDay(startDate)}. They're hidden from ${athleteName} until you review and publish.`);
       }}
      />
     )}
     {athlete && <button type="button" className="outline" onClick={() => setShowBlockDialog(true)}>
      <CopyPlus size={16}/> Move or copy workouts
     </button>}
     {EVENTS_ENABLED && <button
      onClick={() => setShowAddEventModal(true)}
      style={{background:'transparent', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap'}}>
      <CalendarPlus size={16}/> Add Event
     </button>}
     {draftCount > 0 && (
      <button
       onClick={handlePublish}
       disabled={publishing}
       style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 18px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px', whiteSpace:'nowrap'}}>
       <Send size={16}/> {publishing ? 'Publishing…' : `Publish ${draftCount} Draft Workout${draftCount === 1 ? '' : 's'}`}
      </button>
     )}
    </div>
   </header>

   {error && <p role="alert" style={{color:'#ff9090', margin:'16px 0 0'}}>{error}</p>}
   {message && <p style={{color:'#9cff78', margin:'16px 0 0'}}>{message}</p>}

   {athlete && profile && athlete.id === Number(athleteId) && (
    <AthleteProfilePanel key={`profile-${athlete.id}`} athleteId={athlete.id} athleteName={athlete.label ?? athlete.name} initial={profile}
     suggestedLimiters={profileLimiters}/>
   )}
   {athlete && panelsShown && <div id="power-profile" style={{marginTop:'20px'}}>
    <PowerProfile key={`power-profile-${athlete.id}`} athleteId={athlete.id}
     onLoaded={data => { setProfileLimiters(limiterNote(data)); setPowerProfileLoaded(true); }}/>
   </div>}
   {athlete && panelsShown && <RepeatabilityPanel key={`repeatability-${athlete.id}`} athleteId={athlete.id}/>}
   {athlete && panelsShown && <RecoveryPanel key={`recovery-${athlete.id}`} athleteId={athlete.id}/>}
   {athlete && panelsShown && <section id="rider-profile" className="rider-profile-panel" aria-labelledby="rider-profile-title">
    <ChartHeading id="rider-profile-title" kind="Rider profile" finding={riderFinding?.athleteId === athlete.id ? riderFinding.text : 'Their rider profile against earlier periods and their races'} level={3}/>
    <RiderProfileComparison key={`rider-profile-${athlete.id}`} athleteId={athlete.id}
     onLoaded={data => setRiderFinding(data && {athleteId: athlete.id, text: riderProfileFinding(data, true)})}/>
   </section>}
   {/* The goal panel carries id="goal" itself. */}
   {athlete && panelsShown && <GoalProgress key={`goal-${athlete.id}`} athleteId={athlete.id} athleteName={athlete.label ?? athlete.name}/>}

   {loading ? (
    <p style={{color:'#828d9d', marginTop:'20px'}}>Loading…</p>
   ) : (
    <div style={{marginTop:'20px'}}>
     <WeekSuggestions coach suggestions={suggestions} rideLink={id => `/coaching/${athleteId}/rides/${id}`}
      onApply={async keys => {
       const result = await applyCoachedWeekSuggestions(Number(athleteId), keys);
       setSuggestions(result.suggestions);
       const updated = new Map(result.workouts.map(workout => [workout.id, workout]));
       setWorkouts(previous => previous.map(workout => updated.get(workout.id) ?? workout));
       return result;
      }}/>
     <TrainingCalendar
      date={calendarDate} onDateChange={setCalendarDate} workouts={workouts} events={EVENTS_ENABLED ? events : []}
      onDeleteDraft={handleDeleteDraft} onOpenEvent={setViewEvent}
      readOnly availability={availability?.exceptions}
     />
    </div>
   )}
   {availability && availability.exceptions.length > 0 && (
    <section className="wk-box wk-availability" aria-label="Dates the athlete can’t ride" style={{marginTop:'20px'}}>
     <h2>Dates they can’t ride</h2>
     <AvailabilityList availability={availability}/>
    </section>
   )}
   {athlete?.id === Number(athleteId) && <CalendarFeedPanel key={`feed-${athlete.id}`} athleteId={athlete.id}/>}
   {athlete?.id === Number(athleteId) && <SeasonPlan key={`season-${athlete.id}`} athleteId={athlete.id}/>}
   {athlete?.id === Number(athleteId) && <TrainingBlockReview key={`block-review-${athlete.id}`} athleteId={athlete.id}/>}
   {athlete?.id === Number(athleteId) && (
    <CoachRideFeedback key={athlete.id} athleteId={athlete.id} athleteName={athlete.label ?? athlete.name} viewerId={viewerAthleteId}/>
   )}

   {showBlockDialog && athlete && (
    <WorkoutBlockDialog calendarDate={calendarDate} athleteId={athlete.id} onClose={() => setShowBlockDialog(false)}
     onApplied={result => {
      setShowBlockDialog(false);
      setError('');
      // Moved workouts are replaced, copies are added.
      const changed = new Map(result.workouts.map(w => [w.id, w]));
      setWorkouts(previous => [...previous.map(w => changed.get(w.id) ?? w),
       ...result.workouts.filter(w => !previous.some(p => p.id === w.id))]);
      setMessage(blockResultMessage(result));
     }}/>
   )}

   {showAddEventModal && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'480px', width:'100%'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Add Event</h3>
        <small style={{color:'#828d9d'}}>A race, run, or club meetup for {athlete?.name || 'this athlete'}'s calendar.</small>
       </div>
       <button onClick={() => setShowAddEventModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={20}/>
       </button>
      </div>
      <EventForm onSave={handleCreateEvent} saving={savingEvent} />
     </div>
    </div>
   )}

   {viewEvent && (
    <EventDetailModal
     event={viewEvent}
     canEdit={viewEvent.created_by === viewerAthleteId}
     onClose={() => setViewEvent(null)}
     onSave={handleUpdateEvent}
     onDelete={() => handleDeleteEvent(viewEvent)}
     saving={savingEvent}
    />
   )}
  </>
 );
}
