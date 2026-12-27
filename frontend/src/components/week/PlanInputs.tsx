import {formatDay} from '../../utils/calendarDates';
import BusyButton from '../BusyButton';
import type {DayKind, PlanFocus, PlanPreferences, TrainingWeekResponse} from '../../types/types';
import React, {useState} from 'react';
import {DAY_KINDS, MAX_DAY_HOURS, MIN_DAY_HOURS, dayHours, ftpChange, ftpFallbackNote, ftpFromTest, ftpInUseNote, planPreferences, raceNote, savedDays, startingPoint, weeksToRace} from './weekFormat';

const weekdays = (days: unknown) => Array.isArray(days) ? days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const FOCUS: {value: PlanFocus; label: string; hint: string}[] = [
 {value: 'auto', label: 'Let my data decide', hint: 'Based on your recent rides and race date'},
 {value: 'easy', label: 'Easy week', hint: 'Less riding, no hard sessions'},
 {value: 'maintain', label: 'Hold fitness', hint: 'About the same as recently'},
 {value: 'build', label: 'Build fitness', hint: 'A little more than recently'},
];
const STRENGTH = [
 {value: 0, label: 'None'},
 {value: 1, label: '1 session (maintenance)'},
 {value: 2, label: '2 sessions (full block)'},
];

// Asks for this week's inputs before generating or rebuilding it. Each
// answer maps to one plan preference; the backend keeps its safety rules
// (a needed recovery week or race week still comes first).
export default function PlanInputs({data, busy, onSubmit, onCancel}: {
 data: TrainingWeekResponse; busy: boolean;
 onSubmit: (preferences: PlanPreferences, raceDate?: string, ftp?: number | null) => void; onCancel: () => void;
}) {
 const previous = data.preferences || {};
 const [focus, setFocus] = useState<PlanFocus>(previous.focus || 'auto');
 const [hours, setHours] = useState(previous.hours ? String(previous.hours) : '');
 // Saved days as weekday numbers only (older saves could hold true/false).
 const [restDays, setRestDays] = useState<number[]>(weekdays(previous.rest_days));
 const [longDay, setLongDay] = useState(previous.long_day != null ? String(previous.long_day) : '');
 // Each weekday's hours (empty: no limit) and kind, kept on the profile like the days you can't ride.
 const [hoursByDay, setHoursByDay] = useState<string[]>(
  savedDays(previous.day_hours, null, v => v === null || typeof v === 'number').map(v => v === null ? '' : String(v)));
 const [kinds, setKinds] = useState<DayKind[]>(savedDays(previous.day_kinds, 'either', v => DAY_KINDS.includes(v)));
 // A day the rider can't ride has its field disabled, so a bad value left there doesn't block the form (it's sent as no limit).
 const byDay = dayHours(hoursByDay.map((text, day) => restDays.includes(day) && dayHours([text]) === 'invalid' ? '' : text));
 const dayHoursInvalid = byDay === 'invalid';
 const saved = previous.strength_per_week || 0;
 const [strength, setStrength] = useState(saved);
 // One week only: a rebuild of this week keeps it, a new week starts without it.
 const [ftpTest, setFtpTest] = useState(Boolean(previous.ftp_test));
 // Keep a saved count set elsewhere (up to 4) selectable rather than silently lowering it.
 const strengthOptions = saved > 2 ? [...STRENGTH, {value: saved, label: `${saved} sessions`}] : STRENGTH;
 const [raceDate, setRaceDate] = useState(data.race_date || '');
 const [loadedRace] = useState(raceDate);   // as the form opened, to tell an edit from a refresh
 const goal = data.goal_race;
 const note = raceNote(weeksToRace(data.week_start, goal ? goal.plan_date : raceDate), focus);
 const longBlocked = longDay !== '' && restDays.includes(Number(longDay));
 const [ftp, setFtp] = useState(data.ftp ? String(data.ftp) : '');
 const [testAverage, setTestAverage] = useState('');
 // As the form opened, so a refresh while it's open can't turn an untouched field into a change.
 const [loadedFtp] = useState(data.ftp ?? null);
 const ftpSend = ftpChange(ftp, loadedFtp);
 const ftpInvalid = ftpSend === 'invalid';
 // The FTP field as it was before a test average was typed, restored when the
 // average is cleared again (so a half-deleted average can't leave a stray FTP).
 const [ftpBeforeTest, setFtpBeforeTest] = useState<string | null>(null);
 // No recent rides: where the rider is starting from (kept on the profile).
 const asked = Boolean(data.needs_starting_point);
 const savedStart = previous.starting_point;
 const [longest, setLongest] = useState(savedStart ? String(savedStart.longest_minutes) : '');
 const [rides, setRides] = useState(savedStart ? String(savedStart.rides_per_week) : '');
 const [rideMinutes, setRideMinutes] = useState(savedStart ? String(savedStart.ride_minutes) : '');
 const start = startingPoint({longest, rides, minutes: rideMinutes});
 const startMissing = asked && start === null;
 const fillFromTest = (text: string) => {
  setTestAverage(text);
  if (text.trim() === '') {
   if (ftpBeforeTest !== null) setFtp(ftpBeforeTest);
   setFtpBeforeTest(null);
   return;
  }
  if (ftpBeforeTest === null) setFtpBeforeTest(ftp);
  const average = Number(text);
  if (average > 0) setFtp(String(ftpFromTest(average)));
 };
 // Riding days chosen earlier (not shown here) that are all blocked now: say
 // the plan will pick from the days left rather than change them silently.
 const earlierDays = weekdays(previous.ride_days);
 const earlierAllBlocked = earlierDays.length > 0 && earlierDays.every(day => restDays.includes(day));

 const toggleDay = (day: number) => setRestDays(days => days.includes(day) ? days.filter(d => d !== day) : [...days, day]);
 const submit = (event: React.FormEvent) => {
  event.preventDefault();
  if (longBlocked || ftpInvalid || startMissing || dayHoursInvalid) return;
  // Only an edited race date is sent, so an untouched field can't overwrite
  // a date changed elsewhere (the profile) since the form opened.
  const preferences = planPreferences(previous, {focus, hours, restDays, longDay, strength, ftpTest,
   dayHours: byDay as (number | null)[], dayKinds: kinds});
  onSubmit(asked ? {...preferences, starting_point: start} : preferences,
   !goal && raceDate !== loadedRace ? raceDate : undefined, ftpSend as number | null | undefined);
 };

 return (
  <form className="wk-box wk-inputs" onSubmit={submit} aria-labelledby="wk-inputs-title">
   <h2 id="wk-inputs-title">{data.week ? 'Rebuild this week' : 'Plan this week'}</h2>
   {data.week && <p>Generated sessions you edited or haven’t done yet are replaced. Completed ones and workouts you scheduled yourself stay.</p>}
   {/* Locked while building: edits made now wouldn't be part of the request. */}
   <fieldset className="wk-inputs-body" disabled={busy}>

   {asked && (
    <fieldset>
     <legend>Where are you starting from?</legend>
     <p className="wk-hint">You have no rides in the last 8 weeks, so the plan starts from what you can ride now. New to riding or coming back? Give your best guess.</p>
     <label className="wk-field">Longest ride you could do now, in minutes
      <input type="number" inputMode="numeric" min={30} max={600} step={1} required value={longest} onChange={e => setLongest(e.target.value)}/>
     </label>
     <label className="wk-field">Rides a week you plan to do
      <input type="number" inputMode="numeric" min={1} max={7} step={1} required value={rides} onChange={e => setRides(e.target.value)}/>
     </label>
     <label className="wk-field">How long most rides can be, in minutes
      <input type="number" inputMode="numeric" min={30} max={300} step={1} required value={rideMinutes} onChange={e => setRideMinutes(e.target.value)}/>
     </label>
     {startMissing && <small className="wk-warn" role="status">Answer all three (whole numbers) to plan the week.</small>}
    </fieldset>
   )}

   <fieldset>
    <legend>What do you want from this week?</legend>
    <div className="wk-choices">
     {FOCUS.map(option => (
      <label key={option.value} className="wk-choice">
       <input type="radio" name="focus" value={option.value} checked={focus === option.value} onChange={() => setFocus(option.value)}/>
       <span><strong>{option.label}</strong><small>{option.hint}</small></span>
      </label>
     ))}
    </div>
   </fieldset>

   <label className="wk-field">Hours you can ride this week
    <input type="number" inputMode="decimal" min={1} max={30} step="any" placeholder="No limit" value={hours} onChange={e => setHours(e.target.value)}/>
    <small>Caps the week. It never plans more than your recent riding supports.</small>
   </label>

   <fieldset>
    <legend>Days you can’t ride</legend>
    <p className="wk-hint">Remembered for next week. Change them any time.</p>
    <div className="wk-daypick">
     {DAYS.map((name, day) => (
      <button key={name} type="button" aria-pressed={restDays.includes(day)} onClick={() => toggleDay(day)}>{name}</button>
     ))}
    </div>
    {earlierAllBlocked && <p className="wk-warn" role="status">You can’t ride on any of the days you picked before ({earlierDays.map(d => DAYS[d]).join(', ')}), so the plan picks riding days from the ones left.</p>}
   </fieldset>

   <fieldset>
    <legend>Your days</legend>
    <p className="wk-hint">The most hours you have each day, and which days suit hard sessions. Remembered for next week.
     Hard days get the week’s hard session first; easy days never get one. Leave hours empty for no limit.</p>
    <table className="wk-days-table">
     <thead><tr><th scope="col">Day</th><th scope="col">Hours</th><th scope="col">Kind of day</th></tr></thead>
     <tbody>
      {DAYS.map((name, day) => {
       const value = hoursByDay[day];
       const bad = !restDays.includes(day) && dayHours([value]) === 'invalid';
       return <tr key={name}>
        <th scope="row">{name}</th>
        <td><input type="number" inputMode="decimal" min={MIN_DAY_HOURS} max={MAX_DAY_HOURS} step="any" value={value}
         aria-label={`Hours on ${name}`} aria-invalid={bad} disabled={restDays.includes(day)} placeholder="Any"
         onChange={e => setHoursByDay(all => all.map((v, i) => i === day ? e.target.value : v))}/></td>
        <td><select aria-label={`Kind of day on ${name}`} value={kinds[day]} disabled={restDays.includes(day)}
         onChange={e => setKinds(all => all.map((v, i) => i === day ? e.target.value as DayKind : v))}>
         <option value="either">Either</option><option value="hard">Hard</option><option value="easy">Easy</option>
        </select></td>
       </tr>;
      })}
     </tbody>
    </table>
    {dayHoursInvalid && <small role="alert" className="wk-warn">Hours for a day go from {MIN_DAY_HOURS} to {MAX_DAY_HOURS}, or leave it empty.</small>}
   </fieldset>

   <label className="wk-field">Long-ride day
    <select value={longDay} onChange={e => setLongDay(e.target.value)} aria-invalid={longBlocked}>
     <option value="">My usual day</option>
     {DAYS.map((name, day) => <option key={name} value={day}>{name}</option>)}
    </select>
    {longBlocked && <small role="alert" className="wk-warn">That’s a day you can’t ride. Pick another long-ride day.</small>}
   </label>

   <label className="wk-field">Strength work
    <select value={strength} onChange={e => setStrength(Number(e.target.value))}>
     {strengthOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
   </label>

   <label className="wk-choice">
    <input type="checkbox" checked={ftpTest} onChange={e => setFtpTest(e.target.checked)}/>
    <span><strong>Include a 20-minute FTP test</strong>
     <small>Replaces this week’s hard session (not in a recovery or race week). <a href="/guides/ftp-test/" target="_blank" rel="noreferrer">How to ride it</a></small></span>
   </label>

   <label className="wk-field">Your FTP in watts (optional)
    <input type="number" inputMode="numeric" min={1} max={2000} step={1} value={ftp} onChange={e => { setFtp(e.target.value); setFtpBeforeTest(null); }}
     placeholder={data.profile_ftp ? `Profile: ${data.profile_ftp} W` : data.strava_ftp ? `Strava: ${data.strava_ftp} W` : 'Not set'}
     aria-invalid={ftpInvalid}/>
    {ftpInvalid
     ? <small role="alert" className="wk-warn">Enter whole watts from 1 to 2000, or leave it empty.</small>
     : <small>{ftpInUseNote(data.ftp_in_use)} Enter one here to plan with it instead; {ftpFallbackNote(data.profile_ftp, data.strava_ftp)}</small>}
   </label>

   <label className="wk-field">Did a 20-minute test? Average power in watts
    <input type="number" inputMode="decimal" min={1} step="any" value={testAverage} onChange={e => fillFromTest(e.target.value)}/>
    <small>Your FTP is about 95% of a 20-minute all-out average. Entering one fills in your FTP above.</small>
   </label>

   {goal ? (
    <div className="wk-field" data-testid="goal-race">Target race
     <strong>{goal.title} · {formatDay(goal.date)}</strong>
     <small>The next A race on your calendar. {note || 'The plan counts back from it in base, build, peak and taper blocks.'} Change a race's rank on the calendar.</small>
    </div>
   ) : (
    <label className="wk-field">Target race date (optional)
     <input type="date" value={raceDate} onChange={e => setRaceDate(e.target.value)}/>
     <small>{note || 'Saved to your profile. The plan counts back from it in base, build, peak and taper blocks. An A race on your calendar replaces it.'}</small>
    </label>
   )}

   </fieldset>

   <div className="wk-toolbar">
    <BusyButton type="submit" aria-busy={busy} disabled={busy || longBlocked || ftpInvalid || startMissing || dayHoursInvalid}>{data.week ? 'Rebuild week' : 'Generate week'}</BusyButton>
    <button type="button" className="outline" onClick={onCancel} disabled={busy}>Cancel</button>
   </div>
  </form>
 );
}
