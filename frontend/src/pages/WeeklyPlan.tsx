import BusyButton from '../components/BusyButton';
import AsyncButton from '../components/AsyncButton';
import type {PlanPreferences, SourcedValue, TrainingWeek, TrainingWeekResponse, WeekLoad, WeekSuggestion} from '../types/types';
import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronLeft, ChevronRight, Download, RefreshCw} from 'lucide-react';
import {applySuggestions, generateTrainingWeek, getTrainingWeek} from '../api/trainingWeek';
import {downloadWorkoutsFitZip} from '../api/deviceExport';
import {availabilityLabel} from '../utils/dateAvailability';
import DateAvailability from '../components/week/DateAvailability';
import FtpFromTest from '../components/week/FtpFromTest';
import FtpSuggestion from '../components/week/FtpSuggestion';
import PlanInputs from '../components/week/PlanInputs';
import SeasonPlan from '../components/week/SeasonPlan';
import TrainingBlockReview from '../components/week/TrainingBlockReview';
import SessionCard from '../components/week/SessionCard';
import WeeklyIntensity from '../components/WeeklyIntensity';
import {addDays, formatMinutes, PROVENANCE, shiftWeek, shortDate, weekRange} from '../components/week/weekFormat';

function Source({source}: {source: SourcedValue['source']}) {
 return <span className={`wk-src ${source}`}>{PROVENANCE[source].label}</span>;
}

function Facts({items}: {items: SourcedValue[]}) {
 return (<>
  <dl className="wk-facts">
   {items.map(item => (
    <div key={item.label}>
     <dt>{item.label}{item.detail && <small>{item.detail}</small>}</dt>
     <dd>{String(item.value)}<Source source={item.source}/></dd>
    </div>
   ))}
  </dl>
  <p className="wk-hint wk-sources">{[...new Set(items.map(item => item.source))].map(source =>
   `${PROVENANCE[source].label}: ${PROVENANCE[source].title.charAt(0).toLowerCase()}${PROVENANCE[source].title.slice(1)}`).join('. ')}.</p>
 </>);
}

const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;

const LOAD_NOTE = 'Training load (TSS) is hours times intensity squared, times 100. Fitness is your 42-day average training load.';

// The week's training load and fitness change, in the summary (or on their own before a plan is generated).
function LoadStats({load}: {load: WeekLoad}) {
 return (
  <>
   <div className="wk-stat">
    <span>Training load</span><strong>{load.planned}</strong><small>{load.done} done so far</small>
   </div>
   {load.ramp !== null && load.fitness_start !== null && load.fitness_end !== null && (
    <div className="wk-stat">
     <span>Fitness this week</span><strong>{signed(load.ramp)}</strong>
     <small>{Math.round(load.fitness_start)} → {Math.round(load.fitness_end)}{load.projected ? ' if you ride the plan' : ''}</small>
    </div>
   )}
  </>
 );
}

function RampWarning({load}: {load?: WeekLoad | null}) {
 if (!load?.steep || load.ramp === null) return null;
 return (
  <p className="wk-warn" role="status" style={{marginTop: 8}}>
   This week would raise your fitness by {load.ramp.toFixed(1)}. More than about 7 a week is a steep ramp: think about an easier day.
  </p>
 );
}

function Summary({week, load}: {week: TrainingWeek; load?: WeekLoad | null}) {
 const t = week.totals;
 const long = t.long_ride;
 const longDay = long ? week.days.find(d => d.date === long.date)?.weekday : null;
 return (
  <section className="wk-summary" aria-label="This week at a glance">
   <div className="wk-stat wk-goal"><span>Goal</span><strong>{week.analysis.objective_label}</strong></div>
   {week.analysis.season && (
    <div className="wk-stat">
     <span>Season</span><strong>{week.analysis.season.label} block</strong>
     <small>{week.analysis.season.weeks_to_race === 0 ? 'race week' : `${week.analysis.season.weeks_to_race} wk to A race`}</small>
    </div>
   )}
   <div className="wk-stat"><span>Planned cycling</span><strong>{formatMinutes(t.ride_minutes)}</strong><small>{t.ride_days} riding days</small></div>
   <div className="wk-stat"><span>Hard sessions</span><strong>{t.hard_sessions}</strong></div>
   <div className="wk-stat"><span>Long ride</span><strong>{longDay || '—'}</strong>{long && <small>{formatMinutes(long.minutes)}</small>}</div>
   <div className="wk-stat"><span>Strength</span><strong>{t.strength_sessions}</strong>{t.strength_sessions > 0 && <small>~{formatMinutes(t.strength_minutes)} total</small>}</div>
   {load && <LoadStats load={load}/>}
   <p className="wk-hint wk-summary-notes">
    {week.analysis.season && (week.analysis.season.applied
     ? `This block aims to ${week.analysis.season.purpose}. `
     : `This week’s plan comes from your recent riding (${week.analysis.objective_label.toLowerCase()}) rather than the ${week.analysis.season.label.toLowerCase()} block. `)}
    {load && LOAD_NOTE}
   </p>
  </section>
 );
}

// Proposed changes after a missed or changed ride. Nothing changes until the
// rider applies them; the server recomputes each one before applying.
function Suggestions({start, suggestions, onChange}: {start: string; suggestions: WeekSuggestion[]; onChange: (r: TrainingWeekResponse) => void}) {
 const [chosen, setChosen] = useState<string[]>(suggestions.map(s => s.key));
 const [busy, setBusy] = useState(false);
 const [message, setMessage] = useState('');
 useEffect(() => { setChosen(suggestions.map(s => s.key)); }, [suggestions]);
 if (!suggestions.length) {
  // Keep the outcome of the last apply visible after the list empties.
  return message ? <p role="status" style={{marginTop:'16px', color:'#9cff78'}}>{message}</p> : null;
 }
 const toggle = (key: string) => setChosen(c => c.includes(key) ? c.filter(k => k !== key) : [...c, key]);
 const apply = async () => {
  setBusy(true); setMessage('');
  try {
   const result = await applySuggestions(start, chosen);
   onChange(result);
   setMessage(result.skipped.length
    ? `Applied ${result.applied.length}. ${result.skipped.length} no longer fit the week and were skipped.`
    : `Applied ${result.applied.length} change${result.applied.length === 1 ? '' : 's'}.`);
  } catch (err) { setMessage(err.message); }
  finally { setBusy(false); }
 };
 return (
  <section className="wk-box" aria-label="Suggested changes" style={{marginTop:'16px', borderColor:'#ffb84d'}}>
   <h2>Suggested changes</h2>
   <p style={{marginTop:0}}>Your week changed. Review these before anything is updated; completed sessions and your own workouts stay as they are.</p>
   <ul style={{listStyle:'none', padding:0, margin:0, display:'grid', gap:'10px'}}>
    {suggestions.map(s => (
     <li key={s.key}>
      <label style={{display:'flex', gap:'10px', alignItems:'start', cursor:'pointer'}}>
       <input type="checkbox" checked={chosen.includes(s.key)} onChange={() => toggle(s.key)} style={{marginTop:'4px'}}/>
       <span><strong style={{color:'#f5f7fb'}}>{s.title}:</strong> {s.change}<br/><span style={{color:'#828d9d'}}>{s.reason}</span></span>
      </label>
     </li>
    ))}
   </ul>
   <BusyButton type="button" onClick={apply} aria-busy={busy} disabled={busy || !chosen.length} style={{marginTop:'12px'}}>
    {busy ? 'Applying…' : `Apply ${chosen.length === suggestions.length ? 'all' : 'selected'}`}
   </BusyButton>
   {message && <p role="status">{message}</p>}
  </section>
 );
}

function CoachNotes({week}: {week: TrainingWeek}) {
 const n = week.coach_notes;
 const kept = week.analysis.kept_scheduled || [];
 return (
  <section className="wk-box">
   <h2>Coach’s notes <Source source="coach"/></h2>
   {week.analysis.availability_changed && (
    <p className="wk-warn"><strong>Your dates changed</strong> since this week was generated. Rebuild to plan around them.</p>
   )}
   {week.analysis.schedule_changed ? (
    <p style={{color:'#ffb84d'}}><strong>Your Calendar workouts changed</strong> since this week was generated. Rebuild to plan the other days around them.</p>
   ) : kept.length > 0 && (
    <p><strong>Built around your workouts.</strong> {kept.map(k => `${k.title} (${shortDate(k.date)}, ${formatMinutes(k.minutes)})`).join('; ')}: no other ride was planned on those days, and their time counts toward this week’s target.</p>
   )}
   <p><strong>Objective.</strong> {n.objective}</p>
   {n.hardest?.length > 0 && <p><strong>Hardest sessions.</strong> {n.hardest.join('; ')}.</p>}
   {n.recovery && <p><strong>Recovery.</strong> {n.recovery}</p>}
   {n.watch?.length > 0 && <><p style={{marginBottom:'4px'}}><strong>What to watch</strong></p><ul>{n.watch.map(w => <li key={w}>{w}</li>)}</ul></>}
   {n.change_triggers?.length > 0 && <><p style={{marginBottom:'4px'}}><strong>What would change the plan</strong></p><ul>{n.change_triggers.map(c => <li key={c}>{c}</li>)}</ul></>}
  </section>
 );
}

function LoadChecks({week}: {week: TrainingWeek}) {
 return (
  <section className="wk-box">
   <h2>Load check vs recent training <Source source="calculated"/></h2>
   <div className="wk-checks">
    {week.load_checks.map(c => (
     <div key={c.label} className="wk-check">
      <span className={`wk-status ${c.status}`}>{c.status}</span>
      <div><strong>{c.label}:</strong> {c.planned} <span style={{color:'#828d9d'}}>({c.change})</span>
       <br/><span style={{color:'#828d9d'}}>{c.recent}</span>{c.note && <><br/>{c.note}</>}</div>
     </div>
    ))}
   </div>
  </section>
 );
}

function Assessment({week}: {week: TrainingWeek}) {
 const a = week.analysis;
 return (
  <section className="wk-box">
   <h2>Current fitness</h2>
   <p>{a.objective_reason}</p>
   <dl className="wk-assess">
    {Object.entries(a.assessments).map(([key, item]) => (
     <div key={key}><dt>{item.label} <Source source={item.source}/></dt><dd><strong>{String(item.value)}</strong> — {item.detail}</dd></div>
    ))}
   </dl>
   {a.observations.length > 0 && (
    <>
     <p style={{marginBottom:'4px'}}><strong>Observations</strong> (described, not diagnosed)</p>
     <ul>{a.observations.map(o => <li key={o.label}>{o.detail}</li>)}</ul>
    </>
   )}
  </section>
 );
}

function DataUsed({week}: {week: TrainingWeek}) {
 const s = week.analysis.snapshot;
 return (
  <section className="wk-box">
   <h2>Training data used</h2>
   <p style={{marginTop:0}}>Last 8 weeks</p>
   <Facts items={s.last_8_weeks}/>
   <p>Last 7 days</p>
   <Facts items={s.last_7_days}/>
   <p style={{marginBottom:'4px'}}><strong>Not available or incomplete</strong></p>
   <ul>{week.analysis.data_gaps.map(g => <li key={g}>{g}</li>)}</ul>
  </section>
 );
}

function GarminExport({week}: {week: TrainingWeek}) {
 const [message, setMessage] = useState('');
 const download = async () => {
  setMessage('');
  try {
   const {exported, skipped} = await downloadWorkoutsFitZip(week.week_start, week.week_end);
   setMessage(`Downloaded ${exported} workout file${exported === 1 ? '' : 's'}${skipped ? ` (${skipped} without a device workout skipped)` : ''}.`);
  } catch (err) { setMessage(err.message); }
 };
 return (
  <section className="wk-box">
   <h2>Garmin export</h2>
   <p><strong>Download workout</strong> — each ride’s “Export to Garmin” gives a FIT workout file with its warm-up, intervals, targets, recoveries and cool-down. On a Garmin Edge, connect by USB and copy it to the <code>Garmin/NewFiles</code> folder.</p>
   <AsyncButton className="outline" onClick={download}><Download size={16}/> All rides this week (.zip)</AsyncButton>
   {message && <p role="status">{message}</p>}
   <p><strong>Send to Garmin or Wahoo</strong> — connect them from your dashboard, then use each ride’s export panel. Downloads never send anything to an account.</p>
   <p>Strength sessions aren’t bike-computer workouts, so they aren’t exported.</p>
   <p><Link to="/guides/export-workout-to-garmin/">Step by step: getting a workout onto your Edge and starting it</Link></p>
  </section>
 );
}

export default function WeeklyPlan() {
 const [data, setData] = useState<TrainingWeekResponse | null>(null);
 // Each navigation is a new request (n), so repeating a failed one retries it.
 const [request, setRequest] = useState<{start?: string; n: number}>({n: 0});
 const [loading, setLoading] = useState(true);
 const go = (weeks: number) => data && setRequest(r => ({start: shiftWeek(data.week_start, weeks), n: r.n + 1}));
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const [asking, setAsking] = useState(false);

 useEffect(() => {
  setError('');
  setAsking(false);
  // Ignore a response for a week the rider has already navigated away from.
  let current = true;
  setLoading(true);
  getTrainingWeek(request.start)
   .then(r => { if (current) setData(r); })
   .catch(err => { if (current) setError(err.message); })
   .finally(() => { if (current) setLoading(false); });
  return () => { current = false; };
 }, [request]);

 // Session edits can finish after the rider moves to another week: apply only to their own week.
 const applyWeek = (result: TrainingWeekResponse) =>
  setData(current => current && current.week_start === result.week_start ? result : current);

 const generate = async (preferences: PlanPreferences, raceDate?: string, ftp?: number | null) => {
  if (!data) return;
  setBusy(true); setError('');
  try {
   const result = await generateTrainingWeek(data.week_start, preferences, raceDate, ftp);
   // Week navigation is off while this runs (the race date it saves is the
   // profile's, which another week would load); still, apply it only to its week.
   applyWeek(result);
   setAsking(false);
  }
  catch (err) { setError(err.message); }
  finally { setBusy(false); }
 };

 if (!data) return error ? <p role="alert" style={{color:'#ff9090'}}>{error}</p> : <p role="status">Loading this week…</p>;
 const week = data.week;
 const today = new Date();
 const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

 return (
  <section className="wk-page">
   <header>
    <div>
     <span className="kicker">This week</span>
     <h1>{weekRange(data.week_start, addDays(data.week_start, 6))}</h1>
     <p>{week ? `Planned from your Strava data · generated ${new Date(week.generated_at).toLocaleDateString()}${week.reviewed ? ' · coach-reviewed' : ''}` : 'No plan for this week yet.'}</p>
    </div>
    <div className="wk-toolbar">
     <button type="button" className="outline" aria-label="Previous week" disabled={busy} onClick={() => go(-1)}><ChevronLeft size={16}/></button>
     <button type="button" className="outline" aria-label="Next week" disabled={busy} onClick={() => go(1)}><ChevronRight size={16}/></button>
     {(data.has_activities || data.needs_starting_point) && (
      <button type="button" className={week ? 'outline' : undefined} disabled={busy || asking || loading} aria-expanded={asking} onClick={() => setAsking(true)}>
       <RefreshCw size={16} className={busy ? 'spin' : undefined}/> {week ? 'Rebuild' : 'Generate this week'}
      </button>
     )}
    </div>
   </header>
   {error && <p role="alert" style={{color:'#ff9090'}}>{error}</p>}
   {asking && !loading && <PlanInputs key={data.week_start} data={data} busy={busy} onSubmit={generate} onCancel={() => setAsking(false)}/>}
   {!week && data.load && (data.load.planned > 0 || data.load.done > 0) && (
    <>
     <section className="wk-summary" aria-label="This week's training load" style={{marginTop: 24}}><LoadStats load={data.load}/>
      <p className="wk-hint wk-summary-notes">{LOAD_NOTE}</p></section>
     <RampWarning load={data.load}/>
    </>
   )}
   {!week && data.scheduled.length > 0 && (
    <section className="wk-box" style={{marginTop:'24px'}}>
     <h2>Already on your calendar</h2>
     <p style={{marginTop:0}}>{data.has_activities ? 'Generate this week to plan the other days around these.' : 'Import rides to plan the rest of the week around these.'}</p>
     {[...new Set(data.scheduled.map(s => s.date))].map(date => (
      <article key={date} className="wk-day" aria-label={shortDate(date)}>
       <div><div className="wk-day-name">{new Date(date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short'})}</div><div className="wk-day-date">{shortDate(date)}</div></div>
       <div>{data.scheduled.filter(s => s.date === date).map(s => <SessionCard key={s.id} session={s} days={[]} onChange={applyWeek}/>)}</div>
      </article>
     ))}
    </section>
   )}
   {!week && (data.has_activities || data.scheduled.length > 0) && <WeeklyIntensity className="wk-intensity" refresh={data} week={data.week_start}/>}
   {!week && !data.has_activities && (
    <section className="wk-box" style={{marginTop:'24px'}}>
     <h2>No training data yet</h2>
     <p>The plan is built from your recent rides. Connect Strava from Activities, or choose Generate this week and tell us how you ride now.</p>
    </section>
   )}
   {/* Keyed by the week too, so "Keep my FTP" and a save message don't carry over to another week. */}
   <FtpSuggestion key={`ftp-suggestion-${data.week_start}`} data={data} disabled={busy || asking || loading} onBusy={setBusy} onSaved={applyWeek}/>
   {week && (
    <>
     {/* One change at a time: no FTP save while the week is being rebuilt (or its form is open), and the
         page is busy (Rebuild off) while the FTP saves, so a rebuild always starts from the saved FTP. */}
     {/* Keyed by the week's build too, so a rebuild clears the "rebuild the week" reminder. */}
     <FtpFromTest key={`${data.week_start} ${week.generated_at}`} data={data} disabled={busy || asking || loading}
      onBusy={setBusy} onSaved={applyWeek}/>
     <Summary week={week} load={data.load}/>
     <RampWarning load={data.load}/>
     <Suggestions start={data.week_start} suggestions={data.suggestions || []}
      onChange={r => setData(current => current && current.week_start === r.week_start ? r : current)}/>
     <div className="wk-layout">
      <div className="wk-days">
       {week.days.map(day => (
        <article key={day.date} className={`wk-day${day.date === todayKey ? ' is-today' : ''}`} aria-label={`${day.weekday} ${shortDate(day.date)}`}>
         <div><div className="wk-day-name">{day.weekday}</div><div className="wk-day-date">{shortDate(day.date)}{day.date === todayKey ? ' · today' : ''}</div>
          {day.availability && <div className="wk-day-availability">{availabilityLabel(day.availability)}</div>}</div>
         <div>
          {day.sessions.length === 0 && <p className="wk-line">Nothing planned</p>}
          {day.sessions.map(s => <SessionCard key={s.id} session={s} days={week.days} onChange={applyWeek}/>)}
         </div>
        </article>
       ))}
      </div>
      <div className="wk-side">
       <CoachNotes week={week}/>
       <LoadChecks week={week}/>
       <WeeklyIntensity refresh={data} week={data.week_start}/>
       <Assessment week={week}/>
       <DataUsed week={week}/>
       <GarminExport week={week}/>
      </div>
     </div>
    </>
   )}
   {/* A change reloads the week, so its days, flags and the rebuild reminder follow. */}
   {/* Reloads whichever week is asked for now, so a save that ends after the rider moved on doesn't go back. */}
   <DateAvailability refresh={data} onChanged={() => setRequest(r => ({...r, n: r.n + 1}))}/>
   <SeasonPlan/>
   <TrainingBlockReview/>
  </section>
 );
}
