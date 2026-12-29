import BusyButton from '../components/BusyButton';
import AsyncButton from '../components/AsyncButton';
import type {CalendarEvent, CanonicalStructure, LoadStatus, Ride, Workout, WorkoutTemplate, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {BookOpen, CalendarPlus, CopyPlus, Download, Plus, Sliders, SlidersHorizontal, Trash2, XCircle} from 'lucide-react';
import LoadError from '../components/LoadError';
import TrainingCalendar from '../sections/TrainingCalendar';
import CalendarFeedPanel from '../components/CalendarFeedPanel';
import CalendarImport from '../components/workout/CalendarImport';
import TrainingPlanBuilder from '../components/TrainingPlanBuilder';
import EventForm from '../components/EventForm';
import EventDetailModal from '../components/EventDetailModal';
import SessionHistory from '../components/SessionHistory';
import RideDetailModal from '../components/RideDetailModal';
import BikeComputerPanel from '../components/BikeComputerPanel';
import WorkoutBlockDialog from '../components/WorkoutBlockDialog';
import PlanPreviewDialog from '../components/PlanPreviewDialog';
import {blockResultMessage} from '../utils/workoutBlock';
import PlanOverview from '../components/workout/PlanOverview';
import WorkoutLibraryPicker from '../components/workout/WorkoutLibraryPicker';
import StructuredWorkoutEditor, {defaultStructure} from '../components/workout/StructuredWorkoutEditor';
import {downloadTrainingPlanFitZip, downloadWorkoutsFitZip} from '../api/deviceExport';
import {EVENTS_ENABLED} from '../features';
import {useDialog} from '../hooks/useDialog';
import {dateKey, formatDay, parseDateKey, weekDays} from '../utils/calendarDates';
import {apiFetch, API_BASE} from '../api';
import {importSavedWorkouts, saveLibraryDraft, saveWorkoutToLibrary, type SavedWorkout, type WorkoutImportResult} from '../api/workouts';
import {createTrainingPlan, deleteTrainingPlan, getMyTrainingPlans} from '../api/trainingPlans';
import {resendAdvice} from '../components/providers';
import {getAvailability, type DateException} from '../api/availability';
import {createEvent, deleteEvent, getEvents, joinEvent, leaveEvent, updateEvent, type NewEventInput} from '../api/events';
import './workoutLibrary.css';

export interface NewWorkoutDraft {
 from_plan?: boolean;
 consent_stamp?: string | null;
 page_stamp?: string | null;   // the consent in force when the form was opened, so one from before a withdrawal is refused
 name: string;
 scheduled_date: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes: string;
 structure: CanonicalStructure | null;
}

const NON_RIDE_TYPES = ['Strength', 'Rest'];
const WORKOUT_CATEGORIES = [
 ['Endurance', 'Endurance (Z2)'], ['Sweet Spot', 'Sweet Spot'], ['VO2', 'VO2max / High Cadence'],
 ['Threshold', 'Threshold'], ['Sprint', 'Sprint'], ['Anaerobic', 'Anaerobic'],
 ['Durability', 'Durability'], ['Repeatability', 'Repeatability'], ['Tempo', 'Tempo'],
 ['Strength', 'Strength Training'], ['Recovery', 'Recovery'], ['Rest', 'Rest Day'],
];

// What happened to the copy on Garmin Connect after an edit (see WorkoutViewSet.update).
const GARMIN_NOTE: Record<string, string> = {
 updated: ' Updated on Garmin Connect too.',
 removed: ' Removed from Garmin Connect, because it can no longer be sent there.',
 failed: ' Couldn’t reach Garmin Connect, so the copy there may be out of date. ' + resendAdvice('garmin', 'Open the workout and send it again.'),
 disconnected: ' Garmin Connect rejected our access, so it was disconnected and not updated. ' + resendAdvice('garmin', 'Reconnect Garmin from your dashboard.'),
 superseded: ' A newer change to this workout is updating Garmin Connect.',
 removal_pending: ' It can no longer be sent to Garmin, and its copy there couldn’t be removed yet. We’ll keep trying.',
};

export default function CalendarPage({
 athleteId, calendarDate, setCalendarDate, workouts, setWorkouts, workoutsStatus, workoutsLoaded, deviceSyncStatus, setDeviceSyncStatus,
 newWorkout, setNewWorkout, showAddModal, setShowAddModal, consentStamp,
 loadWorkouts, loadDashboard, loadPerformance, onRideMatch, rides = [], ridesStatus, ridesLoaded,
}: {
 athleteId: number;
 calendarDate: Date;
 setCalendarDate: (date: Date) => void;
 workouts: Workout[];
 setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>;
 workoutsStatus: LoadStatus;
 workoutsLoaded: boolean;
 ridesStatus: LoadStatus;
 ridesLoaded: boolean;
 deviceSyncStatus: string;
 setDeviceSyncStatus: (status: string) => void;
 newWorkout: NewWorkoutDraft;
 setNewWorkout: React.Dispatch<React.SetStateAction<NewWorkoutDraft>>;
 showAddModal: boolean;
 consentStamp?: string | null;
 setShowAddModal: (show: boolean) => void;
 loadWorkouts: () => void;
 loadDashboard: () => void;
 loadPerformance: () => void;
 onRideMatch: (rideId: number, workoutId: number | null) => Promise<void>;
 rides?: Ride[];
}) {
 const [viewRide, setViewRide] = useState<Ride | null>(null);
 const [workoutTemplates, setWorkoutTemplates] = useState<WorkoutTemplate[]>([]);
 const [presetSearch, setPresetSearch] = useState('');
 const [showLibrary, setShowLibrary] = useState(false);
 const [libraryRevision, setLibraryRevision] = useState(0);
 const [importingWorkouts, setImportingWorkouts] = useState(false);
 const [workoutImportResult, setWorkoutImportResult] = useState<WorkoutImportResult | null>(null);
 const [workoutImportError, setWorkoutImportError] = useState('');
 const [savingDraft, setSavingDraft] = useState<'library' | 'calendar' | null>(null);
 const [draftFeedback, setDraftFeedback] = useState<{message: string; error?: boolean} | null>(null);
 const [savingToLibraryId, setSavingToLibraryId] = useState<number | null>(null);
 const [libraryFeedback, setLibraryFeedback] = useState<{id: number; message: string; error?: boolean} | null>(null);
 const presetTerms = presetSearch.toLowerCase().split(/\s+/).filter(Boolean);
 const matchingPresets = workoutTemplates.filter(preset => {
  const searchableText = `${preset.title} ${preset.workout_type}`.toLowerCase();
  return presetTerms.every(term => searchableText.includes(term));
 });
 const [templateGroups, setTemplateGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [showPlanModal, setShowPlanModal] = useState(false);
 const [showCreatePlanModal, setShowCreatePlanModal] = useState(false);
 const [savingPlan, setSavingPlan] = useState(false);
 const [events, setEvents] = useState<CalendarEvent[]>([]);
 // Dates the rider can't ride or has less time on (set in This Week), marked on their days.
 const [availability, setAvailability] = useState<DateException[]>([]);
 const [showCalendarImport, setShowCalendarImport] = useState(false);
 const [showBlockDialog, setShowBlockDialog] = useState(false);
 const [showPlanPreview, setShowPlanPreview] = useState(false);
 const [showAddEventModal, setShowAddEventModal] = useState(false);
 const [viewEvent, setViewEvent] = useState<CalendarEvent | null>(null);
 const [savingEvent, setSavingEvent] = useState(false);
 const [joiningEvent, setJoiningEvent] = useState(false);
 const [exportModalWorkout, setExportModalWorkout] = useState<Workout | null>(null);
 const [confirmDeleteWorkout, setConfirmDeleteWorkout] = useState<Workout | null>(null);
 const [editingStructure, setEditingStructure] = useState<{workout: Workout; structure: CanonicalStructure} | null>(null);
 const [structureError, setStructureError] = useState('');
 const [structureVersion, setStructureVersion] = useState(0);

 useEffect(() => {
  if (!showAddModal) {
   setPresetSearch('');
   setShowLibrary(false);
   setDraftFeedback(null);
  }
 }, [showAddModal]);
 // A form with something in it keeps the stamp it was opened with; an untouched one takes the current one.
 const openWorkoutForm = (scheduled_date: string) => {
  setNewWorkout(previous => {
   const untouched = !previous.name && !previous.notes && !previous.from_plan
    && JSON.stringify(previous.structure) === JSON.stringify(defaultStructure());
   return {...previous, scheduled_date, page_stamp: untouched ? consentStamp : previous.page_stamp};
  });
  setShowAddModal(true);
 };
 // Opened before the profile had loaded.
 useEffect(() => {
  if (showAddModal) setNewWorkout(previous => previous.page_stamp === undefined ? {...previous, page_stamp: consentStamp} : previous);
 }, [showAddModal, consentStamp]);
 useEffect(() => { setEditingStructure(null); setStructureError(''); }, [exportModalWorkout?.id]);
 const addEventDialogRef = useDialog(showAddEventModal, () => setShowAddEventModal(false));
 const closeWorkoutBuilder = () => {
  if (!savingDraft) setShowAddModal(false);
 };
 const addWorkoutDialogRef = useDialog(showAddModal, closeWorkoutBuilder);
 const planDialogRef = useDialog(showPlanModal, () => setShowPlanModal(false));
 const createPlanDialogRef = useDialog(showCreatePlanModal, () => setShowCreatePlanModal(false));
 const exportDialogRef = useDialog(!!exportModalWorkout, () => setExportModalWorkout(null));
 const confirmDeleteDialogRef = useDialog(!!confirmDeleteWorkout, () => setConfirmDeleteWorkout(null));

 useEffect(() => {
  apiFetch(API_BASE + '/workout-templates/')
   .then(r => r.json())
   .then(setWorkoutTemplates)
   .catch(() => setWorkoutTemplates([]));

  getMyTrainingPlans()
   .then(setTemplateGroups)
   .catch(() => setTemplateGroups([]));

  if (EVENTS_ENABLED) getEvents()
   .then(setEvents)
   .catch(() => setEvents([]));

  getAvailability().then(a => setAvailability(a.exceptions)).catch(() => setAvailability([]));
 }, []);

 const handleToggleWorkoutStatus = async (workout) => {
  try {
   const updated = await apiFetch(API_BASE + '/workouts/' + workout.id + '/', {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({status: workout.status === 'completed' ? 'planned' : 'completed'}),
   }).then(response => response.json());
   setWorkouts(previous => previous.map(item => item.id === updated.id ? updated : item));
   loadDashboard();
   loadPerformance();
   setDeviceSyncStatus('');
  } catch (error) {
   setDeviceSyncStatus('Unable to update workout: ' + error.message);
  }
 };

 const handleRescheduleWorkout = async (workout, newDate) => {
  try {
   const updated = await apiFetch(API_BASE + '/workouts/' + workout.id + '/', {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({scheduled_date: newDate}),
   }).then(response => response.json());
   setWorkouts(previous => previous.map(item => item.id === updated.id ? updated : item));
   loadDashboard();
   loadPerformance();
   setDeviceSyncStatus(`Moved "${workout.name}" to ${formatDay(newDate)}.` + (GARMIN_NOTE[updated.garmin_sync] || ''));
  } catch (error) {
   setDeviceSyncStatus('Unable to reschedule workout: ' + error.message);
  }
 };

 const handleDeleteWorkout = async (workout) => {
  try {
   const deleted = await apiFetch(API_BASE + '/workouts/' + workout.id + '/', {method: 'DELETE'}).then(r => r.json());
   setWorkouts(previous => previous.filter(item => item.id !== workout.id));
   setExportModalWorkout(null);
   loadDashboard();
   loadPerformance();
   const garminNote =
    deleted.garmin_sync === 'removed' ? 'Workout removed from your calendar and Garmin Connect.'
    : deleted.garmin_sync === 'failed' ? 'Workout removed from your calendar. Couldn’t reach Garmin Connect yet; we’ll keep trying to remove it there.'
    : deleted.garmin_sync === 'disconnected' ? 'Workout removed from your calendar. Garmin Connect rejected our access and was disconnected, so remove it there by hand.'
    : 'Workout removed from your calendar.';
   const wahooNote = deleted.wahoo_sync === 'removed' ? ' Removed from Wahoo too.'
    : deleted.wahoo_sync === 'failed' ? ' Couldn’t reach Wahoo yet; we’ll keep trying to remove it there.'
    : deleted.wahoo_sync === 'disconnected' ? ' Wahoo rejected our access and was disconnected, so remove it in the Wahoo app.' : '';
   setDeviceSyncStatus(garminNote + wahooNote);
  } catch (error) {
   setDeviceSyncStatus('Unable to delete workout: ' + error.message);
  }
 };

 const handleApplyTrainingPlan = async (planKey) => {
  const mondayDays = weekDays(calendarDate);

  const selectedGroup = templateGroups.find(g => g.key === planKey) || templateGroups[0];
  if (!selectedGroup) return;

  // Post each workout in the group template to the backend API
  const promises = selectedGroup.items.map(item => {
   const wDate = new Date(mondayDays[0]);
   wDate.setDate(wDate.getDate() + item.day_offset);
   const dateStr = dateKey(wDate);

   return apiFetch(API_BASE + '/workouts/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
     athlete: athleteId,
     scheduled_date: dateStr,
     name: item.title,
     workout_type: item.workout_type,
     duration_minutes: item.duration_minutes,
     target_intensity: item.target_intensity,
     status: 'planned',
     notes: item.notes,
     structure: item.structure
    })
   });
  });

  // A failed workout must not unlock Apply while other writes are still in flight.
  const results = await Promise.allSettled(promises);
  loadWorkouts();
  loadDashboard();
  setShowPlanModal(false);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) setDeviceSyncStatus('Unable to apply the full plan: ' + failed.reason.message);
 };

 const handleCreateTrainingPlan = async (name, description, items) => {
  setSavingPlan(true);
  try {
   const created = await createTrainingPlan(name, description, items);
   setTemplateGroups(previous => [...previous, created]);
   setShowCreatePlanModal(false);
   setDeviceSyncStatus(`Saved "${created.name}" — you can now apply it to your calendar below.`);
  } catch (error) {
   setDeviceSyncStatus('Unable to save plan: ' + error.message);
  } finally {
   setSavingPlan(false);
  }
 };

 const handleDeleteTrainingPlan = async (group) => {
  try {
   await deleteTrainingPlan(group.id);
   setTemplateGroups(previous => previous.filter(g => g.id !== group.id));
  } catch (error) {
   setDeviceSyncStatus('Unable to delete plan: ' + error.message);
  }
 };

 const handleCreateEvent = async (input: NewEventInput) => {
  setSavingEvent(true);
  try {
   const created = await createEvent(input);
   setEvents(previous => [...previous, created]);
   setShowAddEventModal(false);
   setDeviceSyncStatus(`Added "${created.title}" to your calendar.`);
  } catch (error) {
   setDeviceSyncStatus('Unable to add event: ' + error.message);
  } finally {
   setSavingEvent(false);
  }
 };

 const handleDeleteEvent = async (event: CalendarEvent) => {
  try {
   await deleteEvent(event.id);
   setEvents(previous => previous.filter(e => e.id !== event.id));
   setViewEvent(null);
  } catch (error) {
   setDeviceSyncStatus('Unable to delete event: ' + error.message);
  }
 };

 const handleUpdateEvent = async (input: Partial<NewEventInput>) => {
  if (!viewEvent) return;
  setSavingEvent(true);
  try {
   const updated = await updateEvent(viewEvent.id, input);
   setEvents(previous => previous.map(e => e.id === updated.id ? updated : e));
   setViewEvent(null);
   setDeviceSyncStatus(`Updated "${updated.title}".`);
  } catch (error) {
   setDeviceSyncStatus('Unable to update event: ' + error.message);
  } finally {
   setSavingEvent(false);
  }
 };

 const handleToggleJoinEvent = async (event: CalendarEvent, joining: boolean) => {
  setJoiningEvent(true);
  try {
   const updated = joining ? await joinEvent(event.id) : await leaveEvent(event.id);
   setViewEvent(updated);
   if (joining) {
    setEvents(previous => previous.some(e => e.id === updated.id) ? previous.map(e => e.id === updated.id ? updated : e) : [...previous, updated]);
   } else {
    // Leaving may drop it off "my calendar" entirely if it no longer matches my home location.
    getEvents().then(setEvents).catch(() => {});
   }
  } catch (error) {
   setDeviceSyncStatus('Unable to update your RSVP: ' + error.message);
  } finally {
   setJoiningEvent(false);
  }
 };

 const handleCreateWorkout = async (event: React.FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  if (savingDraft) return;
  const {scheduled_date, ...draft} = newWorkout;
  const name = draft.name.trim();
  if (!name) {
   setDraftFeedback({message: 'Enter a workout title.', error: true});
   return;
  }

  const payload = {
   ...draft,
   name,
   structure: isRideWorkout ? draft.structure : null,
   duration_minutes: draft.workout_type === 'Rest' ? 0 : draft.duration_minutes,
  };
  const forLibrary = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'library';
  setSavingDraft(forLibrary ? 'library' : 'calendar');
  setDraftFeedback(null);
  try {
   if (forLibrary) {
    await saveLibraryDraft(payload);
    setLibraryRevision(version => version + 1);
    setDraftFeedback({message: 'Saved to your workout library.'});
    return;
   }

   await apiFetch(API_BASE + '/workouts/', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({...payload, scheduled_date}),
   });
   loadWorkouts();
   loadDashboard();
   setShowAddModal(false);
   setNewWorkout({
    name: '',
    scheduled_date: dateKey(new Date()),
    workout_type: 'Endurance',
    duration_minutes: 60,
    target_intensity: 0.68,
    notes: '',
    structure: defaultStructure(),
   });
  } catch (error) {
   setDraftFeedback({message: 'Couldn’t save workout. ' + error.message, error: true});
  } finally {
   setSavingDraft(null);
  }
 };

 const handleWorkoutImport = async (input: HTMLInputElement) => {
  if (!input.files?.length || importingWorkouts) return;
  setImportingWorkouts(true);
  setWorkoutImportResult(null);
  setWorkoutImportError('');
  try {
   const result = await importSavedWorkouts(input.files);
   setWorkoutImportResult(result);
   if (result.imported.length) setLibraryRevision(revision => revision + 1);
  } catch (error) {
   setWorkoutImportError(error instanceof Error ? error.message : 'Couldn’t import workout files.');
  } finally {
   input.value = '';
   setImportingWorkouts(false);
  }
 };

 const loadLibraryCopy = (saved: SavedWorkout) => {
  setNewWorkout(previous => ({
   scheduled_date: previous.scheduled_date,
   name: saved.name,
   workout_type: saved.workout_type,
   duration_minutes: saved.duration_minutes,
   target_intensity: saved.target_intensity,
   notes: saved.notes,
   structure: saved.structure,
   from_plan: saved.from_plan,   // kept with the copy, so withdrawing consent clears its figures too
   consent_stamp: saved.consent_stamp,
  }));
  setDraftFeedback(null);
  setShowLibrary(false);
  document.getElementById('sched-title')?.focus();
 };

 const handleSaveToLibrary = async (workout: Workout) => {
  if (savingToLibraryId !== null) return;
  setLibraryFeedback(null);
  setSavingToLibraryId(workout.id);
  try {
   await saveWorkoutToLibrary(workout.id);
   setLibraryFeedback({id: workout.id, message: 'Saved to your workout library.'});
  } catch (error) {
   setLibraryFeedback({id: workout.id, message: 'Couldn’t save to your library. ' + error.message, error: true});
  } finally {
   setSavingToLibraryId(null);
  }
 };

 const handleDownloadWeekFit = async () => {
  const days = weekDays(calendarDate);
  setDeviceSyncStatus('Preparing FIT files…');
  try {
   const {exported, skipped} = await downloadWorkoutsFitZip(dateKey(days[0]), dateKey(days[6]));
   setDeviceSyncStatus(`Downloaded ${exported} FIT workout file${exported === 1 ? '' : 's'} (not sent to any device or account).` +
    (skipped ? ` ${skipped} workout${skipped === 1 ? '' : 's'} need structured steps first — see SKIPPED.txt in the zip.` : ''));
  } catch (error) {
   setDeviceSyncStatus('FIT export failed: ' + error.message);
  }
 };

 const handleDownloadPlanFit = async (group) => {
  setDeviceSyncStatus(`Preparing FIT files for ${group.name}…`);
  try {
   const {exported, skipped} = await downloadTrainingPlanFitZip(group.id);
   setDeviceSyncStatus(`Downloaded ${exported} FIT workout file${exported === 1 ? '' : 's'} for ${group.name}.` +
    (skipped ? ` ${skipped} need structured steps first — see SKIPPED.txt.` : ''));
  } catch (error) {
   setDeviceSyncStatus('FIT export failed: ' + error.message);
  }
 };

 // Rides are always built from structured steps; Strength and Rest have no
 // bike-computer workout, so they keep a duration/notes form.
 const isStrengthWorkout = newWorkout.workout_type === 'Strength';
 const isRideWorkout = !NON_RIDE_TYPES.includes(newWorkout.workout_type);

 const handleSaveStructure = async () => {
  if (!editingStructure) return;
  try {
   const updated = await apiFetch(`${API_BASE}/workouts/${editingStructure.workout.id}/`, {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({structure: editingStructure.structure,
     ...(editingStructure.workout.content_version ? {content_version: editingStructure.workout.content_version} : {})}),
   }).then(r => r.json());
   setWorkouts(previous => previous.map(w => w.id === updated.id ? updated : w));
   setExportModalWorkout(updated);
   setEditingStructure(null);
   setStructureVersion(v => v + 1);
   setStructureError('');
   if (GARMIN_NOTE[updated.garmin_sync]) setDeviceSyncStatus(`Saved "${updated.name}".` + GARMIN_NOTE[updated.garmin_sync]);
  } catch (error) {
   setStructureError(error.message);
  }
 };

 return (
  <>
   <header>
    <div>
     <span className="kicker">Interactive Schedule & Device Sync</span>
     <h1>Training Calendar</h1>
     <p>Plan workouts and download them as structured FIT workouts for your bike computer.</p>
    </div>
    <div style={{display:'flex', gap:'10px', alignItems:'center', flexWrap:'wrap'}}>
     <AsyncButton onClick={handleDownloadWeekFit} title="Downloads a .zip of FIT workout files for this week, named by date. Nothing is sent to Garmin or Wahoo." style={{background:'#1d2636', border:'1px solid #252e3e', color:'#8ecbff', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <Download size={16}/> Download Week (.FIT)
     </AsyncButton>
     <button onClick={() => setShowPlanModal(true)} style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <Sliders size={16}/> Apply Training Plan
     </button>
     <button type="button" className="outline" onClick={() => {
      openWorkoutForm(dateKey(calendarDate));
      setShowLibrary(true);
     }}>
      <BookOpen size={16}/> Workout library
     </button>
     <button type="button" className="outline" onClick={() => setShowBlockDialog(true)}>
      <CopyPlus size={16}/> Move or copy workouts
     </button>
     <button type="button" className="outline" onClick={() => setShowPlanPreview(true)}>
      <SlidersHorizontal size={16}/> Preview changes
     </button>
     <button type="button" className="outline" aria-expanded={showCalendarImport} aria-controls="calendar-import"
      onClick={() => setShowCalendarImport(open => !open)}>Import calendar</button>
     {EVENTS_ENABLED && <button onClick={() => setShowAddEventModal(true)} style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <CalendarPlus size={16}/> Add Event
     </button>}
     <button onClick={() => openWorkoutForm(dateKey(calendarDate))} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
      <Plus size={18}/> Schedule Workout
     </button>
    </div>
   </header>

   {deviceSyncStatus && (
    <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'10px 16px', borderRadius:'12px', margin:'15px 0 0', color:'#9cff78', fontSize:'13px', fontWeight:600}}>
     {deviceSyncStatus}
    </div>
   )}

   {showCalendarImport && <CalendarImport onImported={firstDate => {
    setCalendarDate(parseDateKey(firstDate));
    loadWorkouts();
    loadDashboard();
   }}/>}

   <CalendarFeedPanel/>
   {workoutsStatus === 'error' && <LoadError onRetry={loadWorkouts}
    message={workoutsLoaded ? 'Your workouts couldn’t be refreshed, so this calendar may be out of date.' : 'Your workouts couldn’t be loaded, so they’re missing from this calendar.'}/>}
   {ridesStatus === 'error' && <LoadError onRetry={loadDashboard}
    message={ridesLoaded ? 'Your rides couldn’t be refreshed, so this calendar may be out of date.' : 'Your rides couldn’t be loaded, so they’re missing from this calendar.'}/>}
   <TrainingCalendar workoutsKnown={workoutsLoaded} openDaysKnown={workoutsLoaded && ridesLoaded} date={calendarDate} onDateChange={setCalendarDate} workouts={workouts} events={events}
    onAdd={openWorkoutForm}
    onOpen={setExportModalWorkout} onToggle={handleToggleWorkoutStatus} onReschedule={handleRescheduleWorkout}
    onOpenEvent={setViewEvent} rides={ridesLoaded ? rides : undefined} onOpenRide={setViewRide} availability={availability}/>

   {showBlockDialog && (
    <WorkoutBlockDialog calendarDate={calendarDate} onClose={() => setShowBlockDialog(false)} onApplied={result => {
     setShowBlockDialog(false);
     loadWorkouts();
     loadDashboard();
     loadPerformance();
     setDeviceSyncStatus(blockResultMessage(result));
    }}/>
   )}

   {showPlanPreview && (
    <PlanPreviewDialog onClose={() => setShowPlanPreview(false)} onApplied={message => {
     setShowPlanPreview(false);
     loadWorkouts();
     loadDashboard();
     loadPerformance();
     setDeviceSyncStatus(message);
    }}/>
   )}

   {viewRide && (
    <RideDetailModal ride={viewRide} workouts={workouts} workoutsStatus={workoutsStatus} workoutsLoaded={workoutsLoaded} onRetryWorkouts={loadWorkouts} onClose={() => setViewRide(null)}
     onMatch={workoutId => onRideMatch(viewRide.id, workoutId)} />
   )}

   {/* Modal for adding a race/run/club event to this athlete's own calendar */}
   {showAddEventModal && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div ref={addEventDialogRef} role="dialog" aria-modal="true" aria-labelledby="add-event-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'480px', width:'100%'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 id="add-event-title" style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Add Event</h3>
        <small style={{color:'#828d9d'}}>A race, run, or club meetup on your own calendar.</small>
       </div>
       <button type="button" aria-label="Close" onClick={() => setShowAddEventModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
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
     canEdit={viewEvent.created_by === athleteId}
     canDelete={viewEvent.created_by === athleteId || (viewEvent.visibility === 'assigned' && viewEvent.athlete === athleteId)}
     onClose={() => setViewEvent(null)}
     onSave={handleUpdateEvent}
     onDelete={() => handleDeleteEvent(viewEvent)}
     saving={savingEvent}
     onJoin={() => handleToggleJoinEvent(viewEvent, true)}
     onLeave={() => handleToggleJoinEvent(viewEvent, false)}
     joining={joiningEvent}
    />
   )}

   {/* Modal / Dialog for Scheduling New Workout */}
   {showAddModal && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div ref={addWorkoutDialogRef} role="dialog" aria-modal="true" aria-labelledby="add-workout-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'680px', width:'100%', maxHeight:'90vh', overflowY:'auto'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 id="add-workout-title" style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Schedule Structured Workout</h3>
        <small style={{color:'#828d9d'}}>Build step-by-step interval structures exportable to bike computers.</small>
       </div>
       <button type="button" aria-label="Close" onClick={closeWorkoutBuilder} disabled={savingDraft !== null} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={22}/>
       </button>
      </div>

      <section className="workout-library" aria-label="Personal workout library">
       <button type="button" className="outline" aria-expanded={showLibrary} aria-controls="saved-workout-picker"
        onClick={() => setShowLibrary(open => !open)}>
        <BookOpen size={16}/> Load from my library
       </button>
       <div className="workout-library-import">
        <label htmlFor="workout-import-files">Import workout files</label>
        <input id="workout-import-files" type="file" accept=".zwo,.erg,.mrc,.fit" multiple
         disabled={importingWorkouts} onChange={event => void handleWorkoutImport(event.currentTarget)}/>
       </div>
       {workoutImportError && <p role="alert">{workoutImportError}</p>}
       <div role="status" className="workout-library-import-result">
        {importingWorkouts && <p>Importing workout files…</p>}
        {workoutImportResult && <>
         <p>{workoutImportResult.imported.length} imported, {workoutImportResult.skipped.length} skipped.</p>
         {workoutImportResult.imported.length > 0 && <ul aria-label="Imported workouts">
          {workoutImportResult.imported.map(workout => <li key={workout.id}>{workout.name}</li>)}
         </ul>}
         {workoutImportResult.skipped.length > 0 && <ul aria-label="Skipped files">
          {workoutImportResult.skipped.map(({file, reason}, index) => <li key={index}>{file} · {reason}</li>)}
         </ul>}
        </>}
       </div>
       <div id="saved-workout-picker" hidden={!showLibrary}>
        {showLibrary && <WorkoutLibraryPicker revision={libraryRevision} onSelect={loadLibraryCopy}/>}
       </div>
      </section>

      {/* Quick Load Bike Training Plan Template */}
      <div style={{marginBottom:'16px', background:'#171e2c', padding:'12px', borderRadius:'12px', border:'1px solid #252e3e'}}>
       <label htmlFor="sched-preset-search" style={{fontSize:'12px', color:'#a2adbd', display:'block', marginBottom:'4px'}}>Search workout presets</label>
       <input
        id="sched-preset-search"
        type="search"
        value={presetSearch}
        onChange={e => setPresetSearch(e.target.value)}
        placeholder="Name or workout type"
        style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#f5f7fb', padding:'8px 10px', borderRadius:'8px', marginBottom:'8px'}}
       />
       <label htmlFor="sched-preset" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'6px', fontWeight:600}}>Workout preset</label>
       <select
        id="sched-preset"
        disabled={!matchingPresets.length}
        onChange={e => {
         const tmpl = matchingPresets.find(preset => String(preset.id) === e.target.value);
         if (tmpl) {
          setNewWorkout(prev => ({
           ...prev,
           name: tmpl.title,
           workout_type: tmpl.workout_type,
           duration_minutes: tmpl.duration_minutes,
           target_intensity: tmpl.target_intensity,
           notes: tmpl.notes,
           structure: tmpl.structure || prev.structure || defaultStructure(),
           from_plan: tmpl.structure ? false : prev.from_plan,
           consent_stamp: tmpl.structure ? null : prev.consent_stamp,
          }));
         }
        }}
        style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', fontSize:'13px', cursor:'pointer'}}>
        <option value="">Choose a workout preset</option>
        {matchingPresets.map(t => (
         <option key={t.id} value={t.id}>{t.title} ({t.workout_type} - {t.duration_minutes}m @ {Math.round(t.target_intensity*100)}%)</option>
        ))}
       </select>
       <div role="status" style={{color:'#a2adbd', fontSize:'12px'}}>
        {presetTerms.length > 0 && (matchingPresets.length === 0
         ? 'No matching presets'
         : `${matchingPresets.length} matching preset${matchingPresets.length === 1 ? '' : 's'}`)}
       </div>
      </div>

      <form onSubmit={handleCreateWorkout} style={{display:'flex', flexDirection:'column', gap:'16px'}}>
       <div>
        <label htmlFor="sched-title" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Workout Title</label>
        <input
         id="sched-title"
         type="text"
         placeholder="e.g. High Cadence Build & Sprints"
         value={newWorkout.name}
         maxLength={160}
         onChange={e => setNewWorkout({ ...newWorkout, name: e.target.value })}
         required
         style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
        />
       </div>

       <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px'}}>
        <div>
         <label htmlFor="sched-date" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Scheduled Date</label>
         <input
          id="sched-date"
          type="date"
          value={newWorkout.scheduled_date}
          onChange={e => setNewWorkout({ ...newWorkout, scheduled_date: e.target.value })}
          required
          style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
         />
        </div>

        <div>
         <label htmlFor="sched-type" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Workout Category</label>
         <select
          id="sched-type"
          value={newWorkout.workout_type}
          onChange={e => {
           const value = e.target.value;
           setNewWorkout({ ...newWorkout, workout_type: value });
          }}
          style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}>
          {!WORKOUT_CATEGORIES.some(([value]) => value === newWorkout.workout_type) &&
           <option value={newWorkout.workout_type}>{newWorkout.workout_type}</option>}
          {WORKOUT_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
         </select>
        </div>
       </div>

       {isRideWorkout && newWorkout.structure ? (
        <div role="group" aria-labelledby="sched-steps-label">
         <div id="sched-steps-label" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'6px'}}>Workout steps</div>
         <StructuredWorkoutEditor
          value={newWorkout.structure}
          onChange={structure => setNewWorkout({...newWorkout, structure})}
         />
        </div>
       ) : (
        <div style={{display:'grid', gridTemplateColumns: isStrengthWorkout ? '1fr 1fr' : '1fr', gap:'12px'}}>
         <div>
          <label htmlFor="sched-duration" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Duration (minutes)</label>
          <input
           id="sched-duration"
           type="number"
           min={0}
           max={isRideWorkout ? undefined : Math.max(240, newWorkout.duration_minutes)}
           value={newWorkout.duration_minutes}
           onChange={e => setNewWorkout({ ...newWorkout, duration_minutes: Number(e.target.value) })}
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
          />
         </div>
         {isStrengthWorkout && (
          <div>
           <label htmlFor="sched-effort" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Effort (RPE 1-10)</label>
           <input
            id="sched-effort"
            type="number"
            min={0}
            max={10}
            value={Math.round(newWorkout.target_intensity * 10)}
            onChange={e => setNewWorkout({ ...newWorkout, target_intensity: Number(e.target.value) / 10 })}
            style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px'}}
           />
          </div>
         )}
        </div>
       )}

       {isRideWorkout && !newWorkout.structure && (
        <button type="button" className="outline" style={{alignSelf:'flex-start'}}
         onClick={() => setNewWorkout(previous => ({...previous, structure: defaultStructure()}))}>
         Add workout steps
        </button>
       )}

       <div>
        <label htmlFor="sched-notes" style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>{isStrengthWorkout ? 'Exercises (sets x reps, load)' : 'Coach notes (optional)'}</label>
        <textarea
         id="sched-notes"
         rows={isStrengthWorkout ? 5 : 3}
         placeholder={isStrengthWorkout ? `Back Squat 4x6 @ 70kg\nRomanian Deadlift 3x8\nPlank 3x45s` : 'Purpose of the session, fuelling, terrain…'}
         value={newWorkout.notes}
         onChange={e => setNewWorkout({ ...newWorkout, notes: e.target.value })}
         style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#c7cedb', padding:'10px 12px', borderRadius:'10px', resize:'vertical', fontFamily:'inherit', fontSize:'13px', lineHeight:'1.5'}}
        />
       </div>

       {draftFeedback && <div role={draftFeedback.error ? 'alert' : 'status'}
        style={{color: draftFeedback.error ? '#ff9090' : '#9cff78'}}>{draftFeedback.message}</div>}
       <div style={{display:'flex', flexWrap:'wrap', gap:'10px', justifyContent:'flex-end', marginTop:'10px'}}>
        <button type="button" onClick={closeWorkoutBuilder} disabled={savingDraft !== null} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>
         Cancel
        </button>
        <BusyButton type="submit" aria-busy={savingDraft === 'calendar'} disabled={savingDraft !== null} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
         Save Structured Workout
        </BusyButton>
        <BusyButton type="submit" value="library" formNoValidate className="outline" aria-busy={savingDraft === 'library'} disabled={savingDraft !== null}>
         Save to library
        </BusyButton>
       </div>
      </form>
     </div>
    </div>
   )}

   {/* Modal / Dialog for Applying Structured Multi-Week Bike Training Plan */}
   {showPlanModal && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
     <div ref={planDialogRef} role="dialog" aria-modal="true" aria-labelledby="apply-plan-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'560px', width:'100%'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 id="apply-plan-title" style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Apply Training Plan</h3>
        <small style={{color:'#828d9d'}}>Select a structured plan to auto-populate onto your calendar week, or build your own.</small>
       </div>
       <button type="button" aria-label="Close" onClick={() => setShowPlanModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={20}/>
       </button>
      </div>

      <button
       onClick={() => setShowCreatePlanModal(true)}
       style={{background:'transparent', border:'1px dashed #35435a', color:'#9cacc0', padding:'10px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', width:'100%', marginTop:'6px'}}>
       + Create your own plan
      </button>

      <div style={{display:'flex', flexDirection:'column', gap:'14px', marginTop:'16px', maxHeight:'50vh', overflowY:'auto'}}>
       {templateGroups.map((group, i) => {
        const accent = i % 2 === 0 ? '#ff7070' : '#8ecbff';
        const sessionCount = group.items.filter(item => item.duration_minutes > 0).length;
        const estimatedTss = Math.round(group.items.reduce((sum, item) => sum + (item.duration_minutes / 60) * (item.target_intensity ** 2) * 100, 0));
        return (
         <div key={group.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:'12px'}}>
          <div style={{flex:1, minWidth:0}}>
           <strong style={{fontSize:'16px', color:accent, display:'block'}}>{group.name}</strong>
           {!group.created_by && <span style={{fontSize:'10px', textTransform:'uppercase', color:'#828d9d', border:'1px solid #252e3e', padding:'2px 6px', borderRadius:'4px'}}>Built-in</span>}
           <small style={{color:'#828d9d', display:'block', marginTop:'2px'}}>{group.description}</small>
           <span style={{fontSize:'11px', color:'#8ecbff', marginTop:'6px', display:'inline-block'}}>{sessionCount} Scheduled Sessions • ~{estimatedTss} TSS</span>
           <PlanOverview items={group.items}/>
          </div>
          <div style={{display:'flex', gap:'8px', alignItems:'center', flexShrink:0}}>
           {group.created_by ? (
            <AsyncButton
             onClick={() => handleDeleteTrainingPlan(group)}
             title="Delete this plan"
             aria-label={`Delete plan ${group.name}`}
             style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'8px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
             <Trash2 size={14}/>
            </AsyncButton>
           ) : null}
           <AsyncButton onClick={() => handleDownloadPlanFit(group)} aria-label={`Download ${group.name} as FIT files`} title="Download this plan as a .zip of FIT workout files (named by plan day)" style={{background:'transparent', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px', borderRadius:'8px', cursor:'pointer', display:'flex'}}>
            <Download size={14}/>
           </AsyncButton>
           <AsyncButton onClick={() => handleApplyTrainingPlan(group.key)} style={{background:accent, color:'#0c1017', border:'none', padding:'8px 14px', borderRadius:'10px', fontWeight:700, cursor:'pointer', whiteSpace:'nowrap'}}>
            Apply Plan
           </AsyncButton>
          </div>
         </div>
        );
       })}
      </div>

      <div style={{display:'flex', justifyContent:'flex-end', marginTop:'20px'}}>
       <button onClick={() => setShowPlanModal(false)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'8px 16px', borderRadius:'10px', cursor:'pointer'}}>
        Close
       </button>
      </div>
     </div>
    </div>
   )}

   {/* Modal for building the athlete's own multi-day training plan */}
   {showCreatePlanModal && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.85)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1100, padding:'20px'}}>
     <div ref={createPlanDialogRef} role="dialog" aria-modal="true" aria-labelledby="create-plan-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'720px', width:'100%', maxHeight:'90vh', overflowY:'auto'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <h3 id="create-plan-title" style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Create Your Own Training Plan</h3>
        <small style={{color:'#828d9d'}}>Build a multi-day plan you can apply to any week on your calendar.</small>
       </div>
       <button type="button" aria-label="Close" onClick={() => setShowCreatePlanModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={22}/>
       </button>
      </div>
      <TrainingPlanBuilder
       onSave={handleCreateTrainingPlan}
       saving={savingPlan}
       namePlaceholder="e.g. Off-Season Strength Block"
       submitLabel="Save Plan"
      />
     </div>
    </div>
   )}

   {/* Modal for Workout Details & Bike Computer Export / Sync */}
   {exportModalWorkout && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:'16px'}}>
     <div ref={exportDialogRef} role="dialog" aria-modal="true" aria-labelledby="workout-detail-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'680px', width:'100%', maxHeight:'92vh', overflowY:'auto'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <span className="kicker">{exportModalWorkout.workout_type} Session</span>
        <h3 id="workout-detail-title" style={{margin:'4px 0 0', fontSize:'22px', color:'#f5f7fb'}}>{exportModalWorkout.name}</h3>
       </div>
       <button type="button" aria-label="Close" onClick={() => setExportModalWorkout(null)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={22}/>
       </button>
      </div>

      <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'16px', textAlign:'center'}}>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Duration</small>
        <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{exportModalWorkout.duration_minutes} mins</strong>
       </div>
       <div>
        <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>{exportModalWorkout.workout_type === 'Strength' ? 'Effort' : 'Target Intensity'}</small>
        <strong style={{fontSize:'18px', color:'#9cff78'}}>
         {exportModalWorkout.workout_type === 'Strength'
          ? `${Math.round((exportModalWorkout.target_intensity || 0) * 10)} / 10 RPE`
          : `${Math.round((exportModalWorkout.target_intensity || 0.65) * 100)}% FTP`}
        </strong>
       </div>
      </div>

      <SessionHistory workoutId={exportModalWorkout.id}/>

      {exportModalWorkout.notes && (
       <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'18px'}}>
        <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700, display:'block', marginBottom:'6px'}}>
         {exportModalWorkout.workout_type === 'Strength' ? 'Exercises' : 'Coach notes'}
        </span>
        <p style={{margin:0, fontSize:'13px', color:'#c7cedb', whiteSpace:'pre-wrap', wordBreak:'break-word', lineHeight:'1.5'}}>{exportModalWorkout.notes}</p>
       </div>
      )}

      {!NON_RIDE_TYPES.includes(exportModalWorkout.workout_type) && (editingStructure ? (
       <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'18px'}}>
        <StructuredWorkoutEditor value={editingStructure.structure} onChange={structure => setEditingStructure({...editingStructure, structure})}/>
        {structureError && <p role="alert" style={{color:'#ff9090', fontSize:'12px', margin:'8px 0 0'}}>{structureError}</p>}
        <div style={{display:'flex', gap:'8px', justifyContent:'flex-end', marginTop:'10px'}}>
         <button type="button" onClick={() => { setEditingStructure(null); setStructureError(''); }} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'8px 14px', borderRadius:'10px', cursor:'pointer', fontSize:'12px'}}>Cancel</button>
         <AsyncButton onClick={handleSaveStructure} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'8px 14px', borderRadius:'10px', fontWeight:700, cursor:'pointer', fontSize:'12px'}}>Save steps</AsyncButton>
        </div>
       </div>
      ) : (
       <BikeComputerPanel key={`${exportModalWorkout.id}-${structureVersion}`} workoutId={exportModalWorkout.id}
        onEdit={structure => setEditingStructure({workout: exportModalWorkout, structure: structure || defaultStructure()})}/>
      ))}

      <div style={{marginBottom:'16px'}}>
       <BusyButton type="button" className="outline" aria-busy={savingToLibraryId === exportModalWorkout.id} disabled={savingToLibraryId !== null || !!editingStructure}
        onClick={() => handleSaveToLibrary(exportModalWorkout)}>
        <BookOpen size={16}/> Save to library
       </BusyButton>
       {libraryFeedback?.id === exportModalWorkout.id && <p role={libraryFeedback.error ? 'alert' : 'status'}
        style={{color: libraryFeedback.error ? '#ff9090' : '#9cff78'}}>{libraryFeedback.message}</p>}
      </div>

      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', paddingTop:'12px', borderTop:'1px solid #252e3e'}}>
       <div style={{display:'flex', gap:'8px'}}>
        <button
         onClick={() => { handleToggleWorkoutStatus(exportModalWorkout); setExportModalWorkout(null); }}
         style={{background:'transparent', border:'1px solid #252e3e', color: exportModalWorkout.status === 'completed' ? '#ffb84d' : '#9cff78', padding:'8px 14px', borderRadius:'10px', fontSize:'12px', cursor:'pointer'}}>
         {exportModalWorkout.status === 'completed' ? 'Mark as Planned' : 'Mark as Completed ✓'}
        </button>
        <button
         onClick={() => setConfirmDeleteWorkout(exportModalWorkout)}
         style={{background:'transparent', border:'1px solid #252e3e', color:'#ff7070', padding:'8px 14px', borderRadius:'10px', fontSize:'12px', cursor:'pointer', display:'flex', alignItems:'center', gap:'5px'}}>
         <Trash2 size={14}/> Delete
        </button>
       </div>
       <button onClick={() => setExportModalWorkout(null)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer', fontSize:'13px'}}>
        Close
       </button>
      </div>
     </div>
    </div>
   )}

   {/* Confirm Delete Workout Dialog */}
   {confirmDeleteWorkout && (
    <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1100}}>
     <div ref={confirmDeleteDialogRef} role="dialog" aria-modal="true" aria-labelledby="confirm-delete-title" tabIndex={-1} style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'26px', maxWidth:'420px', width:'100%'}}>
      <div style={{display:'flex', alignItems:'flex-start', gap:'12px', marginBottom:'18px'}}>
       <Trash2 size={20} style={{color:'#ff7070', flexShrink:0, marginTop:'2px'}}/>
       <div>
        <h3 id="confirm-delete-title" style={{margin:0, fontSize:'18px', color:'#f5f7fb'}}>Delete this workout?</h3>
        <p style={{margin:'8px 0 0', fontSize:'13px', color:'#828d9d', lineHeight:'1.5'}}>
         “{confirmDeleteWorkout.name}” will be removed from your calendar. This can’t be undone.
        </p>
       </div>
      </div>
      <div style={{display:'flex', justifyContent:'flex-end', gap:'10px'}}>
       <button
        onClick={() => setConfirmDeleteWorkout(null)}
        style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'8px 16px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>
        Cancel
       </button>
       <button
        onClick={() => { handleDeleteWorkout(confirmDeleteWorkout); setConfirmDeleteWorkout(null); }}
        style={{background:'#ff7070', border:'none', color:'#0c1017', fontWeight:700, padding:'8px 16px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>
        Delete Workout
       </button>
      </div>
     </div>
    </div>
   )}
  </>
 );
}
