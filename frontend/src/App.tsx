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

const fallback: Dashboard={athlete:{name:'Demo Athlete',ftp:250,weekly_hours:8,primary_goal:'Criterium'},state:{readiness:76,acute_load:78,chronic_load:68,form:-10},recommendation:{workout:{name:'Aerobic Endurance',workout_type:'Endurance',duration_minutes:75,target_intensity:.68,notes:'10 min Z2 55-65% FTP\n55 min Z2 65-72% FTP\n10 min cooldown 50%'},reasons:['Current load supports productive endurance without adding excessive fatigue.']},upcoming:[],announcements:[]};

// The application's composition root: wires the data-loading hooks together
// and renders the persistent shell (sidebar) around whichever route is active.
// Must be rendered inside a Router (see main.tsx) since several hooks below
// and AppRoutes itself rely on router context (useLocation/useNavigate/Routes).
export default function App() {
 React.useEffect(startErrorReporting, []);
 const {data, setData, api, activities, activitiesStatus, loadDashboard} = useDashboard(fallback);
 const {perfData, performanceError, loadPerformance} = usePerformance();
 const {workouts, setWorkouts, loadWorkouts} = useWorkouts();
 const scheduler = useWorkoutScheduler();
 const {strava, history, handleConnectStrava, handleSyncStrava, handleDisconnectStrava} =
  useStrava({loadDashboard, loadPerformance});
 const fitArchive = useFitArchiveImport({onRidesChanged: loadDashboard});
 const guideProgress = useGuideProgress({athlete: data.athlete, loaded: api === 'Live API', stravaConnected: strava.connected, ridesCount: activities.length, workouts, upcoming: data.upcoming});

 return (
  <AppShell
   activitiesCount={activities.length} athleteName={data.athlete.name} athletePrimaryGoal={data.athlete.primary_goal}
   athleteRole={data.athlete.role} guideStepsLeft={guideProgress.remaining}
  >
   <AppRoutes
    data={data} setData={setData} api={api} activities={activities} activitiesStatus={activitiesStatus}
    loadDashboard={loadDashboard} loadPerformance={loadPerformance} loadWorkouts={loadWorkouts}
    perfData={perfData} performanceError={performanceError} workouts={workouts} setWorkouts={setWorkouts}
    strava={strava} stravaHistory={history} fitArchive={fitArchive} onConnectStrava={handleConnectStrava} onSyncStrava={handleSyncStrava} onDisconnectStrava={handleDisconnectStrava}
    scheduler={scheduler} guideProgress={guideProgress}
   />
  </AppShell>
 );
}
