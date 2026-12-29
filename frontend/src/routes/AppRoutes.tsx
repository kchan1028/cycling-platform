import type React from 'react';
import {lazy, Suspense} from 'react';
import {Link, Navigate, Outlet, Route, Routes, useNavigate} from 'react-router-dom';
import type {Athlete, Dashboard, DashboardWarning, LoadStatus, Performance, Ride, Workout} from '../types/types';
import type {WorkoutScheduler} from '../hooks/useWorkoutScheduler';
import {dateKey} from '../utils/calendarDates';
import {defaultStructure} from '../components/workout/StructuredWorkoutEditor';
import {DistanceUnitContext} from '../utils/distance';
import LoadError from '../components/LoadError';
import PageNotFound from '../pages/PageNotFound';
import Profile from '../pages/Profile';
import Today from '../pages/Today';
import RideAnalysis from '../pages/RideAnalysis';
import Activities from '../pages/Activities';
import Challenges from '../pages/Challenges';
import PerformancePage from '../pages/Performance';
import TrainingProgress from '../sections/TrainingProgress';
import PerformanceTrends from '../pages/PerformanceTrends';
import TrainingAnalysis from '../pages/TrainingAnalysis';
import MonthlyRecap from '../pages/MonthlyRecap';
import Climbs from '../pages/Climbs';
import Benchmarks from '../pages/Benchmarks';
import Messages from '../pages/Messages';
import Lab from '../pages/Lab';
import CalendarPage from '../pages/Calendar';
import Coach from '../pages/Coach';
import Coaching from '../pages/Coaching';
import CoachingTemplates from '../pages/CoachingTemplates';
import CoachAthleteCalendar from '../pages/CoachAthleteCalendar';
import AdminAnnouncements from '../pages/AdminAnnouncements';
import AdminJobs from '../pages/AdminJobs';
import AdminInvites from '../pages/AdminInvites';
import DiscoverEvents from '../pages/DiscoverEvents';
import WeeklyPlan from '../pages/WeeklyPlan';
import Learn from '../pages/Learn';
import LearnGuide from '../pages/LearnGuide';
import type {GuideProgress} from '../hooks/useGuideProgress';
import {AI_COACH_ENABLED, CHALLENGES_ENABLED, EVENTS_ENABLED} from '../features';
import {setRideWorkoutMatch} from '../api/workouts';
import type {StravaHistoryControls} from '../hooks/useStrava';
import type {FitArchiveControls} from '../hooks/useFitArchiveImport';

// Loaded on demand: it carries docs/analysis-rules.md, which only admin accounts need.
const AdminRules = lazy(() => import('../pages/AdminRules'));

interface StravaStatus {connected: boolean; loading: boolean; syncing: boolean; msg: string}

// The app's routing table: each <Route> below owns exactly one entry in the
// sidebar nav, addressable by its own URL instead of in-memory tab state.
// Props are grouped by the hook they came from (see App.tsx) rather than
// flattened, so it's clear at a glance which slice of state each page needs.
export default function AppRoutes({
 data, setData, dashboardStatus, dashboardWarning, activities, activitiesStatus, activitiesLoaded,
 loadDashboard, loadPerformance, loadWorkouts,
 perfData, performanceError, workouts, setWorkouts, workoutsStatus, workoutsLoaded,
 strava, stravaHistory, fitArchive, onConnectStrava, onSyncStrava, onDisconnectStrava,
 scheduler, guideProgress,
}: {
 data: Dashboard;
 setData: React.Dispatch<React.SetStateAction<Dashboard>>;
 dashboardStatus: LoadStatus;
 dashboardWarning: DashboardWarning;
 activities: Ride[];
 activitiesStatus: LoadStatus;
 activitiesLoaded: boolean;
 loadDashboard: () => void;
 loadPerformance: () => void;
 loadWorkouts: () => void;
 perfData: Performance | null;
 performanceError: boolean;
 workouts: Workout[];
 setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>;
 workoutsStatus: LoadStatus;
 workoutsLoaded: boolean;
 strava: StravaStatus;
 stravaHistory: StravaHistoryControls;
 fitArchive: FitArchiveControls;
 onConnectStrava: () => Promise<void>;
 onSyncStrava: () => void;
 onDisconnectStrava: () => void;
 scheduler: WorkoutScheduler;
 guideProgress: GuideProgress;
}) {
 const navigate = useNavigate();
 const {athlete, state, recommendation} = data;
 const athleteId = athlete.id ?? 1;
 const {
  calendarDate, setCalendarDate, showAddModal, setShowAddModal, deviceSyncStatus, setDeviceSyncStatus,
  newWorkout, setNewWorkout,
 } = scheduler;

 const handleRideMatch = async (rideId: number, workoutId: number | null) => {
  const updated = await setRideWorkoutMatch(rideId, workoutId);
  const byId = new Map(updated.map(workout => [workout.id, workout]));
  setWorkouts(previous => previous.map(workout => byId.get(workout.id) ?? workout));
  loadDashboard();
  loadPerformance();
 };

 const handleProfileSaved = (updated: Athlete) => {
  setData(previous => ({...previous, athlete: updated}));
  loadDashboard();
  loadPerformance();
 };

 // Prefill a new workout from a training-progression track, then jump to the
 // calendar's "schedule workout" modal to let the athlete confirm it.
 const handleScheduleWorkout = (type: string) => {
  setNewWorkout(previous => ({...previous, name: type + ' Session', workout_type: type, scheduled_date: dateKey(new Date()), notes: '', structure: defaultStructure(),
   from_plan: undefined, consent_stamp: undefined, page_stamp: athlete.consent_stamp}));
  setShowAddModal(true);
  navigate('/calendar');
 };

 // The rider's name, role and numbers come from the dashboard, so pages built on them wait for it.
 const dashboardPending = dashboardStatus === 'ready' ? null
  : dashboardStatus === 'error'
   ? <LoadError message="Your training data couldn’t be loaded." onRetry={loadDashboard}/>
   : <p role="status">Loading your training data…</p>;

 return (
  <DistanceUnitContext.Provider value={athlete.distance_unit ?? 'km'}>
  <Routes>
   <Route path="/" element={<Navigate to="/today" replace />} />

   {CHALLENGES_ENABLED && <Route path="/challenges" element={<Challenges />} />}

   {EVENTS_ENABLED && <Route path="/events/discover" element={<DiscoverEvents viewerAthleteId={athleteId} />} />}

   <Route path="/profile" element={<Profile onSaved={handleProfileSaved} onActivities={() => navigate('/activities')} />} />

   <Route path="/today" element={dashboardPending ??
    <Today
     athlete={athlete} state={state} recommendation={recommendation} warning={dashboardWarning}
     activities={activities} activitiesStatus={activitiesStatus} strava={strava} announcements={data.announcements}
     onConnectStrava={onConnectStrava} onSyncStrava={onSyncStrava} onDisconnectStrava={onDisconnectStrava}
     setWorkouts={setWorkouts} setCalendarDate={setCalendarDate} setDeviceSyncStatus={setDeviceSyncStatus}
     loadDashboard={loadDashboard}
     onAnnouncementChange={updated => setData(previous => ({...previous, announcements: previous.announcements.map(a => a.id === updated.id ? updated : a)}))}
    />
   } />

   <Route path="/performance" element={
    <PerformancePage perfData={perfData} loadError={performanceError} onRetry={loadPerformance}
     onEditProfile={() => navigate('/profile')} />
   } />

   <Route path="/progression" element={<TrainingProgress progression={perfData?.progression}
    unavailable={performanceError || Boolean(perfData && !perfData.progression)} onRetry={loadPerformance}
    onSchedule={handleScheduleWorkout}/>} />

   <Route path="/performance/analysis" element={<TrainingAnalysis/>} />
   <Route path="/performance/recap" element={<MonthlyRecap/>} />
   <Route path="/performance/climbs" element={<Climbs/>} />
   <Route path="/performance/benchmarks" element={<Benchmarks/>} />

   <Route path="/performance/trends" element={<PerformanceTrends activities={activities} />} />

   <Route path="/lab" element={<Lab perfData={perfData} />} />

   <Route path="/plan" element={<WeeklyPlan />} />

   <Route path="/learn" element={<Learn athlete={athlete} state={state} progress={guideProgress} loadFailed={dashboardStatus === 'error'} warning={dashboardWarning} onRetry={loadDashboard} />} />
   <Route path="/learn/:slug" element={<LearnGuide progress={guideProgress} />} />

   <Route path="/activities" element={
    <Activities activities={activities} activitiesStatus={activitiesStatus} loaded={activitiesLoaded} workouts={workouts} workoutsStatus={workoutsStatus} workoutsLoaded={workoutsLoaded} loadWorkouts={loadWorkouts} onRideMatch={handleRideMatch} onActivitiesChange={loadDashboard} strava={strava} stravaHistory={stravaHistory} fitArchive={fitArchive} onConnectStrava={onConnectStrava} onSyncStrava={onSyncStrava} onDisconnectStrava={onDisconnectStrava} />
   } />

   <Route path="/activities/:rideId" element={<RideAnalysis />} />
   <Route path="/messages" element={<Messages />} />

   <Route path="/calendar" element={
    <CalendarPage
     athleteId={athleteId}
     calendarDate={calendarDate} setCalendarDate={setCalendarDate}
     workouts={workouts} setWorkouts={setWorkouts} workoutsStatus={workoutsStatus} workoutsLoaded={workoutsLoaded}
     deviceSyncStatus={deviceSyncStatus} setDeviceSyncStatus={setDeviceSyncStatus}
     newWorkout={newWorkout} setNewWorkout={setNewWorkout}
     showAddModal={showAddModal} setShowAddModal={setShowAddModal} consentStamp={athlete.consent_stamp}
     loadWorkouts={loadWorkouts} loadDashboard={loadDashboard} loadPerformance={loadPerformance}
     rides={activities} ridesStatus={activitiesStatus} ridesLoaded={activitiesLoaded} onRideMatch={handleRideMatch}
    />
   } />

   {AI_COACH_ENABLED && <Route path="/coach" element={<Coach onReturnToday={() => navigate('/today')} />} />}

   <Route path="/coaching" element={dashboardPending ?? (athlete.role === 'coach' ? <Outlet /> : <CoachingAccessMessage />)}>
    <Route index element={<Coaching />} />
    <Route path="templates" element={<CoachingTemplates />} />
    <Route path=":athleteId" element={<CoachAthleteCalendar viewerAthleteId={athleteId} />} />
    <Route path=":athleteId/analysis" element={<TrainingAnalysis />} />
    <Route path=":athleteId/climbs" element={<Climbs />} />
    <Route path=":athleteId/rides/:rideId" element={<RideAnalysis />} />
   </Route>
   {dashboardPending && <Route path="/admin/*" element={dashboardPending} />}
   {EVENTS_ENABLED && athlete.role === 'admin' && <Route path="/admin/announcements" element={<AdminAnnouncements />} />}
   {athlete.role === 'admin' && <Route path="/admin/jobs" element={<AdminJobs />} />}
   {athlete.role === 'admin' && <Route path="/admin/invites" element={<AdminInvites />} />}
   {athlete.role === 'admin' && <Route path="/admin/rules" element={<Suspense fallback={<p style={{color: '#828d9d'}}>Loading…</p>}><AdminRules /></Suspense>} />}
   <Route path="*" element={<PageNotFound />} />
  </Routes>
  </DistanceUnitContext.Provider>
 );
}

function CoachingAccessMessage() {
 return (
  <section aria-labelledby="coaching-access-title">
   <h1 id="coaching-access-title">Coach account required</h1>
   <p>Sign in with a coach account to view the team and athlete reports.</p>
   <Link to="/plan">Back to This Week</Link>
  </section>
 );
}
