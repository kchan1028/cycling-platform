import React from 'react';
import type {Dashboard} from './types/types';
import AppShell from './components/layout/AppShell';
import AppRoutes from './routes/AppRoutes';
import {useDashboard} from './hooks/useDashboard';
import {usePerformance} from './hooks/usePerformance';
import {useWorkouts} from './hooks/useWorkouts';
import {useStrava} from './hooks/useStrava';
import {useFitArchiveImport} from './hooks/useFitArchiveImport';
import {useWorkoutScheduler} from './hooks/useWorkoutScheduler';
import {useGuideProgress} from './hooks/useGuideProgress';
import {startErrorReporting} from './errorReporting';

// Holds the shape until the rider's own dashboard loads. No page shows these values:
// AppRoutes waits for the 'ready' status first.
const emptyDashboard: Dashboard = {athlete: {name: '', ftp: 0, weekly_hours: 0, primary_goal: ''}, state: {readiness: 0, acute_load: 0, chronic_load: 0, form: 0}, recommendation: {workout: {name: '', workout_type: '', duration_minutes: 0, target_intensity: 0, notes: ''}, reasons: []}, upcoming: [], announcements: []};

// The application's composition root: wires the data-loading hooks together
// and renders the persistent shell (sidebar) around whichever route is active.
// Must be rendered inside a Router (see main.tsx) since several hooks below
// and AppRoutes itself rely on router context (useLocation/useNavigate/Routes).
export default function App() {
 React.useEffect(startErrorReporting, []);
 const {data, setData, dashboardStatus, dashboardWarning, activities, activitiesStatus, activitiesLoaded, loadDashboard} = useDashboard(emptyDashboard);
 const {perfData, performanceError, loadPerformance} = usePerformance();
 const {workouts, setWorkouts, workoutsStatus, workoutsLoaded, loadWorkouts} = useWorkouts();
 const scheduler = useWorkoutScheduler();
 const {strava, history, handleConnectStrava, handleSyncStrava, handleDisconnectStrava} =
  useStrava({loadDashboard, loadPerformance});
 const fitArchive = useFitArchiveImport({onRidesChanged: loadDashboard});
 const guideProgress = useGuideProgress({athlete: data.athlete, loaded: dashboardStatus === 'ready', stravaConnected: strava.connected, ridesCount: activities.length, workouts, upcoming: data.upcoming});

 return (
  <AppShell
   activitiesCount={activities.length} athleteName={data.athlete.name} athletePrimaryGoal={data.athlete.primary_goal}
   athleteRole={data.athlete.role} guideStepsLeft={guideProgress.remaining}
  >
   <AppRoutes
    data={data} setData={setData} dashboardStatus={dashboardStatus} dashboardWarning={dashboardWarning} activities={activities} activitiesStatus={activitiesStatus} activitiesLoaded={activitiesLoaded}
    loadDashboard={loadDashboard} loadPerformance={loadPerformance} loadWorkouts={loadWorkouts}
    perfData={perfData} performanceError={performanceError} workouts={workouts} setWorkouts={setWorkouts} workoutsStatus={workoutsStatus} workoutsLoaded={workoutsLoaded}
    strava={strava} stravaHistory={history} fitArchive={fitArchive} onConnectStrava={handleConnectStrava} onSyncStrava={handleSyncStrava} onDisconnectStrava={handleDisconnectStrava}
    scheduler={scheduler} guideProgress={guideProgress}
   />
  </AppShell>
 );
}
