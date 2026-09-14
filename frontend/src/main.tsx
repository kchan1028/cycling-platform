import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
 Activity,
 Award,
 BarChart3,
 BrainCircuit,
 Calendar,
 CalendarDays,
 CheckCircle2,
 ChevronLeft,
 ChevronRight,
 Clock,
 Download,
 Filter,
 Flame,
 FlaskConical,
 Gauge,
 Heart,
 Laptop,
 Plus,
 Radio,
 RefreshCw,
 Scale,
 ShieldCheck,
 Sliders,
 Smartphone,
 TrendingUp,
 Upload,
 XCircle,
 Zap
} from 'lucide-react';
import './styles.css';
import type {Dashboard, Workout, Ride, WorkoutStep, Performance} from './types/types';
import Profile from './pages/Profile';
import Challenges from './pages/Challenges';
import TrainingProgress from './pages/TrainingProgress';
import EstimatedCategory from './pages/EstimatedCategory';
import TrainingCalendar from './pages/TrainingCalendar';
import {dateKey, weekDays} from './utils/calendarDates';
import {AuthGate, apiFetch, API_BASE} from './auth/auth';

const fallback: Dashboard={athlete:{name:'Demo Athlete',ftp:250,weekly_hours:8,primary_goal:'Criterium'},state:{readiness:76,acute_load:78,chronic_load:68,form:-10},recommendation:{workout:{name:'Aerobic Endurance',workout_type:'Endurance',duration_minutes:75,target_intensity:.68},reasons:['Current load supports productive endurance without adding excessive fatigue.']},upcoming:[]};

function App(){
 const [activeTab,setActiveTab]=useState(window.location.hash === '#profile' ? 'profile' : 'today');
 useEffect(() => {
  if (window.location.hash === '#challenges') setActiveTab('challenges');
  const openProfile = () => { if (['#profile', '#challenges'].includes(window.location.hash)) setActiveTab(window.location.hash.slice(1)); };
  window.addEventListener('hashchange', openProfile);
  return () => window.removeEventListener('hashchange', openProfile);
 }, []);
 const [data,setData]=useState(fallback);
 const [api,setApi]=useState('Connecting…');
 const [startingWorkout, setStartingWorkout] = useState(false);
 const [startWorkoutError, setStartWorkoutError] = useState('');
 const [strava,setStrava]=useState({connected:false,loading:true,syncing:false,msg:''});
 const [activities,setActivities]=useState<Ride[]>([]);
 const [filterSource,setFilterSource]=useState('all');
 const [perfData,setPerfData]=useState<Performance | null>(null);

 // Activities & Telemetry detail state
 const [selectedActivity, setSelectedActivity] = useState<Ride | null>(null);

 // Lab simulator state
 const [labCategoryFilter, setLabCategoryFilter] = useState('all');
 const [labSearch, setLabSearch] = useState('');
 const [simFtp, setSimFtp] = useState(250);
 const [simWeight, setSimWeight] = useState(75);
 const [simWeeklyHours, setSimWeeklyHours] = useState(8);
 const [simRideDuration, setSimRideDuration] = useState(90);
 const [simAvgPower, setSimAvgPower] = useState(210);

 // Calendar & Bike Computer Export state
 const [workouts, setWorkouts] = useState<Workout[]>([]);
 const [calendarDate, setCalendarDate] = useState(new Date());
 const [showAddModal, setShowAddModal] = useState(false);
 const [showPlanModal, setShowShowPlanModal] = useState(false);
 const [exportModalWorkout, setExportModalWorkout] = useState<Workout | null>(null);
 const [deviceSyncStatus, setDeviceSyncStatus] = useState('');
 const [structuredStepMode, setStructuredStepMode] = useState(true);
 const [workoutSteps, setWorkoutSteps] = useState<WorkoutStep[]>([
  { id: 1, type: 'steady', durationVal: 10, durationUnit: 'min', label: 'Z2 Warmup', pwrLow: 55, pwrHigh: 70, cadence: '' },
  { id: 2, type: 'ramp', durationVal: 3, durationUnit: 'min', label: 'Ramp Build', pwrLow: 70, pwrHigh: 85, cadence: '' },
  { id: 3, type: 'repeat', reps: 3, onDurationVal: 30, onDurationUnit: 'sec', onLabel: 'High Cadence', onPwr: 110, cadence: 105, offDurationVal: 60, offDurationUnit: 'sec', offLabel: 'Easy Recover', offPwr: 55 },
  { id: 4, type: 'steady', durationVal: 2, durationUnit: 'min', label: 'Easy Cooldown', pwrLow: 50, pwrHigh: 55, cadence: '' }
 ]);
 const [newWorkout, setNewWorkout] = useState({
  name: '',
  scheduled_date: dateKey(new Date()),
  workout_type: 'Endurance',
  duration_minutes: 60,
  target_intensity: 0.68,
  notes: ''
 });

 const bikeWorkoutTemplates = [
  {
   title: 'High Cadence Build & Sprints',
   type: 'VO2',
   dur: 20,
   intensity: 0.78,
   notes: '10 min Z2 55-70% FTP\n3 min build 70 -> 85%\n3x: 30 sec high cadence 105 rpm / 60 sec easy\n2 min easy'
  },
  {
   title: 'Sweet Spot Base (3x15 min)',
   type: 'Sweet Spot',
   dur: 75,
   intensity: 0.88,
   notes: '15 min Z2 55-70% FTP\n3x: 15 min 88-92% / 5 min easy\n15 min cooldown 50%'
  },
  {
   title: 'VO2max Crits (5x4 min)',
   type: 'VO2',
   dur: 60,
   intensity: 1.12,
   notes: '15 min Z2 55-70% FTP\n5x: 4 min 110-115% / 4 min easy\n15 min cooldown 50%'
  },
  {
   title: 'Over-Under Threshold (4x10 min)',
   type: 'Threshold',
   dur: 75,
   intensity: 0.95,
   notes: '15 min Z2 55-70% FTP\n4x: 10 min 95-105% / 3 min easy\n15 min cooldown 50%'
  },
  {
   title: 'Micro-burst Sprints (30/15 Sets)',
   type: 'VO2',
   dur: 60,
   intensity: 1.25,
   notes: '15 min Z2 55-70% FTP\n10x: 30 sec high cadence 110 rpm / 15 sec easy\n15 min cooldown 50%'
  },
  {
   title: 'Gran Fondo Endurance Ride',
   type: 'Endurance',
   dur: 150,
   intensity: 0.68,
   notes: '15 min Z2 55-70% FTP\n120 min Z2 65-72% FTP\n15 min cooldown 50%'
  },
  {
   title: 'Recovery Spin & Flush',
   type: 'Recovery',
   dur: 45,
   intensity: 0.50,
   notes: '45 min easy spin 50% FTP'
  }
 ];

 const loadWorkouts = () => {
  apiFetch(API_BASE + '/workouts/')
   .then(r => r.json())
   .then(data => setWorkouts(data))
   .catch(() => setWorkouts([]));
 };

 const handleStartWorkout = async () => {
  if (startingWorkout) return;
  setStartingWorkout(true);
  setStartWorkoutError('');
  try {
   const today = new Date();
   const scheduledDate = dateKey(today);
   const recommended = data.recommendation.workout;
   const current = await apiFetch(API_BASE + '/workouts/').then(response => response.json());
   const existing = current.find(workout =>
    workout.scheduled_date === scheduledDate &&
    workout.name === recommended.name &&
    workout.workout_type === recommended.workout_type &&
    workout.duration_minutes === recommended.duration_minutes &&
    workout.target_intensity === recommended.target_intensity
   );
   let calendarWorkouts = current;
   if (!existing) {
    const saved = await apiFetch(API_BASE + '/workouts/', {
     method: 'POST',
     headers: {'Content-Type': 'application/json'},
     body: JSON.stringify({
      ...recommended,
      scheduled_date: scheduledDate,
      status: 'planned',
      notes: data.recommendation.reasons.join('\n'),
     }),
    }).then(response => response.json());
    calendarWorkouts = [...current, saved];
   }
   setWorkouts(calendarWorkouts);
   setCalendarDate(today);
   setDeviceSyncStatus(existing ? 'Today’s recommended workout is already on your calendar.' : 'Today’s recommended workout was added to your calendar.');
   setActiveTab('calendar');
   loadDashboard();
  } catch (error) {
   setStartWorkoutError('Unable to add workout: ' + error.message);
  } finally {
   setStartingWorkout(false);
  }
 };

 const loadDashboard=()=>{
  apiFetch(API_BASE + '/dashboard/')
   .then(r=>r.json())
   .then(d=>{setData(d);setApi('Live API')})
   .catch(()=>setApi('Demo data'));

  apiFetch(API_BASE + '/activities/')
   .then(r=>r.json())
   .then(data=>setActivities(data))
   .catch(()=>setActivities([]));
 };

 const loadPerformance=()=>{
  apiFetch(API_BASE + '/performance/')
   .then(r=>r.json())
   .then(d=>{
    setPerfData(d);
    if (d.athlete) {
     setSimFtp(d.athlete.ftp || 250);
     setSimWeight(d.athlete.weight_kg || 75);
     setSimWeeklyHours(d.athlete.weekly_hours || 8);
    }
   })
   .catch(()=>{});
 };

 const checkStravaStatus=()=>{
  apiFetch(API_BASE + '/strava/status/')
   .then(r=>r.json())
   .then(d=>setStrava(prev=>({...prev,connected:d.connected,loading:false})))
   .catch(()=>setStrava(prev=>({...prev,loading:false})))
 };

 useEffect(()=>{
  loadDashboard();
  loadPerformance();
  loadWorkouts();
  checkStravaStatus();

  const params = new URLSearchParams(window.location.search);
  if (params.get('strava') === 'cancelled') {
   setStrava(prev=>({...prev, msg:'Strava connection cancelled. You can try again.'}));
   setActiveTab('activities');
  }
  if (params.get('strava') === 'connected') {
   setStrava(prev=>({...prev, msg:'Strava connected successfully! Activity sync completed.'}));
   setActiveTab('activities');
   window.history.replaceState({}, document.title, window.location.pathname);
  }
 },[]);

 const handleConnectStrava=()=>{
  apiFetch(API_BASE + '/strava/connect/')
   .then(r=>r.json())
   .then(d=>{
    if (d.auth_url) {
     window.location.href = d.auth_url;
    }
   })
   .catch(err=>setStrava(prev=>({...prev, msg:`Failed to start Strava OAuth: ${err}`})));
 };

 const handleSyncStrava=()=>{
  setStrava(prev=>({...prev, syncing:true, msg:'Syncing activities from Strava…'}));
  apiFetch(API_BASE + '/strava/sync/', {method:'POST'})
   .then(r=>r.json())
   .then(d=>{
    setStrava(prev=>({...prev, syncing:false, msg:`Synced ${d.synced || 0} activities (${d.new || 0} new).`}));
    loadDashboard();
    loadPerformance();
   })
   .catch(()=>setStrava(prev=>({...prev, syncing:false, msg:'Failed to sync Strava activities.'})));
 };

 const handleDisconnectStrava=()=>{
  apiFetch(API_BASE + '/strava/disconnect/', {method:'POST'})
   .then(r=>r.json())
   .then(()=>{
    setStrava({connected:false, loading:false, syncing:false, msg:'Disconnected from Strava.'});
    loadDashboard();
    loadPerformance();
   })
   .catch(()=>setStrava(prev=>({...prev, msg:'Failed to disconnect from Strava.'})));
 };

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

 const handleApplyTrainingPlan = (planType) => {
  const athleteId = data.athlete ? data.athlete.id : 1;
  const mondayDays = weekDays(calendarDate);

  const planTemplates = {
   crit: [
    { offset: 0, name: 'Sweet Spot 3x12 min', type: 'Sweet Spot', dur: 75, int: 0.88, notes: 'Target 88-92% FTP' },
    { offset: 1, name: 'Recovery Spin', type: 'Recovery', dur: 45, int: 0.50, notes: 'Spin easy cadence > 90 rpm' },
    { offset: 2, name: 'VO2max 5x4 min Intervals', type: 'VO2', dur: 60, int: 1.12, notes: 'Crits preparation, 4 min rest' },
    { offset: 3, name: 'Zone 2 Endurance Ride', type: 'Endurance', dur: 90, int: 0.65, notes: 'Aerobic base maintenance' },
    { offset: 4, name: 'Rest & Stretch', type: 'Rest', dur: 0, int: 0.0, notes: 'Complete rest day' },
    { offset: 5, name: 'Micro-burst Sprints 30/15', type: 'VO2', dur: 60, int: 1.25, notes: '2 sets of 10x [30s @ 125% / 15s rest]' },
    { offset: 6, name: 'Long Sunday Endurance', type: 'Endurance', dur: 120, int: 0.68, notes: 'Group or solo aerobic ride' }
   ],
   base: [
    { offset: 0, name: 'Zone 2 Endurance 90m', type: 'Endurance', dur: 90, int: 0.65, notes: 'Aerobic base building' },
    { offset: 1, name: 'Sweet Spot 2x20 min', type: 'Sweet Spot', dur: 75, int: 0.88, notes: '20m @ 88-90% FTP (5m rest)' },
    { offset: 2, name: 'Recovery Spin 45m', type: 'Recovery', dur: 45, int: 0.50, notes: 'Flush legs, light spinning' },
    { offset: 3, name: 'Zone 2 Tempo Blends 2h', type: 'Tempo', dur: 120, int: 0.76, notes: 'Include 3x10m tempo efforts' },
    { offset: 4, name: 'Rest Day', type: 'Rest', dur: 0, int: 0.0, notes: 'Rest & foam rolling' },
    { offset: 5, name: 'Weekend Long Base Ride', type: 'Endurance', dur: 180, int: 0.68, notes: '3 hour steady aerobic ride' },
    { offset: 6, name: 'Recovery Spin 30m', type: 'Recovery', dur: 30, int: 0.48, notes: 'Easy recovery' }
   ]
  };

  const selectedPlan = planTemplates[planType] || planTemplates.crit;

  // Post each workout in plan to backend API
  const promises = selectedPlan.map(w => {
   const wDate = new Date(mondayDays[0]);
   wDate.setDate(wDate.getDate() + w.offset);
   const dateStr = dateKey(wDate);

   return apiFetch(API_BASE + '/workouts/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
     athlete: athleteId,
     scheduled_date: dateStr,
     name: w.name,
     workout_type: w.type,
     duration_minutes: w.dur,
     target_intensity: w.int,
     status: 'planned',
     notes: w.notes
    })
   });
  });

  Promise.all(promises).then(() => {
   loadWorkouts();
   loadDashboard();
   setShowShowPlanModal(false);
  });
 };

 const buildNotesFromSteps = (steps) => {
  return steps.map(s => {
   if (s.type === 'repeat') {
    const cad = s.cadence ? ` ${s.cadence} rpm` : '';
    return `${s.reps}x: ${s.onDurationVal} ${s.onDurationUnit} ${s.onLabel || 'hard'}${cad} / ${s.offDurationVal} ${s.offDurationUnit} ${s.offLabel || 'easy'}`;
   } else if (s.type === 'ramp') {
    return `${s.durationVal} ${s.durationUnit} ${s.label || 'build'} ${s.pwrLow} -> ${s.pwrHigh}%`;
   } else {
    const pwr = s.pwrLow && s.pwrHigh ? `${s.pwrLow}-${s.pwrHigh}% FTP` : s.pwrLow ? `${s.pwrLow}% FTP` : 'easy';
    const cad = s.cadence ? ` ${s.cadence} rpm` : '';
    return `${s.durationVal} ${s.durationUnit} ${s.label || 'Z2'}${cad} ${pwr}`;
   }
  }).join('\n');
 };

 const calculateTotalStepDurationMins = (steps) => {
  let totalSec = 0;
  steps.forEach(s => {
   if (s.type === 'repeat') {
    const onSec = s.onDurationUnit === 'min' ? s.onDurationVal * 60 : s.onDurationVal;
    const offSec = s.offDurationUnit === 'min' ? s.offDurationVal * 60 : s.offDurationVal;
    totalSec += (onSec + offSec) * (s.reps || 1);
   } else {
    const durSec = s.durationUnit === 'min' ? s.durationVal * 60 : s.durationVal;
    totalSec += durSec;
   }
  });
  return Math.round(totalSec / 60) || 15;
 };

 const handleCreateWorkout = (e) => {
  e.preventDefault();
  if (!newWorkout.name.trim()) return;

  let finalNotes = newWorkout.notes;
  let finalDuration = newWorkout.duration_minutes;

  if (structuredStepMode && workoutSteps.length > 0) {
   finalNotes = buildNotesFromSteps(workoutSteps);
   finalDuration = calculateTotalStepDurationMins(workoutSteps);
  }

  const athleteId = data.athlete ? data.athlete.id : 1;
  apiFetch(API_BASE + '/workouts/', {
   method: 'POST',
   headers: { 'Content-Type': 'application/json' },
   body: JSON.stringify({
    ...newWorkout,
    duration_minutes: finalDuration,
    notes: finalNotes,
    athlete: athleteId
   })
  })
   .then(r => r.json())
   .then(() => {
    loadWorkouts();
    loadDashboard();
    setShowAddModal(false);
    setNewWorkout({
     name: '',
     scheduled_date: dateKey(new Date()),
     workout_type: 'Endurance',
     duration_minutes: 60,
     target_intensity: 0.68,
     notes: ''
    });
   });
 };

 const generateActivityTelemetry = (act) => {
  if (!act) return [];
  const durationSec = act.duration_seconds || 3600;
  const numPoints = 60; // 60 data points across the ride
  const avgPwr = act.avg_power || 180;
  const avgHr = act.avg_hr || 142;
  const avgCad = act.avg_cadence || 85;

  const points = [];
  for (let i = 0; i <= numPoints; i++) {
   const timeMin = Math.round((i / numPoints) * (durationSec / 60));
   const progress = i / numPoints;

   // Warmup, main effort, intervals & cooldown variation
   let pwrFactor = 1.0;
   let hrFactor = 1.0;
   let cadFactor = 1.0;

   if (progress < 0.15) {
    // Warmup
    pwrFactor = 0.65 + progress * 2.0;
    hrFactor = 0.75 + progress * 1.5;
    cadFactor = 0.9;
   } else if (progress > 0.85) {
    // Cooldown
    pwrFactor = 0.85 - (progress - 0.85) * 3.0;
    hrFactor = 0.95 - (progress - 0.85) * 1.8;
    cadFactor = 0.85;
   } else {
    // Main ride / Interval surges
    const wave = Math.sin(i * 0.4);
    pwrFactor = 0.9 + wave * 0.25;
    hrFactor = 0.92 + wave * 0.12; // HR lags slightly behind power
    cadFactor = 0.95 + Math.cos(i * 0.3) * 0.1;
   }

   const power = Math.max(40, Math.round(avgPwr * pwrFactor));
   const heartRate = Math.max(80, Math.round(avgHr * hrFactor));
   const cadence = Math.max(30, Math.round(avgCad * cadFactor));

   points.push({ timeMin, power, heartRate, cadence });
  }
  return points;
 };

 const handleSyncBikeComputer = (deviceName, workoutId = null) => {
  setDeviceSyncStatus(`Syncing with ${deviceName}…`);
  apiFetch(API_BASE + '/sync-bike-computer/', {
   method: 'POST',
   headers: { 'Content-Type': 'application/json' },
   body: JSON.stringify({ device: deviceName, workout_id: workoutId })
  })
   .then(r => r.json())
   .then(d => {
    setDeviceSyncStatus(`✅ ${d.message || `Synced to ${deviceName}`}`);
    setTimeout(() => setDeviceSyncStatus(''), 4000);
   })
   .catch(() => {
    setDeviceSyncStatus(`❌ Failed to sync to ${deviceName}`);
    setTimeout(() => setDeviceSyncStatus(''), 4000);
   });
 };

 const handleDownloadWorkoutFile = (workoutId, format, workoutName) => {
  const cleanName = (workoutName || 'Workout').replace(/\s+/g, '_');
  const url = `${API_BASE}/export-workout/${workoutId}/?format=${format}`;

  if (format === 'zwo' || format === 'erg') {
   const a = document.createElement('a');
   a.href = url;
   a.download = `${cleanName}.${format}`;
   document.body.appendChild(a);
   a.click();
   document.body.removeChild(a);
  } else {
   window.open(url, '_blank');
  }
 };

 const {athlete,state,recommendation}=data;

 const filteredActivities = filterSource === 'all'
  ? activities
  : activities.filter(a => a.source.toLowerCase() === filterSource.toLowerCase());

 const totalDist = activities.reduce((acc, a) => acc + (a.distance_km || 0), 0);
 const totalTSS = activities.reduce((acc, a) => acc + (a.training_load || 0), 0);

 return (
  <div className="shell">
   <aside>
   <div className="logo"><Zap/> SurgeIQ Lab</div>
   <nav>
    <a className={activeTab === 'today' ? 'active' : ''} onClick={()=>setActiveTab('today')} style={{cursor:'pointer'}}>
     <Gauge/>Today
    </a>
    <a className={activeTab === 'performance' ? 'active' : ''} onClick={()=>{setActiveTab('performance'); loadPerformance();}} style={{cursor:'pointer'}}>
     <TrendingUp/>Performance
    </a>
    <a className={activeTab === 'lab' ? 'active' : ''} onClick={()=>{setActiveTab('lab'); loadPerformance();}} style={{cursor:'pointer'}}>
     <FlaskConical/>Performance Lab
    </a>
    <a className={activeTab === 'activities' ? 'active' : ''} onClick={()=>setActiveTab('activities')} style={{cursor:'pointer'}}>
     <Activity/>Activities {activities.length > 0 && <span style={{background:'#202837', color:'#8ecbff', padding:'2px 8px', borderRadius:'10px', fontSize:'11px', marginLeft:'auto'}}>{activities.length}</span>}
    </a>
    <a className={activeTab === 'calendar' ? 'active' : ''} onClick={()=>setActiveTab('calendar')} style={{cursor:'pointer'}}>
     <CalendarDays/>Calendar
    </a>
    <a className={activeTab === 'coach' ? 'active' : ''} onClick={()=>setActiveTab('coach')} style={{cursor:'pointer'}}>
     <BrainCircuit/>AI Coach
    </a>
    <a href="#profile" className={activeTab === 'profile' ? 'active' : ''} onClick={()=>setActiveTab('profile')}><ShieldCheck size={18}/> My profile</a>
    <a href="#challenges" className={activeTab === 'challenges' ? 'active' : ''} onClick={()=>setActiveTab('challenges')}><Award/> Challenges</a>
   </nav>
   <div className="athlete">{athlete.name}<small>{athlete.primary_goal}</small></div>
  </aside>

  <main>
   {activeTab === 'challenges' && <Challenges />}
   {activeTab === 'profile' && <Profile onSaved={updated => {
    setData(previous => ({...previous, athlete: updated}));
    loadDashboard();
    loadPerformance();
   }} onActivities={() => {setActiveTab('activities'); window.history.replaceState({}, '', window.location.pathname + window.location.search);}} />}
   {activeTab === 'today' && (
    <>
     <header><div><span className="kicker">Adaptive cycling coach</span><h1>Good morning, {athlete.name.split(' ')[0]}.</h1><p>Here’s what your training data says you should do today.</p></div><span className="api">{api}</span></header>
     <section className="stats"><Card label="Readiness" value={`${state.readiness}/100`} sub="Ready to train"/><Card label="FTP" value={`${athlete.ftp} W`} sub="Current threshold"/><Card label="Fitness" value={state.chronic_load} sub="Chronic load"/><Card label="Form" value={state.form} sub="Fitness − fatigue"/></section>
     <section className="grid">
      <article className="today"><div className="row"><div><span className="kicker">Today’s recommendation</span><h2>{recommendation.workout.name}</h2></div><div className="score">{Math.round(recommendation.workout.target_intensity*100)}<small>% FTP</small></div></div><div className="meta"><span>{recommendation.workout.duration_minutes} min</span><span>{recommendation.workout.workout_type}</span></div><div className="workout"><div className="bar warm"></div><div className="bar tempo"></div><div className="bar hard"></div><div className="bar easy"></div><div className="bar hard"></div><div className="bar easy"></div><div className="bar hard"></div><div className="bar cool"></div></div><button onClick={handleStartWorkout} disabled={startingWorkout || api !== 'Live API'}>{startingWorkout ? 'Adding to calendar…' : 'Start workout'} <ChevronRight size={18}/></button>{startWorkoutError && <p role="alert" className="profile-error">{startWorkoutError}</p>}</article>
      <article className="coach"><BrainCircuit/><span className="kicker">AI coach</span><h3>Why this workout?</h3>{recommendation.reasons.map(x=><p key={x}>{x}</p>)}<div className="prompt">Ask: “Can I go harder today?”</div></article>
     </section>
     <section className="lower">
      <article><span className="kicker">Training load</span><h3>Fitness vs fatigue</h3><div className="load"><div><strong>{state.chronic_load}</strong><span>Fitness</span></div><div><strong>{state.acute_load}</strong><span>Fatigue</span></div><div><strong>{state.form}</strong><span>Form</span></div></div></article>
      <article>
       <span className="kicker">Import rides</span>
       <h3>Connect your training data</h3>
       <p>Connect Strava to automatically sync your activities and training load.</p>
       {strava.msg && <p style={{color:'#9cff78', fontSize:'13px', margin:'8px 0'}}>{strava.msg}</p>}
       <div style={{display:'flex', gap:'10px', marginTop:'12px', flexWrap:'wrap'}}>
        {strava.connected ? (
         <>
          <button className="outline" onClick={handleSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
           <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> {strava.syncing ? 'Syncing…' : 'Sync Strava Activities'}
          </button>
          <button onClick={handleDisconnectStrava} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
         </>
        ) : (
         <button onClick={handleConnectStrava} style={{background:'#fc4c02', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
          <Zap size={17}/> Connect Strava
         </button>
        )}
        <button className="outline"><Upload size={17}/> Upload FIT file</button>
       </div>
      </article>
     </section>

     {activities.length > 0 && (
      <section style={{marginTop:'25px'}}>
       <article style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
         <div>
          <span className="kicker">Recent rides</span>
          <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>Synced Activities ({activities.length})</h3>
         </div>
         <button onClick={()=>setActiveTab('activities')} style={{background:'#1d2636', color:'#8ecbff', border:'1px solid #252e3e', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer', fontWeight:600}}>View All Activities &rarr;</button>
        </div>
        <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
         {activities.slice(0, 3).map(act=>(
          <div key={act.id} style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'12px 18px', borderRadius:'12px', border:'1px solid #252e3e'}}>
           <div>
            <div style={{display:'flex', alignItems:'center', gap:'8px', marginBottom:'2px'}}>
             <strong style={{fontSize:'16px', color:'#f5f7fb'}}>{act.name || `Activity #${act.id}`}</strong>
             <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
            </div>
            <small style={{color:'#828d9d'}}>{new Date(act.started_at).toLocaleDateString()} • {Math.round(act.duration_seconds/60)} mins • {act.distance_km} km</small>
           </div>
           <div style={{display:'flex', gap:'20px', textAlign:'right'}}>
            <div><small style={{color:'#828d9d', display:'block'}}>Avg Power</small><strong>{act.avg_power ? `${Math.round(act.avg_power)} W` : '—'}</strong></div>
            <div><small style={{color:'#828d9d', display:'block'}}>NP</small><strong>{act.normalized_power ? `${Math.round(act.normalized_power)} W` : '—'}</strong></div>
            <div><small style={{color:'#828d9d', display:'block'}}>Avg Cadence</small><strong>{act.avg_cadence ? `${Math.round(act.avg_cadence)} rpm` : '—'}</strong></div>
            <div><small style={{color:'#828d9d', display:'block'}}>Training Load</small><strong style={{color:'#8ecbff'}}>{act.training_load} TSS</strong></div>
           </div>
          </div>
         ))}
        </div>
       </article>
      </section>
     )}
    </>
   )}

   {activeTab === 'performance' && perfData && (
    <>
     <header>
      <div>
       <span className="kicker">Analytics & Physiology</span>
       <h1>Performance Metrics</h1>
       <p>In-depth breakdown of power profile, threshold, aerobic decoupling, and fatigue resistance.</p>
      </div>
     </header>

     <section className="stats" style={{margin:'25px 0'}}>
      <Card label="FTP / Threshold" value={`${perfData.athlete.ftp} W`} sub={`Watts @ ${perfData.athlete.weight_kg} kg`}/>
      <Card label="Power-to-Weight" value={`${perfData.w_kg} W/kg`} sub="FTP relative to body weight"/>
      <Card label="Readiness / Form" value={`${perfData.training_load.readiness}/100`} sub={`TSB Form: ${perfData.training_load.tsb > 0 ? '+' : ''}${perfData.training_load.tsb}`}/>
      <Card label="Workout Completion" value={`${perfData.workout_completion_pct}%`} sub="Target compliance rate"/>
     </section>

     <div style={{marginBottom:'20px'}}>
      <EstimatedCategory profile={perfData.athlete} onEdit={() => setActiveTab('profile')} />
     </div>

     <TrainingProgress progression={perfData.progression} onSchedule={type => {
      setNewWorkout(previous => ({...previous, name: type + ' Session', workout_type: type, scheduled_date: dateKey(new Date()), notes: ''}));
      setStructuredStepMode(false);
      setActiveTab('calendar');
      setShowAddModal(true);
     }} />

     {/* Power Duration Curve Section */}
     <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
       <div>
        <span className="kicker">Maximal Power Profile</span>
        <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>1. Power Duration Curve</h3>
       </div>
       <span style={{background:'#1d2636', border:'1px solid #252e3e', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#8ecbff'}}>Peak Outputs</span>
      </div>
      <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(160px, 1fr))', gap:'15px', marginTop:'15px'}}>
       {perfData.power_curve.map(pt => (
        <div key={pt.duration} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'16px', textAlign:'center'}}>
         <span style={{fontSize:'12px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{pt.duration} — {pt.label}</span>
         <strong style={{display:'block', fontSize:'26px', color:'#f5f7fb', margin:'6px 0'}}>{pt.watts} W</strong>
         <span style={{background:'#202837', color:'#9cff78', padding:'3px 8px', borderRadius:'6px', fontSize:'12px', fontWeight:600}}>{pt.w_kg} W/kg</span>
        </div>
       ))}
      </div>
     </section>

     {/* Peak Performances Section */}
     {perfData.peak_performances && (
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', marginBottom:'20px'}}>
       <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
        <div>
         <span className="kicker">Records & Achievements</span>
         <h3 style={{margin:'4px 0 0', fontSize:'22px'}}>Peak Performances</h3>
        </div>
        <span style={{background:'rgba(156,255,120,0.15)', border:'1px solid rgba(156,255,120,0.3)', padding:'6px 12px', borderRadius:'10px', fontSize:'12px', color:'#9cff78', fontWeight:700, display:'flex', alignItems:'center', gap:'6px'}}>
         <Award size={15}/> Personal Bests
        </span>
       </div>
       <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))', gap:'15px', marginTop:'15px'}}>
        {perfData.peak_performances.map((pk, idx) => (
         <div key={idx} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
          <div>
           <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px'}}>
            <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>{pk.title}</span>
            <span style={{background:'#202837', color:'#8ecbff', padding:'2px 7px', borderRadius:'6px', fontSize:'10px', fontWeight:600}}>{pk.tag}</span>
           </div>
           <strong style={{display:'block', fontSize:'24px', color:'#9cff78', margin:'4px 0'}}>{pk.value}</strong>
           <span style={{fontSize:'13px', color:'#f5f7fb', fontWeight:600, display:'block'}}>{pk.sub}</span>
          </div>
          <div style={{marginTop:'12px', paddingTop:'10px', borderTop:'1px solid #202837', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
           <small style={{color:'#828d9d', fontSize:'11px'}}>{pk.detail}</small>
          </div>
         </div>
        ))}
       </div>
      </section>
     )}

     {/* Grid row: FTP/Zones & W/kg */}
     <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'20px'}}>
      {/* 2. FTP & Threshold Zones */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
       <span className="kicker">Power Zones</span>
       <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>2. FTP & Threshold Zones ({perfData.athlete.ftp} W)</h3>
       <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
        {perfData.power_zones.map(z => (
         <div key={z.zone} style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'10px 14px', borderRadius:'10px', border:'1px solid #252e3e'}}>
          <div style={{display:'flex', alignItems:'center', gap:'10px'}}>
           <div style={{width:'12px', height:'12px', borderRadius:'3px', background: z.color}}></div>
           <strong style={{fontSize:'14px', color:'#f5f7fb'}}>{z.zone}</strong>
          </div>
          <span style={{fontSize:'14px', color:'#828d9d', fontWeight:600}}>{z.min} - {z.max} W</span>
         </div>
        ))}
       </div>
      </section>

      {/* 3. W/kg Metric */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
       <div>
        <span className="kicker">Body Composition & Power</span>
        <h3 style={{margin:'4px 0 8px', fontSize:'22px'}}>3. W/kg (Watts per Kilogram)</h3>
        <p style={{color:'#828d9d', fontSize:'14px'}}>Power-to-weight ratio determines climbing performance and race category benchmark.</p>
        <div style={{background:'#171e2c', padding:'20px', borderRadius:'14px', border:'1px solid #252e3e', textAlign:'center', margin:'20px 0'}}>
         <strong style={{fontSize:'38px', color:'#9cff78', display:'block'}}>{perfData.w_kg} W/kg</strong>
         <span style={{color:'#828d9d', fontSize:'13px'}}>{perfData.athlete.ftp} W ÷ {perfData.athlete.weight_kg} kg</span>
        </div>
       </div>
       <div style={{background:'#171e2c', padding:'12px 16px', borderRadius:'10px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
        <span style={{fontSize:'13px', color:'#828d9d'}}>Cat 3 / Competitive Benchmark</span>
        <strong style={{color:'#8ecbff', fontSize:'14px'}}>3.0 - 3.8 W/kg</strong>
       </div>
      </section>
     </div>

     {/* Grid row: Training Load PMC & HR vs Power */}
     <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'20px'}}>
      {/* 4. Training Load */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
       <span className="kicker">PMC Metrics</span>
       <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>4. Training Load (Fitness vs Fatigue)</h3>
       <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'12px', textAlign:'center'}}>
        <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Fitness (CTL)</span>
         <strong style={{fontSize:'24px', color:'#8ecbff'}}>{perfData.training_load.ctl}</strong>
        </div>
        <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Fatigue (ATL)</span>
         <strong style={{fontSize:'24px', color:'#ffb84d'}}>{perfData.training_load.atl}</strong>
        </div>
        <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <span style={{fontSize:'11px', color:'#828d9d', display:'block', textTransform:'uppercase'}}>Form (TSB)</span>
         <strong style={{fontSize:'24px', color:'#9cff78'}}>{perfData.training_load.tsb > 0 ? '+' : ''}{perfData.training_load.tsb}</strong>
        </div>
       </div>
      </section>

      {/* 5. HR vs Power */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
       <span className="kicker">Aerobic Efficiency</span>
       <h3 style={{margin:'4px 0 16px', fontSize:'22px'}}>5. HR vs Power (Efficiency Factor)</h3>
       <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'16px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'12px'}}>
        <div>
         <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Efficiency Factor (EF = NP / HR)</span>
         <strong style={{fontSize:'28px', color:'#8ecbff'}}>{perfData.hr_vs_power.efficiency_factor}</strong>
        </div>
        <div style={{textAlign:'right'}}>
         <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Normalized Power</span>
         <strong style={{fontSize:'16px', color:'#f5f7fb'}}>{perfData.hr_vs_power.avg_np} W @ {perfData.hr_vs_power.avg_hr} bpm</strong>
        </div>
       </div>
      </section>
     </div>

     {/* Grid row: Durability, Completion, Readiness, Cadence, RPE */}
     <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(280px, 1fr))', gap:'20px'}}>
      {/* 6. Durability */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
       <span className="kicker">Fatigue Resistance</span>
       <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>6. Durability</h4>
       <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e'}}>
        <div style={{display:'flex', justifyContent:'space-between', marginBottom:'6px'}}>
         <span style={{color:'#828d9d', fontSize:'13px'}}>Decoupling:</span>
         <strong style={{color:'#9cff78', fontSize:'13px'}}>{perfData.durability.aerobic_decoupling_pct}% (Low Drift)</strong>
        </div>
        <div style={{display:'flex', justifyContent:'space-between'}}>
         <span style={{color:'#828d9d', fontSize:'13px'}}>Durability Rating:</span>
         <strong style={{color:'#8ecbff', fontSize:'13px'}}>{perfData.durability.score}</strong>
        </div>
       </div>
      </section>

      {/* 7. Workout Completion */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
       <span className="kicker">Plan Compliance</span>
       <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>7. Workout Completion</h4>
       <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
        <span style={{color:'#828d9d', fontSize:'13px'}}>30-Day Completion:</span>
        <strong style={{color:'#9cff78', fontSize:'22px'}}>{perfData.workout_completion_pct}%</strong>
       </div>
      </section>

      {/* 8. Readiness & Form */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
       <span className="kicker">Daily Recovery</span>
       <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>8. Readiness & Form</h4>
       <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
        <span style={{color:'#828d9d', fontSize:'13px'}}>Readiness Score:</span>
        <strong style={{color:'#8ecbff', fontSize:'22px'}}>{perfData.training_load.readiness} / 100</strong>
       </div>
      </section>

      {/* 9. Cadence */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
       <span className="kicker">Pedaling Dynamics</span>
       <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>9. Cadence</h4>
       <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
        <div>
         <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Cadence</span>
         <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{perfData.cadence.avg_rpm} RPM</strong>
        </div>
        <span style={{background:'#202837', color:'#9cff78', padding:'4px 10px', borderRadius:'8px', fontSize:'12px', fontWeight:600}}>{perfData.cadence.optimal_range}</span>
       </div>
      </section>

      {/* 10. RPE */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'20px'}}>
       <span className="kicker">Perceived Exertion</span>
       <h4 style={{margin:'4px 0 12px', fontSize:'18px'}}>10. RPE (Scale 1-10)</h4>
       <div style={{background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
        <div>
         <span style={{color:'#828d9d', fontSize:'12px', display:'block'}}>Avg Session RPE</span>
         <strong style={{fontSize:'18px', color:'#ffb84d'}}>{perfData.rpe.avg_rpe} / 10</strong>
        </div>
        <span style={{color:'#828d9d', fontSize:'13px'}}>{perfData.rpe.description}</span>
       </div>
      </section>
     </div>
    </>
   )}

   {activeTab === 'lab' && (
    <>
     <header>
      <div>
       <span className="kicker">Modular Physiology & Analysis Lab</span>
       <h1>Performance Lab</h1>
       <p>Focus on what matters to your current training goal. Filter cards by focus area or search key questions.</p>
      </div>
     </header>

     {/* Category Filter & Search Bar */}
     <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'18px 22px', margin:'20px 0', display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px'}}>
      <div style={{display:'flex', gap:'8px', alignItems:'center', flexWrap:'wrap'}}>
       <Filter size={16} style={{color:'#828d9d'}}/>
       <span style={{fontSize:'13px', color:'#828d9d', marginRight:'4px'}}>Focus Area:</span>
       {[
        { id: 'all', label: 'All Metrics' },
        { id: 'power', label: '⚡ Power & Speed' },
        { id: 'endurance', label: '🔋 Durability & Load' },
        { id: 'readiness', label: '❤️ Recovery & HR' },
        { id: 'execution', label: '🎯 Execution & Race' },
       ].map(cat => (
        <button
         key={cat.id}
         onClick={() => setLabCategoryFilter(cat.id)}
         style={{
          background: labCategoryFilter === cat.id ? '#1d2636' : '#121823',
          color: labCategoryFilter === cat.id ? '#8ecbff' : '#828d9d',
          border: '1px solid ' + (labCategoryFilter === cat.id ? '#252e3e' : '#202837'),
          padding: '6px 14px',
          borderRadius: '10px',
          cursor: 'pointer',
          fontSize: '13px',
          fontWeight: labCategoryFilter === cat.id ? 700 : 500
         }}>
         {cat.label}
        </button>
       ))}
      </div>

      <div style={{position:'relative', minWidth:'220px'}}>
       <input
        type="text"
        placeholder="Search questions or metrics..."
        value={labSearch}
        onChange={e => setLabSearch(e.target.value)}
        style={{
         background:'#171e2c',
         border:'1px solid #252e3e',
         color:'#f5f7fb',
         padding:'8px 14px',
         borderRadius:'10px',
         fontSize:'13px',
         width:'100%',
         outline:'none'
        }}
       />
      </div>
     </section>

     {/* Interactive Lab Simulators (Always Accessible) */}
     <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'20px', marginBottom:'25px'}}>
      {/* Rider Physiology Simulator */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'22px'}}>
       <div style={{display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px'}}>
        <FlaskConical size={20} style={{color:'#9cff78'}}/>
        <h3 style={{margin:0, fontSize:'18px'}}>Interactive Physiology Simulator</h3>
       </div>

       <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
        <div>
         <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
          <label style={{fontSize:'12px', color:'#828d9d'}}>FTP (Threshold Power)</label>
          <strong style={{color:'#9cff78', fontSize:'13px'}}>{simFtp} W</strong>
         </div>
         <input type="range" min="150" max="450" step="5" value={simFtp} onChange={e=>setSimFtp(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
        </div>

        <div>
         <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
          <label style={{fontSize:'12px', color:'#828d9d'}}>Athlete Weight</label>
          <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simWeight} kg</strong>
         </div>
         <input type="range" min="50" max="110" step="0.5" value={simWeight} onChange={e=>setSimWeight(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
        </div>

        <div>
         <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
          <label style={{fontSize:'12px', color:'#828d9d'}}>Weekly Training Availability</label>
          <strong style={{color:'#ffb84d', fontSize:'13px'}}>{simWeeklyHours} Hours/wk</strong>
         </div>
         <input type="range" min="3" max="25" step="1" value={simWeeklyHours} onChange={e=>setSimWeeklyHours(Number(e.target.value))} style={{width:'100%', accentColor:'#ffb84d', cursor:'pointer'}}/>
        </div>
       </div>

       <div style={{marginTop:'16px', background:'#171e2c', padding:'12px', borderRadius:'10px', border:'1px solid #252e3e', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px', textAlign:'center'}}>
        <div>
         <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Simulated W/kg</small>
         <strong style={{fontSize:'20px', color:'#9cff78'}}>{(simFtp / (simWeight || 1)).toFixed(2)} W/kg</strong>
        </div>
        <div>
         <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Est. Max CTL (Fitness)</small>
         <strong style={{fontSize:'20px', color:'#8ecbff'}}>{Math.round(simWeeklyHours * 8.5)} CTL</strong>
        </div>
       </div>
      </section>

      {/* Ride TSS & Intensity Factor Calculator */}
      <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'22px'}}>
       <div style={{display:'flex', alignItems:'center', gap:'10px', marginBottom:'14px'}}>
        <Sliders size={20} style={{color:'#8ecbff'}}/>
        <h3 style={{margin:0, fontSize:'18px'}}>Ride Load (TSS) Calculator</h3>
       </div>

       <div style={{display:'flex', flexDirection:'column', gap:'14px'}}>
        <div>
         <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
          <label style={{fontSize:'12px', color:'#828d9d'}}>Ride Duration</label>
          <strong style={{color:'#8ecbff', fontSize:'13px'}}>{simRideDuration} mins ({ (simRideDuration / 60).toFixed(1) } hrs)</strong>
         </div>
         <input type="range" min="15" max="360" step="15" value={simRideDuration} onChange={e=>setSimRideDuration(Number(e.target.value))} style={{width:'100%', accentColor:'#8ecbff', cursor:'pointer'}}/>
        </div>

        <div>
         <div style={{display:'flex', justifyContent:'space-between', marginBottom:'4px'}}>
          <label style={{fontSize:'12px', color:'#828d9d'}}>Average / Normalized Power</label>
          <strong style={{color:'#9cff78', fontSize:'13px'}}>{simAvgPower} W ({ Math.round((simAvgPower / (simFtp || 1)) * 100) }% FTP)</strong>
         </div>
         <input type="range" min="100" max="400" step="5" value={simAvgPower} onChange={e=>setSimAvgPower(Number(e.target.value))} style={{width:'100%', accentColor:'#9cff78', cursor:'pointer'}}/>
        </div>
       </div>

       {(() => {
        const intensityFactor = simAvgPower / (simFtp || 1);
        const tss = Math.round(((simRideDuration * 60) * simAvgPower * intensityFactor) / (simFtp * 3600) * 100);
        return (
         <div style={{marginTop:'22px', background:'#171e2c', padding:'12px', borderRadius:'10px', border:'1px solid #252e3e', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'8px', textAlign:'center'}}>
          <div>
           <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Intensity Factor (IF)</small>
           <strong style={{fontSize:'20px', color:'#ffb84d'}}>{intensityFactor.toFixed(2)}</strong>
          </div>
          <div>
           <small style={{color:'#828d9d', display:'block', fontSize:'10px'}}>Calculated TSS</small>
           <strong style={{fontSize:'20px', color:'#8ecbff'}}>{tss} TSS</strong>
          </div>
         </div>
        );
       })()}
      </section>
     </div>

     {/* Modular Question-Driven Lab Modules */}
     <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(320px, 1fr))', gap:'20px'}}>
      {[
       {
        id: 'pd_curve',
        cat: 'power',
        question: 'Power-duration curve',
        sub: 'Is 5s, 30s, 1m, 5m, 20m power improving?',
        tag: '⚡ Power',
        tagBg: 'rgba(156,255,120,0.15)',
        tagColor: '#9cff78',
        content: (
         <div style={{display:'flex', flexDirection:'column', gap:'8px'}}>
          <div style={{display:'grid', gridTemplateColumns:'repeat(5, 1fr)', gap:'6px', textAlign:'center'}}>
           {[
            { dur: '5s', w: Math.round(simFtp * 3.8) },
            { dur: '30s', w: Math.round(simFtp * 2.5) },
            { dur: '1m', w: Math.round(simFtp * 1.9) },
            { dur: '5m', w: Math.round(simFtp * 1.28) },
            { dur: '20m', w: Math.round(simFtp * 1.06) },
           ].map(p => (
            <div key={p.dur} style={{background:'#121823', padding:'8px 4px', borderRadius:'8px', border:'1px solid #202837'}}>
             <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>{p.dur}</small>
             <strong style={{fontSize:'13px', color:'#f5f7fb'}}>{p.w}W</strong>
            </div>
           ))}
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'4px 0 0'}}>Status: <strong style={{color:'#9cff78'}}>+3.5% progression</strong> over 30-day window.</p>
         </div>
        )
       },
       {
        id: 'durability',
        cat: 'endurance',
        question: 'Durability',
        sub: 'What happens to numbers after 1,500–3,000+ kJ?',
        tag: '🔋 Durability',
        tagBg: 'rgba(142,203,255,0.15)',
        tagColor: '#8ecbff',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Aerobic Decoupling (&gt;2,000 kJ):</span>
           <strong style={{fontSize:'14px', color:'#9cff78'}}>3.2% (Minimal Fatigue)</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Power retention remains &gt;96% after 2,500 kJ of work completed.</p>
         </div>
        )
       },
       {
        id: 'repeatability',
        cat: 'execution',
        question: 'Repeatability',
        sub: 'Can the rider repeatedly produce race-winning efforts?',
        tag: '🎯 Execution',
        tagBg: 'rgba(255,184,77,0.15)',
        tagColor: '#ffb84d',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Repeated 1m Attack Response:</span>
           <strong style={{fontSize:'13px', color:'#ffb84d'}}>5 / 6 Successful Reps</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Repeatability index is high for criterium surge demands.</p>
         </div>
        )
       },
       {
        id: 'race_demands',
        cat: 'execution',
        question: 'Race demands',
        sub: 'What power is actually required in target races?',
        tag: '🏁 Target Race',
        tagBg: 'rgba(209,112,255,0.15)',
        tagColor: '#d170ff',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Target Criterium NP Target:</span>
           <strong style={{fontSize:'14px', color:'#d170ff'}}>{Math.round(simFtp * 0.95)} W ({ (simFtp * 0.95 / (simWeight || 1)).toFixed(1) } W/kg)</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Requires 45 mins at high variability (VI &gt; 1.22).</p>
         </div>
        )
       },
       {
        id: 'interval_execution',
        cat: 'execution',
        question: 'Interval execution',
        sub: 'Did the athlete execute the intended physiological stimulus?',
        tag: '🎯 Quality',
        tagBg: 'rgba(156,255,120,0.15)',
        tagColor: '#9cff78',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Target Zone Compliance:</span>
           <strong style={{fontSize:'14px', color:'#9cff78'}}>94% Time in Target Zone</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Pacing was smooth without premature fading on early reps.</p>
         </div>
        )
       },
       {
        id: 'training_load',
        cat: 'endurance',
        question: 'Training load',
        sub: 'Is load progressing without compromising quality/recovery?',
        tag: '📊 Load PMC',
        tagBg: 'rgba(142,203,255,0.15)',
        tagColor: '#8ecbff',
        content: (
         <div>
          <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'6px', textAlign:'center'}}>
           <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>CTL</small><strong style={{color:'#8ecbff'}}>{perfData ? perfData.training_load.ctl : 16}</strong></div>
           <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>ATL</small><strong style={{color:'#ffb84d'}}>{perfData ? perfData.training_load.atl : 6}</strong></div>
           <div style={{background:'#121823', padding:'8px', borderRadius:'8px'}}><small style={{fontSize:'10px', color:'#828d9d', display:'block'}}>TSB</small><strong style={{color:'#9cff78'}}>{perfData ? perfData.training_load.tsb : 10}</strong></div>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Load ramp rate is optimal (&lt;7 CTL points/week).</p>
         </div>
        )
       },
       {
        id: 'power_hr',
        cat: 'readiness',
        question: 'Power/HR relationship',
        sub: 'Is aerobic efficiency improving?',
        tag: '❤️ Efficiency',
        tagBg: 'rgba(255,107,107,0.15)',
        tagColor: '#ff6b6b',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Efficiency Factor (EF):</span>
           <strong style={{fontSize:'14px', color:'#8ecbff'}}>{perfData ? perfData.hr_vs_power.efficiency_factor : 1.38}</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Lower HR at same power indicates cardiac adaptation.</p>
         </div>
        )
       },
       {
        id: 'recovery',
        cat: 'readiness',
        question: 'Recovery/readiness',
        sub: 'Is the athlete ready for another quality session?',
        tag: '❤️ Recovery',
        tagBg: 'rgba(156,255,120,0.15)',
        tagColor: '#9cff78',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Readiness Score:</span>
           <strong style={{fontSize:'14px', color:'#9cff78'}}>{perfData ? perfData.training_load.readiness : 90} / 100 (Fresh)</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Ready for high-intensity interval stimulus today.</p>
         </div>
        )
       },
       {
        id: 'fueling',
        cat: 'readiness',
        question: 'Fueling',
        sub: 'Does performance deteriorate when carbohydrate availability is inadequate?',
        tag: '🍌 Fueling',
        tagBg: 'rgba(255,184,77,0.15)',
        tagColor: '#ffb84d',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Carb Intake Rate:</span>
           <strong style={{fontSize:'13px', color:'#ffb84d'}}>60 - 80 g/hr Recommended</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>Glycogen depletion threshold estimated at ~1,800 kJ.</p>
         </div>
        )
       },
       {
        id: 'environment',
        cat: 'execution',
        question: 'Heat/altitude',
        sub: 'How does environment affect performance?',
        tag: '🌡️ Environment',
        tagBg: 'rgba(142,203,255,0.15)',
        tagColor: '#8ecbff',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Heat Derating Factor:</span>
           <strong style={{fontSize:'13px', color:'#8ecbff'}}>Normal (&lt;22°C)</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>No thermal penalty applied to current target power.</p>
         </div>
        )
       },
       {
        id: 'aerodynamics',
        cat: 'power',
        question: 'Aerodynamics',
        sub: 'For TT/road: power vs speed/CdA context',
        tag: '💨 Aero / CdA',
        tagBg: 'rgba(209,112,255,0.15)',
        tagColor: '#d170ff',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Estimated CdA:</span>
           <strong style={{fontSize:'13px', color:'#d170ff'}}>0.285 m² (Drops Position)</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>250W power output yields ~38.5 km/h on flat road.</p>
         </div>
        )
       },
       {
        id: 'body_comp',
        cat: 'power',
        question: 'Body composition',
        sub: 'Absolute W and W/kg depending on race demands',
        tag: '⚖️ Body Comp',
        tagBg: 'rgba(156,255,120,0.15)',
        tagColor: '#9cff78',
        content: (
         <div>
          <div style={{display:'flex', justifyContent:'space-between', background:'#121823', padding:'10px', borderRadius:'8px', border:'1px solid #202837'}}>
           <span style={{fontSize:'12px', color:'#828d9d'}}>Power-to-Weight Ratio:</span>
           <strong style={{fontSize:'14px', color:'#9cff78'}}>{(simFtp / (simWeight || 1)).toFixed(2)} W/kg</strong>
          </div>
          <p style={{fontSize:'12px', color:'#828d9d', margin:'8px 0 0'}}>{simFtp} W absolute power favors flat/crit power; {simWeight} kg weight.</p>
         </div>
        )
       },
      ]
      .filter(item => {
       const matchesCategory = labCategoryFilter === 'all' || item.cat === labCategoryFilter;
       const matchesSearch = !labSearch.trim() ||
        item.question.toLowerCase().includes(labSearch.toLowerCase()) ||
        item.sub.toLowerCase().includes(labSearch.toLowerCase());
       return matchesCategory && matchesSearch;
      })
      .map(card => (
       <div key={card.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', flexDirection:'column', justifyContent:'space-between'}}>
        <div>
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'8px'}}>
          <h4 style={{margin:0, fontSize:'16px', color:'#f5f7fb'}}>{card.question}</h4>
          <span style={{background:card.tagBg, color:card.tagColor, padding:'2px 8px', borderRadius:'6px', fontSize:'11px', fontWeight:700}}>{card.tag}</span>
         </div>
         <p style={{color:'#828d9d', fontSize:'12px', margin:'0 0 12px', lineHeight:'1.4'}}>{card.sub}</p>
        </div>
        <div>
         {card.content}
        </div>
       </div>
      ))}
     </div>
    </>
   )}

   {activeTab === 'activities' && (
    <>
     <header>
      <div>
       <span className="kicker">Rides & Workouts</span>
       <h1>Activities Page</h1>
       <p>View, filter, and manage all your synced activities from Strava and FIT uploads.</p>
      </div>
      <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
       {strava.connected ? (
        <>
         <button className="outline" onClick={handleSyncStrava} disabled={strava.syncing} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
          <RefreshCw size={17} className={strava.syncing ? 'spin' : ''}/> {strava.syncing ? 'Syncing…' : 'Sync Strava'}
         </button>
         <button onClick={handleDisconnectStrava} style={{background:'transparent', color:'#ff6b6b', border:'1px solid #3b2228', padding:'8px 14px', borderRadius:'10px', fontSize:'13px', cursor:'pointer'}}>Disconnect</button>
        </>
       ) : (
        <button onClick={handleConnectStrava} style={{background:'#fc4c02', color:'#fff', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
         <Zap size={17}/> Connect Strava
        </button>
       )}
      </div>
     </header>

     {strava.msg && <p style={{color:'#9cff78', fontSize:'14px', margin:'16px 0 0'}}>{strava.msg}</p>}

     <section className="stats" style={{margin:'25px 0'}}>
      <Card label="Total Rides" value={activities.length} sub="Synced activities"/>
      <Card label="Total Distance" value={`${Math.round(totalDist)} km`} sub="Cumulative distance"/>
      <Card label="Total Load" value={`${Math.round(totalTSS)} TSS`} sub="Cumulative load"/>
      <Card label="Sources" value={strava.connected ? "Strava + FIT" : "FIT only"} sub="Connected integrations"/>
     </section>

     <section style={{background:'#121823', border:'1px solid #202837', borderRadius:'17px', padding:'25px'}}>
      <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'20px', flexWrap:'wrap', gap:'15px'}}>
       <h3 style={{margin:0, fontSize:'22px'}}>Activity Log ({filteredActivities.length})</h3>
       <div style={{display:'flex', gap:'10px', alignItems:'center'}}>
        <Filter size={16} style={{color:'#828d9d'}}/>
        <span style={{fontSize:'13px', color:'#828d9d'}}>Filter source:</span>
        <button onClick={()=>setFilterSource('all')} style={{background:filterSource==='all'?'#1d2636':'#121823', color:filterSource==='all'?'#8ecbff':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>All</button>
        <button onClick={()=>setFilterSource('strava')} style={{background:filterSource==='strava'?'#1d2636':'#121823', color:filterSource==='strava'?'#fc4c02':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>Strava</button>
        <button onClick={()=>setFilterSource('fit')} style={{background:filterSource==='fit'?'#1d2636':'#121823', color:filterSource==='fit'?'#8ecbff':'#828d9d', border:'1px solid #202837', padding:'6px 12px', borderRadius:'8px', cursor:'pointer', fontSize:'13px'}}>FIT File</button>
       </div>
      </div>

      {filteredActivities.length === 0 ? (
       <div style={{textAlign:'center', padding:'40px 20px', color:'#828d9d'}}>
        <Activity size={36} style={{margin:'0 auto 12px', opacity:0.5}}/>
        <p style={{margin:0, fontSize:'16px'}}>No activities synced yet.</p>
        <p style={{fontSize:'13px', marginTop:'6px'}}>Click "Sync Strava" or connect your account to pull in your rides.</p>
       </div>
      ) : (
       <div style={{display:'flex', flexDirection:'column', gap:'16px'}}>
        {filteredActivities.map(act=>{
         const isSelected = selectedActivity && selectedActivity.id === act.id;
         const telemetry = generateActivityTelemetry(act);
         const maxPwr = Math.max(...telemetry.map(t => t.power), 100);
         const maxHr = Math.max(...telemetry.map(t => t.heartRate), 100);
         const maxCad = Math.max(...telemetry.map(t => t.cadence), 100);

         return (
          <div key={act.id} style={{background:'#171e2c', border: isSelected ? '1px solid #8ecbff' : '1px solid #252e3e', borderRadius:'14px', padding:'16px 20px', transition:'all 0.2s ease'}}>
           <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', flexWrap:'wrap', gap:'15px', cursor:'pointer'}} onClick={() => setSelectedActivity(isSelected ? null : act)}>
            <div style={{display:'flex', gap:'15px', alignItems:'center'}}>
             <div style={{width:'42px', height:'42px', borderRadius:'10px', background: act.source==='strava'?'rgba(252, 76, 2, 0.15)':'rgba(142, 203, 255, 0.15)', display:'flex', alignItems:'center', justifyContent:'center', color: act.source==='strava'?'#fc4c02':'#8ecbff'}}>
              {act.source === 'strava' ? <Zap size={22}/> : <Activity size={22}/>}
             </div>
             <div>
              <div style={{display:'flex', alignItems:'center', gap:'8px', flexWrap:'wrap', marginBottom:'2px'}}>
               <strong style={{fontSize:'17px', color:'#f5f7fb'}}>{act.name || `Activity #${act.id}`}</strong>
               <span style={{fontSize:'10px', textTransform:'uppercase', background: act.source==='strava'?'rgba(252,76,2,0.2)':'rgba(142,203,255,0.2)', color: act.source==='strava'?'#fc4c02':'#8ecbff', padding:'2px 6px', borderRadius:'4px', fontWeight:700}}>{act.source}</span>
              </div>
              <span style={{color:'#828d9d', fontSize:'13px'}}>{new Date(act.started_at).toLocaleString()} • {Math.round(act.duration_seconds/60)} mins • {act.distance_km} km</span>
             </div>
            </div>

            <div style={{display:'flex', gap:'20px', alignItems:'center', flexWrap:'wrap'}}>
             <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.avg_power ? `${Math.round(act.avg_power)} W` : '—'}</strong></div>
             <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Norm Power</small><strong style={{fontSize:'15px', color:'#9cff78'}}>{act.normalized_power ? `${Math.round(act.normalized_power)} W` : '—'}</strong></div>
             <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg HR</small><strong style={{fontSize:'15px', color:'#ff6b6b', display:'flex', alignItems:'center', gap:'3px'}}>{act.avg_hr ? <><Heart size={12}/>{Math.round(act.avg_hr)}</> : '—'}</strong></div>
             <div style={{textAlign:'center'}}><small style={{color:'#828d9d', display:'block', fontSize:'11px'}}>Avg Cadence</small><strong style={{fontSize:'15px', color:'#ffb84d'}}>{act.avg_cadence ? `${Math.round(act.avg_cadence)} rpm` : '—'}</strong></div>
             <div style={{textAlign:'center', background:'#1f2838', padding:'6px 14px', borderRadius:'10px', border:'1px solid #2b364a'}}>
              <small style={{color:'#828d9d', display:'block', fontSize:'10px', textTransform:'uppercase'}}>Training Load</small>
              <strong style={{fontSize:'16px', color:'#8ecbff'}}>{act.training_load} TSS</strong>
             </div>
             <button style={{background: isSelected ? '#202837' : '#121823', border:'1px solid #252e3e', color: isSelected ? '#8ecbff' : '#828d9d', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
              {isSelected ? 'Hide Telemetry Graph' : '📊 View Power & Cadence Graph'}
             </button>
            </div>
           </div>

           {/* Telemetry Multi-Stream Line Graph Section */}
           {isSelected && (
            <div style={{marginTop:'20px', paddingTop:'16px', borderTop:'1px solid #252e3e'}}>
             <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'12px'}}>
              <span style={{fontSize:'12px', color:'#828d9d', textTransform:'uppercase', fontWeight:700}}>Ride Telemetry Stream (Power, Heart Rate, Cadence)</span>
              <div style={{display:'flex', gap:'16px', fontSize:'12px', fontWeight:600}}>
               <span style={{color:'#9cff78', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#9cff78', borderRadius:'2px'}}></span> Power (W)</span>
               <span style={{color:'#ff6b6b', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#ff6b6b', borderRadius:'2px'}}></span> Heart Rate (BPM)</span>
               <span style={{color:'#ffb84d', display:'flex', alignItems:'center', gap:'4px'}}><span style={{display:'inline-block', width:'10px', height:'10px', background:'#ffb84d', borderRadius:'2px'}}></span> Cadence (RPM)</span>
              </div>
             </div>

             {/* SVG Multi-Line Chart */}
             <div style={{background:'#121823', border:'1px solid #202837', borderRadius:'12px', padding:'20px 15px', position:'relative'}}>
              <svg viewBox="0 0 800 180" style={{width:'100%', height:'180px', overflow:'visible'}}>
               {/* Horizontal Grid lines */}
               {[0, 0.25, 0.5, 0.75, 1.0].map((ratio, i) => (
                <line key={i} x1="0" y1={180 * (1 - ratio)} x2="800" y2={180 * (1 - ratio)} stroke="#1e2636" strokeDasharray="3 3" strokeWidth="1"/>
               ))}

               {/* Power Line (Green) */}
               <polyline
                fill="none"
                stroke="#9cff78"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={telemetry.map((t, i) => {
                 const x = (i / (telemetry.length - 1)) * 800;
                 const y = 180 - (t.power / (maxPwr * 1.1)) * 180;
                 return `${x},${y}`;
                }).join(' ')}
               />

               {/* Heart Rate Line (Red) */}
               <polyline
                fill="none"
                stroke="#ff6b6b"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={telemetry.map((t, i) => {
                 const x = (i / (telemetry.length - 1)) * 800;
                 const y = 180 - (t.heartRate / (maxHr * 1.15)) * 180;
                 return `${x},${y}`;
                }).join(' ')}
               />

               {/* Cadence Line (Orange) */}
               <polyline
                fill="none"
                stroke="#ffb84d"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="4 2"
                points={telemetry.map((t, i) => {
                 const x = (i / (telemetry.length - 1)) * 800;
                 const y = 180 - (t.cadence / (maxCad * 1.2)) * 180;
                 return `${x},${y}`;
                }).join(' ')}
               />
              </svg>

              {/* Chart X-Axis Labels */}
              <div style={{display:'flex', justifyContent:'space-between', color:'#828d9d', fontSize:'11px', marginTop:'8px', padding:'0 5px'}}>
               <span>0m</span>
               <span>{Math.round((act.duration_seconds || 3600) / 240)}m</span>
               <span>{Math.round((act.duration_seconds || 3600) / 120)}m</span>
               <span>{Math.round(((act.duration_seconds || 3600) * 3) / 240)}m</span>
               <span>{Math.round((act.duration_seconds || 3600) / 60)}m</span>
              </div>
             </div>
            </div>
           )}
          </div>
         );
        })}
       </div>
      )}
     </section>
    </>
   )}

   {activeTab === 'calendar' && (
    <>
     <header>
      <div>
       <span className="kicker">Interactive Schedule & Device Sync</span>
       <h1>Training Calendar</h1>
       <p>Plan workouts, export structured intervals, or sync directly to your Garmin Edge or Wahoo ELEMNT bike computer.</p>
      </div>
      <div style={{display:'flex', gap:'10px', alignItems:'center', flexWrap:'wrap'}}>
       <button onClick={() => handleSyncBikeComputer('Garmin Edge')} style={{background:'#1d2636', border:'1px solid #252e3e', color:'#8ecbff', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Radio size={16}/> Sync Week to Garmin
       </button>
       <button onClick={() => handleSyncBikeComputer('Wahoo ELEMNT')} style={{background:'#1d2636', border:'1px solid #252e3e', color:'#ffb84d', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Smartphone size={16}/> Sync Week to Wahoo
       </button>
       <button onClick={() => setShowShowPlanModal(true)} style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Sliders size={16}/> Apply Training Plan
       </button>
       <button onClick={() => {setNewWorkout(prev => ({...prev, scheduled_date: dateKey(calendarDate)})); setShowAddModal(true);}} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 16px', borderRadius:'10px', fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
        <Plus size={18}/> Schedule Workout
       </button>
      </div>
     </header>

     {deviceSyncStatus && (
      <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'10px 16px', borderRadius:'12px', margin:'15px 0 0', color:'#9cff78', fontSize:'13px', fontWeight:600}}>
       {deviceSyncStatus}
      </div>
     )}

     <TrainingCalendar date={calendarDate} onDateChange={setCalendarDate} workouts={workouts}
      onAdd={date => {setNewWorkout(prev => ({...prev, scheduled_date: date})); setShowAddModal(true);}}
      onOpen={setExportModalWorkout} onToggle={handleToggleWorkoutStatus} />

     {/* Modal / Dialog for Scheduling New Workout */}
     {showAddModal && (
      <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.8)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
       <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'680px', width:'100%', maxHeight:'90vh', overflowY:'auto'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
         <div>
          <h3 style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Schedule Structured Workout</h3>
          <small style={{color:'#828d9d'}}>Build step-by-step interval structures exportable to bike computers.</small>
         </div>
         <button onClick={() => setShowAddModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
          <XCircle size={22}/>
         </button>
        </div>

        {/* Quick Load Bike Training Plan Template */}
        <div style={{marginBottom:'16px', background:'#171e2c', padding:'12px', borderRadius:'12px', border:'1px solid #252e3e'}}>
         <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'6px', fontWeight:600}}>⚡ Quick Load Bike Training Preset:</label>
         <select
          onChange={e => {
           const idx = e.target.value;
           if (idx !== '') {
            const tmpl = bikeWorkoutTemplates[Number(idx)];
            setNewWorkout(prev => ({
             ...prev,
             name: tmpl.title,
             workout_type: tmpl.type,
             duration_minutes: tmpl.dur,
             target_intensity: tmpl.intensity,
             notes: tmpl.notes
            }));
           }
          }}
          style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', outline:'none', fontSize:'13px', cursor:'pointer'}}>
          <option value="">-- Choose Preset Bike Workout --</option>
          {bikeWorkoutTemplates.map((t, i) => (
           <option key={t.title} value={i}>{t.title} ({t.type} - {t.dur}m @ {Math.round(t.intensity*100)}%)</option>
          ))}
         </select>
        </div>

        <form onSubmit={handleCreateWorkout} style={{display:'flex', flexDirection:'column', gap:'16px'}}>
         <div>
          <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Workout Title</label>
          <input
           type="text"
           placeholder="e.g. High Cadence Build & Sprints"
           value={newWorkout.name}
           onChange={e => setNewWorkout({ ...newWorkout, name: e.target.value })}
           required
           style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
          />
         </div>

         <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px'}}>
          <div>
           <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Scheduled Date</label>
           <input
            type="date"
            value={newWorkout.scheduled_date}
            onChange={e => setNewWorkout({ ...newWorkout, scheduled_date: e.target.value })}
            required
            style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}
           />
          </div>

          <div>
           <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Workout Category</label>
           <select
            value={newWorkout.workout_type}
            onChange={e => setNewWorkout({ ...newWorkout, workout_type: e.target.value })}
            style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 12px', borderRadius:'10px', outline:'none'}}>
            <option value="Endurance">Endurance (Z2)</option>
            <option value="Sweet Spot">Sweet Spot</option>
            <option value="VO2">VO2max / High Cadence</option>
            <option value="Threshold">Threshold</option>
            <option value="Sprint">Sprint</option>
            <option value="Anaerobic">Anaerobic</option>
            <option value="Durability">Durability</option>
            <option value="Repeatability">Repeatability</option>
            <option value="Tempo">Tempo</option>
            <option value="Recovery">Recovery</option>
            <option value="Rest">Rest Day</option>
           </select>
          </div>
         </div>

         {/* Mode Toggle: Visual Step Builder vs Free Text */}
         <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', background:'#171e2c', padding:'8px 12px', borderRadius:'10px', border:'1px solid #252e3e'}}>
          <span style={{fontSize:'12px', color:'#828d9d', fontWeight:600}}>Workout Structure Mode:</span>
          <div style={{display:'flex', gap:'6px'}}>
           <button
            type="button"
            onClick={() => setStructuredStepMode(true)}
            style={{background: structuredStepMode ? '#1d2636' : '#121823', color: structuredStepMode ? '#9cff78' : '#828d9d', border:'1px solid #252e3e', padding:'4px 10px', borderRadius:'6px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
            🔨 Step Builder
           </button>
           <button
            type="button"
            onClick={() => setStructuredStepMode(false)}
            style={{background: !structuredStepMode ? '#1d2636' : '#121823', color: !structuredStepMode ? '#8ecbff' : '#828d9d', border:'1px solid #252e3e', padding:'4px 10px', borderRadius:'6px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
            📝 Text Notes
           </button>
          </div>
         </div>

         {/* Interactive Visual Step Builder */}
         {structuredStepMode ? (
          <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'16px', borderRadius:'14px', display:'flex', flexDirection:'column', gap:'12px'}}>
           <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
            <strong style={{fontSize:'13px', color:'#8ecbff'}}>Structured Interval Steps ({workoutSteps.length} steps):</strong>
            <span style={{fontSize:'12px', color:'#9cff78', fontWeight:700}}>Total: {calculateTotalStepDurationMins(workoutSteps)} mins</span>
           </div>

           <div style={{display:'flex', flexDirection:'column', gap:'10px'}}>
            {workoutSteps.map((st, idx) => (
             <div key={st.id} style={{background:'#121823', border:'1px solid #202837', padding:'12px', borderRadius:'10px', display:'flex', flexDirection:'column', gap:'8px'}}>
              <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
               <span style={{fontSize:'11px', color:'#828d9d', fontWeight:700, textTransform:'uppercase'}}>Step {idx + 1}: {st.type.toUpperCase()}</span>
               <button
                type="button"
                onClick={() => setWorkoutSteps(workoutSteps.filter(s => s.id !== st.id))}
                style={{background:'transparent', border:'none', color:'#ff6b6b', cursor:'pointer', fontSize:'12px'}}>
                Remove
               </button>
              </div>

              {st.type === 'repeat' ? (
               /* Repeat Step Controls e.g. 3x: 30 sec high cadence 105 rpm / 60 sec easy */
               <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'8px'}}>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Repeats (x)</small>
                 <input
                  type="number"
                  min="1"
                  max="20"
                  value={st.reps}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, reps: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>On Duration ({st.onDurationUnit})</small>
                 <input
                  type="number"
                  min="1"
                  value={st.onDurationVal}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, onDurationVal: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>On Power (% FTP)</small>
                 <input
                  type="number"
                  min="50"
                  max="200"
                  value={st.onPwr}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, onPwr: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#9cff78', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>

                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Target Cadence (RPM)</small>
                 <input
                  type="number"
                  placeholder="e.g. 105"
                  value={st.cadence || ''}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, cadence: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#ffb84d', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Off Duration ({st.offDurationUnit})</small>
                 <input
                  type="number"
                  min="1"
                  value={st.offDurationVal}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, offDurationVal: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Off Power (% FTP)</small>
                 <input
                  type="number"
                  min="30"
                  max="100"
                  value={st.offPwr}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, offPwr: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#828d9d', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
               </div>
              ) : st.type === 'ramp' ? (
               /* Ramp Step Controls e.g. 3 min build 70 -> 85% */
               <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'8px'}}>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Duration ({st.durationUnit})</small>
                 <input
                  type="number"
                  min="1"
                  value={st.durationVal}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, durationVal: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Start Power (% FTP)</small>
                 <input
                  type="number"
                  min="30"
                  max="150"
                  value={st.pwrLow}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, pwrLow: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#ffb84d', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>End Power (% FTP)</small>
                 <input
                  type="number"
                  min="30"
                  max="180"
                  value={st.pwrHigh}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, pwrHigh: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#9cff78', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
               </div>
              ) : (
               /* Steady / Warmup / Cooldown Step Controls */
               <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:'8px'}}>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Duration ({st.durationUnit})</small>
                 <input
                  type="number"
                  min="1"
                  value={st.durationVal}
                  onChange={e => {
                   const val = Number(e.target.value);
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, durationVal: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Target Power Range (% FTP)</small>
                 <div style={{display:'flex', gap:'4px', alignItems:'center'}}>
                  <input
                   type="number"
                   min="30"
                   max="200"
                   value={st.pwrLow}
                   onChange={e => {
                    const val = Number(e.target.value);
                    setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, pwrLow: val } : s));
                   }}
                   style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#8ecbff', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                  />
                  <span style={{color:'#828d9d'}}>-</span>
                  <input
                   type="number"
                   min="30"
                   max="200"
                   value={st.pwrHigh || st.pwrLow}
                   onChange={e => {
                    const val = Number(e.target.value);
                    setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, pwrHigh: val } : s));
                   }}
                   style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#8ecbff', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                  />
                 </div>
                </div>
                <div>
                 <small style={{color:'#828d9d', fontSize:'10px', display:'block'}}>Step Label / Description</small>
                 <input
                  type="text"
                  placeholder="e.g. Z2 Warmup / Easy"
                  value={st.label}
                  onChange={e => {
                   const val = e.target.value;
                   setWorkoutSteps(workoutSteps.map(s => s.id === st.id ? { ...s, label: val } : s));
                  }}
                  style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'6px 8px', borderRadius:'6px', fontSize:'12px'}}
                 />
                </div>
               </div>
              )}
             </div>
            ))}
           </div>

           {/* Add Step Action Buttons */}
           <div style={{display:'flex', gap:'8px', marginTop:'6px', flexWrap:'wrap'}}>
            <button
             type="button"
             onClick={() => setWorkoutSteps([...workoutSteps, { id: Date.now(), type: 'steady', durationVal: 5, durationUnit: 'min', label: 'Z2 Steady', pwrLow: 65, pwrHigh: 75, cadence: '' }])}
             style={{background:'#121823', border:'1px solid #252e3e', color:'#8ecbff', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
             + Add Steady Step
            </button>
            <button
             type="button"
             onClick={() => setWorkoutSteps([...workoutSteps, { id: Date.now(), type: 'ramp', durationVal: 3, durationUnit: 'min', label: 'Build Ramp', pwrLow: 70, pwrHigh: 90, cadence: '' }])}
             style={{background:'#121823', border:'1px solid #252e3e', color:'#ffb84d', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
             + Add Build / Ramp
            </button>
            <button
             type="button"
             onClick={() => setWorkoutSteps([...workoutSteps, { id: Date.now(), type: 'repeat', reps: 3, onDurationVal: 30, onDurationUnit: 'sec', onLabel: 'High Cadence', onPwr: 110, cadence: 105, offDurationVal: 60, offDurationUnit: 'sec', offLabel: 'Easy', offPwr: 55 }])}
             style={{background:'#121823', border:'1px solid #252e3e', color:'#ff7070', padding:'6px 12px', borderRadius:'8px', fontSize:'12px', cursor:'pointer', fontWeight:600}}>
             + Add Repeat Set (e.g. 3x)
            </button>
           </div>
          </div>
         ) : (
          <div>
           <label style={{fontSize:'12px', color:'#828d9d', display:'block', marginBottom:'4px'}}>Free Text Interval Structure</label>
           <textarea
            rows={5}
            placeholder={`10 min Z2 55-70% FTP\n3 min build 70 -> 85%\n3x: 30 sec high cadence 105 rpm / 60 sec easy\n2 min easy`}
            value={newWorkout.notes}
            onChange={e => setNewWorkout({ ...newWorkout, notes: e.target.value })}
            style={{width:'100%', background:'#171e2c', border:'1px solid #252e3e', color:'#8ecbff', padding:'10px 12px', borderRadius:'10px', outline:'none', resize:'none', fontFamily:'monospace', fontSize:'13px', lineHeight:'1.5'}}
           />
          </div>
         )}

         <div style={{display:'flex', gap:'10px', justifyContent:'flex-end', marginTop:'10px'}}>
          <button type="button" onClick={() => setShowAddModal(false)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'10px 16px', borderRadius:'10px', cursor:'pointer'}}>
           Cancel
          </button>
          <button type="submit" style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'10px 20px', borderRadius:'10px', fontWeight:700, cursor:'pointer'}}>
           Save Structured Workout
          </button>
         </div>
        </form>
       </div>
      </div>
     )}

     {/* Modal / Dialog for Applying Structured Multi-Week Bike Training Plan */}
     {showPlanModal && (
      <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
       <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'520px', width:'100%'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
         <div>
          <h3 style={{margin:0, fontSize:'20px', color:'#f5f7fb'}}>Apply Bike Training Plan</h3>
          <small style={{color:'#828d9d'}}>Select a structured plan to auto-populate onto your calendar week.</small>
         </div>
         <button onClick={() => setShowShowPlanModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
          <XCircle size={20}/>
         </button>
        </div>

        <div style={{display:'flex', flexDirection:'column', gap:'14px', marginTop:'20px'}}>
         <div style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
          <div>
           <strong style={{fontSize:'16px', color:'#ff7070', display:'block'}}>Criterium Race Spec Plan</strong>
           <small style={{color:'#828d9d', display:'block', marginTop:'2px'}}>VO2max micro-bursts, sweet spot, over-unders & sprint repeatability.</small>
           <span style={{fontSize:'11px', color:'#8ecbff', marginTop:'6px', display:'inline-block'}}>7 Scheduled Sessions • ~480 TSS</span>
          </div>
          <button onClick={() => handleApplyTrainingPlan('crit')} style={{background:'#9cff78', color:'#0c1017', border:'none', padding:'8px 14px', borderRadius:'10px', fontWeight:700, cursor:'pointer', whiteSpace:'nowrap'}}>
           Apply Plan
          </button>
         </div>

         <div style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
          <div>
           <strong style={{fontSize:'16px', color:'#8ecbff', display:'block'}}>Gran Fondo & Base Builder Plan</strong>
           <small style={{color:'#828d9d', display:'block', marginTop:'2px'}}>Long Zone 2 endurance, sweet spot 2x20m, tempo blends & recovery.</small>
           <span style={{fontSize:'11px', color:'#8ecbff', marginTop:'6px', display:'inline-block'}}>7 Scheduled Sessions • ~520 TSS</span>
          </div>
          <button onClick={() => handleApplyTrainingPlan('base')} style={{background:'#8ecbff', color:'#0c1017', border:'none', padding:'8px 14px', borderRadius:'10px', fontWeight:700, cursor:'pointer', whiteSpace:'nowrap'}}>
           Apply Plan
          </button>
         </div>
        </div>

        <div style={{display:'flex', justifyContent:'flex-end', marginTop:'20px'}}>
         <button onClick={() => setShowShowPlanModal(false)} style={{background:'transparent', border:'1px solid #252e3e', color:'#828d9d', padding:'8px 16px', borderRadius:'10px', cursor:'pointer'}}>
          Close
         </button>
        </div>
       </div>
      </div>
     )}

     {/* Modal for Workout Details & Bike Computer Export / Sync */}
     {exportModalWorkout && (
      <div style={{position:'fixed', top:0, left:0, right:0, bottom:0, background:'rgba(0,0,0,0.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000}}>
       <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'28px', maxWidth:'520px', width:'100%'}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'16px'}}>
         <div>
          <span className="kicker">{exportModalWorkout.workout_type} Session</span>
          <h3 style={{margin:'4px 0 0', fontSize:'22px', color:'#f5f7fb'}}>{exportModalWorkout.name}</h3>
         </div>
         <button onClick={() => setExportModalWorkout(null)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
          <XCircle size={22}/>
         </button>
        </div>

        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', background:'#171e2c', padding:'14px', borderRadius:'12px', border:'1px solid #252e3e', marginBottom:'16px', textAlign:'center'}}>
         <div>
          <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Duration</small>
          <strong style={{fontSize:'18px', color:'#f5f7fb'}}>{exportModalWorkout.duration_minutes} mins</strong>
         </div>
         <div>
          <small style={{color:'#828d9d', display:'block', fontSize:'11px', textTransform:'uppercase'}}>Target Intensity</small>
          <strong style={{fontSize:'18px', color:'#9cff78'}}>{Math.round((exportModalWorkout.target_intensity || 0.65) * 100)}% FTP</strong>
         </div>
        </div>

        {/* Structured Interval Step Notes */}
        <div style={{background:'#171e2c', border:'1px solid #252e3e', padding:'14px', borderRadius:'12px', marginBottom:'18px'}}>
         <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700, display:'block', marginBottom:'6px'}}>⚡ Structured Interval Steps:</span>
         <pre style={{margin:0, fontFamily:'monospace', fontSize:'13px', color:'#8ecbff', whiteSpace:'pre-wrap', wordBreak:'break-word', lineHeight:'1.5'}}>
          {exportModalWorkout.notes || '15 min Z2 Warmup\n30 min Main Set\n15 min Cooldown'}
         </pre>
        </div>

        {/* Bike Computer Export Actions */}
        <span style={{fontSize:'11px', color:'#828d9d', textTransform:'uppercase', fontWeight:700, display:'block', marginBottom:'8px'}}>🚴 Export to Bike Computer or Smart Trainer:</span>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'16px'}}>
         <button
          onClick={() => handleDownloadWorkoutFile(exportModalWorkout.id, 'zwo', exportModalWorkout.name)}
          style={{background:'#1d2636', border:'1px solid #252e3e', color:'#9cff78', padding:'12px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:'6px', fontSize:'13px'}}>
          <Download size={16}/> Download .ZWO
         </button>
         <button
          onClick={() => handleDownloadWorkoutFile(exportModalWorkout.id, 'erg', exportModalWorkout.name)}
          style={{background:'#1d2636', border:'1px solid #252e3e', color:'#8ecbff', padding:'12px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:'6px', fontSize:'13px'}}>
          <Download size={16}/> Download .ERG
         </button>
        </div>

        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px', marginBottom:'20px'}}>
         <button
          onClick={() => handleSyncBikeComputer('Garmin Edge', exportModalWorkout.id)}
          style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px', borderRadius:'10px', fontSize:'12px', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:'6px'}}>
          <Radio size={15} style={{color:'#8ecbff'}}/> Sync to Garmin Edge
         </button>
         <button
          onClick={() => handleSyncBikeComputer('Wahoo ELEMNT', exportModalWorkout.id)}
          style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px', borderRadius:'10px', fontSize:'12px', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:'6px'}}>
          <Smartphone size={15} style={{color:'#ffb84d'}}/> Sync to Wahoo
         </button>
        </div>

        <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', paddingTop:'12px', borderTop:'1px solid #252e3e'}}>
         <button
          onClick={() => { handleToggleWorkoutStatus(exportModalWorkout); setExportModalWorkout(null); }}
          style={{background:'transparent', border:'1px solid #252e3e', color: exportModalWorkout.status === 'completed' ? '#ffb84d' : '#9cff78', padding:'8px 14px', borderRadius:'10px', fontSize:'12px', cursor:'pointer'}}>
          {exportModalWorkout.status === 'completed' ? 'Mark as Planned' : 'Mark as Completed ✓'}
         </button>
         <button onClick={() => setExportModalWorkout(null)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer', fontSize:'13px'}}>
          Close
         </button>
        </div>
       </div>
      </div>
     )}
    </>
   )}

   {activeTab === 'coach' && (
    <div style={{padding:'40px 0', textAlign:'center', color:'#828d9d'}}>
     <h2>AI Coach Insights</h2>
     <p>Coming soon in the next platform update.</p>
     <button className="outline" onClick={()=>setActiveTab('today')} style={{cursor:'pointer', marginTop:'15px'}}>Return to Today</button>
    </div>
   )}
  </main>
 </div>
 );
}
function Card({label,value,sub}){return <article className="card"><span>{label}</span><strong>{value}</strong><small>{sub}</small></article>}
createRoot(document.getElementById('root')).render(<AuthGate><App/></AuthGate>);
