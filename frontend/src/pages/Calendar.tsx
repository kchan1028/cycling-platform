import type {Workout, WorkoutStep, WorkoutTemplate, WorkoutTemplateGroup} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Download, Plus, Radio, Sliders, Smartphone, Trash2, XCircle} from 'lucide-react';
import TrainingCalendar from '../sections/TrainingCalendar';
import {dateKey, weekDays} from '../utils/calendarDates';
import {apiFetch, API_BASE} from '../api';

export interface NewWorkoutDraft {
 name: string;
 scheduled_date: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes: string;
}

export default function CalendarPage({
 athleteId, calendarDate, setCalendarDate, workouts, setWorkouts, deviceSyncStatus, setDeviceSyncStatus,
 newWorkout, setNewWorkout, structuredStepMode, setStructuredStepMode, showAddModal, setShowAddModal,
 loadWorkouts, loadDashboard, loadPerformance,
}: {
 athleteId: number;
 calendarDate: Date;
 setCalendarDate: (date: Date) => void;
 workouts: Workout[];
 setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>;
 deviceSyncStatus: string;
 setDeviceSyncStatus: (status: string) => void;
 newWorkout: NewWorkoutDraft;
 setNewWorkout: React.Dispatch<React.SetStateAction<NewWorkoutDraft>>;
 structuredStepMode: boolean;
 setStructuredStepMode: (mode: boolean) => void;
 showAddModal: boolean;
 setShowAddModal: (show: boolean) => void;
 loadWorkouts: () => void;
 loadDashboard: () => void;
 loadPerformance: () => void;
}) {
 const [workoutTemplates, setWorkoutTemplates] = useState<WorkoutTemplate[]>([]);
 const [templateGroups, setTemplateGroups] = useState<WorkoutTemplateGroup[]>([]);
 const [showPlanModal, setShowPlanModal] = useState(false);
 const [exportModalWorkout, setExportModalWorkout] = useState<Workout | null>(null);
 const [confirmDeleteWorkout, setConfirmDeleteWorkout] = useState<Workout | null>(null);
 const [workoutSteps, setWorkoutSteps] = useState<WorkoutStep[]>([
  { id: 1, type: 'steady', durationVal: 10, durationUnit: 'min', label: 'Z2 Warmup', pwrLow: 55, pwrHigh: 70, cadence: '' },
  { id: 2, type: 'ramp', durationVal: 3, durationUnit: 'min', label: 'Ramp Build', pwrLow: 70, pwrHigh: 85, cadence: '' },
  { id: 3, type: 'repeat', reps: 3, onDurationVal: 30, onDurationUnit: 'sec', onLabel: 'High Cadence', onPwr: 110, cadence: 105, offDurationVal: 60, offDurationUnit: 'sec', offLabel: 'Easy Recover', offPwr: 55 },
  { id: 4, type: 'steady', durationVal: 2, durationUnit: 'min', label: 'Easy Cooldown', pwrLow: 50, pwrHigh: 55, cadence: '' }
 ]);

 useEffect(() => {
  apiFetch(API_BASE + '/workout-templates/')
   .then(r => r.json())
   .then(setWorkoutTemplates)
   .catch(() => setWorkoutTemplates([]));

  apiFetch(API_BASE + '/workout-template-groups/')
   .then(r => r.json())
   .then(setTemplateGroups)
   .catch(() => setTemplateGroups([]));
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

 const handleDeleteWorkout = async (workout) => {
  try {
   await apiFetch(API_BASE + '/workouts/' + workout.id + '/', {method: 'DELETE'});
   setWorkouts(previous => previous.filter(item => item.id !== workout.id));
   setExportModalWorkout(null);
   loadDashboard();
   loadPerformance();
   setDeviceSyncStatus('Workout removed from your calendar.');
  } catch (error) {
   setDeviceSyncStatus('Unable to delete workout: ' + error.message);
  }
 };

 const handleApplyTrainingPlan = (planKey) => {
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
     notes: item.notes
    })
   });
  });

  Promise.all(promises).then(() => {
   loadWorkouts();
   loadDashboard();
   setShowPlanModal(false);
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

 return (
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
     <button onClick={() => setShowPlanModal(true)} style={{background:'#171e2c', border:'1px solid #252e3e', color:'#f5f7fb', padding:'10px 14px', borderRadius:'10px', fontWeight:600, cursor:'pointer', display:'flex', alignItems:'center', gap:'6px'}}>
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
          const tmpl = workoutTemplates[Number(idx)];
          setNewWorkout(prev => ({
           ...prev,
           name: tmpl.title,
           workout_type: tmpl.workout_type,
           duration_minutes: tmpl.duration_minutes,
           target_intensity: tmpl.target_intensity,
           notes: tmpl.notes
          }));
          if (tmpl.steps && tmpl.steps.length > 0) {
           setWorkoutSteps(tmpl.steps);
           setStructuredStepMode(true);
          }
         }
        }}
        style={{width:'100%', background:'#121823', border:'1px solid #252e3e', color:'#8ecbff', padding:'8px 10px', borderRadius:'8px', outline:'none', fontSize:'13px', cursor:'pointer'}}>
        <option value="">-- Choose Preset Bike Workout --</option>
        {workoutTemplates.map((t, i) => (
         <option key={t.id} value={i}>{t.title} ({t.workout_type} - {t.duration_minutes}m @ {Math.round(t.target_intensity*100)}%)</option>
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
       <button onClick={() => setShowPlanModal(false)} style={{background:'transparent', border:'none', color:'#828d9d', cursor:'pointer'}}>
        <XCircle size={20}/>
       </button>
      </div>

      <div style={{display:'flex', flexDirection:'column', gap:'14px', marginTop:'20px'}}>
       {templateGroups.map((group, i) => {
        const accent = i % 2 === 0 ? '#ff7070' : '#8ecbff';
        const sessionCount = group.items.filter(item => item.duration_minutes > 0).length;
        const estimatedTss = Math.round(group.items.reduce((sum, item) => sum + (item.duration_minutes / 60) * (item.target_intensity ** 2) * 100, 0));
        return (
         <div key={group.id} style={{background:'#171e2c', border:'1px solid #252e3e', borderRadius:'14px', padding:'18px', display:'flex', justifyContent:'space-between', alignItems:'center'}}>
          <div>
           <strong style={{fontSize:'16px', color:accent, display:'block'}}>{group.name}</strong>
           <small style={{color:'#828d9d', display:'block', marginTop:'2px'}}>{group.description}</small>
           <span style={{fontSize:'11px', color:'#8ecbff', marginTop:'6px', display:'inline-block'}}>{sessionCount} Scheduled Sessions • ~{estimatedTss} TSS</span>
          </div>
          <button onClick={() => handleApplyTrainingPlan(group.key)} style={{background:accent, color:'#0c1017', border:'none', padding:'8px 14px', borderRadius:'10px', fontWeight:700, cursor:'pointer', whiteSpace:'nowrap'}}>
           Apply Plan
          </button>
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
     <div style={{background:'#121823', border:'1px solid #252e3e', borderRadius:'18px', padding:'26px', maxWidth:'420px', width:'100%'}}>
      <div style={{display:'flex', alignItems:'flex-start', gap:'12px', marginBottom:'18px'}}>
       <Trash2 size={20} style={{color:'#ff7070', flexShrink:0, marginTop:'2px'}}/>
       <div>
        <h3 style={{margin:0, fontSize:'18px', color:'#f5f7fb'}}>Delete this workout?</h3>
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
