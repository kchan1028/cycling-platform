import {DEVICES_OFFERED} from '../features';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
 addPacingWorkout, getRaceCourse, getRacePacing, removeRaceCourse, saveCourseAssumptions, uploadRaceCourse,
 type RaceCourse, type RacePacing as Pacing,
} from '../api/racePacing';
import {elapsedTime} from '../utils/rideFormat';
import {raceTypeLabel, type RaceType} from '../utils/raceTypes';
import BikeComputerPanel from './BikeComputerPanel';

const box = {background:'#171e2c', border:'1px solid #252e3e', borderRadius:'12px', padding:'14px'};
const input = {background:'#0c1017', border:'1px solid #252e3e', color:'#f5f7fb', borderRadius:'8px', padding:'6px 8px', width:'80px'};
const km = (metres: number) => (metres / 1000).toFixed(1);

const MISSING: Record<string, string> = {
 no_cp_fit: 'Pacing needs your critical power and W′: they’re fitted to your best efforts in the last 90 days, and there aren’t enough hard efforts yet.',
 no_weight: 'Pacing needs a confirmed weight for race day: confirm your weight in My profile.',
};

// A race's course (from a GPX file) and a pacing plan from the rider's own CP and W′: a target
// power, expected speed and time for each section, and the W′ left at its end. The rider and their
// coach can upload the course and change the assumptions; every input is shown with the plan.
export default function RacePacing({eventId, raceType = ''}: {eventId: number; raceType?: RaceType | ''}) {
 const heading = raceType ? `Race pacing · ${raceTypeLabel(raceType)}` : 'Race pacing';
 const [course, setCourse] = useState<RaceCourse | null>();
 const [pacing, setPacing] = useState<Pacing | null>(null);
 // Kept apart from an empty course: a failed request never hides a loaded course or offers to replace it.
 const [loadError, setLoadError] = useState('');
 const [pacingError, setPacingError] = useState('');
 // The course API answers only the rider and their active coach, the same people who may change it,
 // so a refused request (404) hides the panel; whoever can read the course may edit it.
 const [hidden, setHidden] = useState(false);
 // Each reload is numbered; an answer from an earlier one (say, a slow plan request for a course
 // since replaced) is dropped, so it can't bring back targets for the wrong course.
 const latest = useRef(0);
 const [form, setForm] = useState({cda: '', crr: '', bike_kg: ''});
 const [status, setStatus] = useState('');
 const [busy, setBusy] = useState(false);
 // Bumped after each add or update of the calendar workout, so the device panel reloads its status.
 const [workoutVersion, setWorkoutVersion] = useState(0);

 // True when the course loaded; false when it didn't (the old plan is cleared, the error shown).
 const refresh = useCallback(async () => {
  const request = ++latest.current;
  let loaded: RaceCourse | null;
  try {
   loaded = await getRaceCourse(eventId);
  } catch (error) {
   if (request !== latest.current) return false;
   if (error.status === 404) setHidden(true);
   else setLoadError(`Couldn’t load the course: ${error.message}`);
   setPacing(null);
   return false;
  }
  if (request !== latest.current) return false;
  setLoadError('');
  setCourse(loaded);
  if (loaded) setForm({cda: String(loaded.cda), crr: String(loaded.crr), bike_kg: String(loaded.bike_kg)});
  // The old plan goes as soon as its inputs may have changed, so it never sits beside a new course.
  setPacing(null);
  setPacingError('');
  if (!loaded) return true;
  try {
   const plan = await getRacePacing(eventId);
   if (request === latest.current) setPacing(plan);
  } catch (error) {
   if (request === latest.current) setPacingError(`Couldn’t work out the pacing plan: ${error.message}`);
  }
  return true;
 }, [eventId]);

 useEffect(() => { void refresh(); }, [refresh]);

 async function act(work: () => Promise<unknown>, done: string) {
  setBusy(true);
  setStatus('');
  try {
   await work();
   // A save that worked but couldn't be reloaded says so, rather than reporting success beside old data.
   setStatus(await refresh() ? done : 'Saved, but the panel couldn’t reload it. Close and reopen the race.');
  } catch (error) {
   setStatus(error.message);
  } finally {
   setBusy(false);
  }
 }

 if (hidden) return null;
 if (course === undefined) {
  return loadError ? <section style={{...box, marginTop:'12px'}}><h4 style={{margin:'0 0 8px'}}>{heading}</h4>
   <p role="alert" style={{fontSize:'13px'}}>{loadError}</p></section> : null;
 }
 const values = {cda: Number(form.cda), crr: Number(form.crr), bike_kg: Number(form.bike_kg)};
 const valid = values.cda >= 0.15 && values.cda <= 0.6 && values.crr >= 0.002 && values.crr <= 0.015
  && values.bike_kg >= 4 && values.bike_kg <= 30;

 return <section style={{...box, marginTop:'12px'}} aria-labelledby={`race-pacing-${eventId}`}>
  <h4 id={`race-pacing-${eventId}`} style={{margin:'0 0 8px'}}>{heading}</h4>
  <label style={{display:'block', fontSize:'13px', marginBottom:'8px'}}>
   {course ? 'Replace the course (GPX)' : 'Course file (GPX)'}
   <input type="file" accept=".gpx" disabled={busy} style={{display:'block', marginTop:'4px'}}
    onChange={event => {
     const file = event.target.files?.[0];
     event.target.value = '';
     if (file) void act(() => uploadRaceCourse(eventId, file), 'Course saved.');
    }}/>
  </label>
  {course && <>
   <p style={{margin:'0 0 8px', fontSize:'13px'}}>
    {course.name || 'Course'}: {km(course.distance_m)} km, {Math.round(course.climbing_m)} m of climbing.{' '}
    <button type="button" className="outline" disabled={busy}
     onClick={() => void act(() => removeRaceCourse(eventId), 'Course removed.')}>Remove course</button>
   </p>
   <form onSubmit={event => { event.preventDefault(); if (valid) void act(() => saveCourseAssumptions(eventId, values), 'Assumptions saved.'); }}
    style={{display:'flex', flexWrap:'wrap', gap:'10px', alignItems:'end', marginBottom:'10px', fontSize:'13px'}}>
    {/* Locked while a save or reload is under way, so the reload can't overwrite an edit begun meanwhile. */}
    <fieldset disabled={busy} style={{display:'contents', border:0, margin:0, padding:0}}>
    <label>Drag area, CdA (m²)<br/><input style={input} inputMode="decimal" value={form.cda} onChange={e => setForm({...form, cda: e.target.value})}/></label>
    <label>Rolling resistance, Crr<br/><input style={input} inputMode="decimal" value={form.crr} onChange={e => setForm({...form, crr: e.target.value})}/></label>
    <label>Bike and kit (kg)<br/><input style={input} inputMode="decimal" value={form.bike_kg} onChange={e => setForm({...form, bike_kg: e.target.value})}/></label>
    <button type="submit" disabled={busy || !valid}>Save assumptions</button>
    </fieldset>
    {!valid && <span role="alert">CdA 0.15–0.6, Crr 0.002–0.015, bike and kit 4–30 kg.</span>}
   </form>
  </>}
  {pacing && pacing.status !== 'paced' && pacing.status !== 'no_course' && <p style={{fontSize:'13px'}}>{MISSING[pacing.status]}</p>}
  {pacing?.status === 'paced' && <PacingPlan pacing={pacing}/>}
  {pacing?.status === 'paced' && pacing.can_add_workout && <div style={{marginTop:'10px', fontSize:'13px'}}>
   <p style={{margin:'0 0 6px'}}>
    {pacing.workout_id
     ? 'The plan is on your calendar on race day. Update it after changing the course or assumptions.'
     : `Add the plan to your calendar on race day: one step per stretch of the course, by distance, with its power target, ready to ${DEVICES_OFFERED && `send to ${DEVICES_OFFERED} or `}download as a FIT file.`}
    {' '}<button type="button" className="outline" disabled={busy}
     onClick={() => void act(async () => { await addPacingWorkout(eventId); setWorkoutVersion(version => version + 1); },
      pacing.workout_id ? 'Calendar workout updated.' : 'Added to your calendar.')}>
     {pacing.workout_id ? 'Update calendar workout' : 'Add to my calendar'}</button>
   </p>
   <p>{course?.has_review_route === false
    ? 'Re-upload the GPX before race day to compare your ride with the saved course.'
    : 'After the race, match your recorded ride to this workout to review pacing by course section.'}</p>
   {pacing.workout_id && <BikeComputerPanel key={`${pacing.workout_id}-${workoutVersion}`} workoutId={pacing.workout_id}/>}
  </div>}
  {pacingError && <p role="alert" style={{fontSize:'13px'}}>{pacingError}</p>}
  {loadError && <p role="alert" style={{fontSize:'13px'}}>{loadError}</p>}
  <p aria-live="polite" style={{margin:'6px 0 0', fontSize:'13px', color:'#9eacbd'}}>{status}</p>
 </section>;
}

function PacingPlan({pacing}: {pacing: Extract<Pacing, {status: 'paced'}>}) {
 const {inputs} = pacing;
 return <>
  <p style={{margin:'0 0 8px'}}>
   <strong>About {elapsedTime(pacing.time_s)} at an average of {pacing.average_w} W.</strong>{' '}
   W′ is lowest at {pacing.lowest_w_prime_kj} kJ, above the {pacing.reserve_kj} kJ kept for the finale.
  </p>
  <div style={{overflowX:'auto'}}>
   <table style={{width:'100%', borderCollapse:'collapse', fontSize:'13px'}}>
    <caption style={{textAlign:'left', color:'#9eacbd', marginBottom:'4px'}}>Target for each section of the course</caption>
    <thead><tr>
     {['From–to (km)', 'Gradient', 'Target', 'Speed', 'Time', 'W′ left'].map(label =>
      <th key={label} scope="col" style={{textAlign: label.startsWith('From') ? 'left' : 'right', padding:'4px'}}>{label}</th>)}
    </tr></thead>
    <tbody>
     {pacing.sections.map(section => <tr key={section.start_m} style={{borderTop:'1px solid #252e3e'}}>
      <th scope="row" style={{textAlign:'left', padding:'4px', fontWeight:400}}>{km(section.start_m)}–{km(section.end_m)}</th>
      <td style={{textAlign:'right', padding:'4px'}}>{section.grade_pct}%</td>
      <td style={{textAlign:'right', padding:'4px'}}><strong>{section.target_w} W</strong></td>
      <td style={{textAlign:'right', padding:'4px'}}>{section.speed_kmh} km/h</td>
      <td style={{textAlign:'right', padding:'4px'}}>{elapsedTime(section.time_s)}</td>
      <td style={{textAlign:'right', padding:'4px'}}>{section.w_prime_kj} kJ</td>
     </tr>)}
    </tbody>
   </table>
  </div>
  <p style={{fontSize:'12px', color:'#9eacbd', margin:'8px 0 0'}}>
   From your critical power of {inputs.cp_w} W and W′ of {inputs.w_prime_kj} kJ (fitted to your best efforts in the last 90 days),
   {' '}{inputs.rider_kg} kg on race day plus {inputs.bike_kg} kg of bike and kit, CdA {inputs.cda} m² and Crr {inputs.crr}.
   Two parts are rules of thumb, not fitted to you: climbs get about 3.5% more power per 1% of gradient (descents
   steeper than 3% get 45%), and the average is held to a share of CP that falls as the race gets longer.
  </p>
 </>;
}
