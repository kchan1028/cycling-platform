import React, {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, NextSteps, PageHead, PublicLayout} from '../../components';
import {track} from '../../analytics';
import {pageMeta} from '../../site';
import LoadChart from '../../LoadChart';
import {EASY_WEEK_SCALE, INTENSITIES, PlanInput, loadPerHourAt, planSummary} from '../../trainingLoad';

const meta = pageMeta('/tools/training-load-planner/');

const num = (text: string) => (text.trim() === '' ? NaN : Number(text));
const inRange = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high;
const signed = (v: number) => { const r = Math.round(v); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r); };
const hrs = (h: number) => `${Math.round(h * 10) / 10} h`;

export default function TrainingLoadPlanner() {
 const [weeks, setWeeks] = useState(12);
 const [hoursText, setHoursText] = useState('8');
 const [recentText, setRecentText] = useState('6');
 const [intensity, setIntensity] = useState(0.7);
 const [rideDays, setRideDays] = useState(5);
 const [growthPct, setGrowthPct] = useState(10);
 const [easyEvery, setEasyEvery] = useState(4);
 const started = useRef(false);
 const completed = useRef(false);

 const begin = () => { if (!started.current) { started.current = true; track('calculator_started', {tool: 'training_load_planner'}); } };
 const on = <T,>(set: (v: T) => void) => (v: T) => { set(v); begin(); };

 const hours = num(hoursText), recentHours = num(recentText);
 const errors = [
  !inRange(hours, 1, 30) && 'Enter planned hours between 1 and 30 a week.',
  !inRange(recentHours, 0, 30) && 'Enter recent hours between 0 and 30 a week.',
 ].filter(Boolean) as string[];
 const input: PlanInput = {weeks, hours, intensity, rideDays, growthPct, easyEvery, recentHours};
 const plan = errors.length ? null : planSummary(input);

 useEffect(() => {
  if (plan && started.current && !completed.current) { completed.current = true; track('calculator_completed', {tool: 'training_load_planner'}); }
 });

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Describe a block of training in hours a week and see how fitness, fatigue and form would respond, using the same load model as the SurgeIQ Lab app. Free, with no signup."/>
   <div className="wrap tool">
    <form onSubmit={e => e.preventDefault()} aria-label="Training load planner">
     <div className="field-row">
      <div className="field">
       <label htmlFor="recent">Recent hours a week</label>
       <input id="recent" inputMode="decimal" type="number" min={0} max={30} step={0.5} value={recentText} onChange={e => on(setRecentText)(e.target.value)}/>
       <small>Your average over the last month or so.</small>
      </div>
      <div className="field">
       <label htmlFor="hours">Planned hours, first week</label>
       <input id="hours" inputMode="decimal" type="number" min={1} max={30} step={0.5} value={hoursText} onChange={e => on(setHoursText)(e.target.value)}/>
      </div>
     </div>
     <div className="field">
      <label htmlFor="intensity">How hard is a typical week?</label>
      <select id="intensity" value={intensity} onChange={e => on(setIntensity)(Number(e.target.value))}>
       {INTENSITIES.map(i => <option key={i.value} value={i.value}>{i.label} (about {Math.round(loadPerHourAt(i.value))} load an hour)</option>)}
      </select>
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="days">Riding days a week</label>
       <select id="days" value={rideDays} onChange={e => on(setRideDays)(Number(e.target.value))}>
        {[2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n}</option>)}
       </select>
      </div>
      <div className="field">
       <label htmlFor="weeks">Length of block</label>
       <select id="weeks" value={weeks} onChange={e => on(setWeeks)(Number(e.target.value))}>
        {[4, 6, 8, 12, 16].map(n => <option key={n} value={n}>{n} weeks</option>)}
       </select>
      </div>
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="growth">Increase each build week</label>
       <select id="growth" value={growthPct} onChange={e => on(setGrowthPct)(Number(e.target.value))}>
        {[0, 5, 10].map(n => <option key={n} value={n}>{n ? `${n}% of the first week` : 'None (steady)'}</option>)}
       </select>
      </div>
      <div className="field">
       <label htmlFor="easy">Easy weeks</label>
       <select id="easy" value={easyEvery} onChange={e => on(setEasyEvery)(Number(e.target.value))}>
        <option value={0}>None</option>
        <option value={3}>Every third week</option>
        <option value={4}>Every fourth week</option>
       </select>
      </div>
     </div>
     {errors.map(e => <p key={e} role="alert" style={{color: '#ffb84d', margin: 0}}>{e}</p>)}
     <small className="muted">Nothing you enter is sent or stored.</small>
    </form>

    <div className="result" aria-live="polite">
     {plan ? (
      <>
       <div className="stat-row">
        <div><span>Fitness</span><strong>{Math.round(plan.startFitness)} → {Math.round(plan.endFitness)}</strong></div>
        <div><span>Lowest form</span><strong>{signed(plan.lowestForm)} <small className="muted">wk {plan.lowestWeek}</small></strong></div>
        <div><span>Form at the end</span><strong>{signed(plan.endForm)}</strong></div>
       </div>
       <p className="small muted" style={{margin: 0}}>
        Weekly hours: {plan.hours.map(hrs).join(' · ')}
       </p>
      </>
     ) : (
      <p className="muted" style={{marginTop: 0}}>Your plan’s numbers appear here.</p>
     )}
    </div>
   </div>

   <div className="wrap">
    {plan && (
     <LoadChart days={plan.days}
      label={`Planned ${weeks}-week block. Fitness goes from ${Math.round(plan.startFitness)} to ${Math.round(plan.endFitness)}; form is lowest at ${signed(plan.lowestForm)} in week ${plan.lowestWeek} and ends at ${signed(plan.endForm)}. Use the left and right arrow keys to read each day; the table below lists the weekly values.`}
      caption="Your plan as entered, not a prediction of how you will feel. Daily load is planned hours × intensity² × 100, spread evenly over your riding days; fitness and fatigue are the 42- and 7-day weighted averages the app uses."/>
    )}
    <div className="prose">
     <h2 id="read">Reading the result</h2>
     <p>
      Fitness is your training load averaged over roughly six weeks, fatigue the same over one week, and form is fitness minus fatigue. Form
      goes negative while you build and recovers in easier weeks. A block where form keeps falling week after week, with no easy weeks to
      bring it back, deserves a second look. The numbers show the shape of a plan, not how a particular rider will respond.
     </p>
     <p>
      The <Link to="/guides/training-load-fitness-fatigue/">training load guide</Link> explains the model and what each line means, with a
      worked 12-week example.
     </p>

     <h2 id="limits">Limitations</h2>
     <ul>
      <li>Real weeks mix easy and hard days. Averaging intensity over a week underestimates load slightly, because hard minutes count for more than their share.</li>
      <li>Load comes from duration and intensity only. Sleep, work, heat and illness add stress the model can’t see.</li>
      <li>The starting point assumes your recent training was steady at the same intensity.</li>
      <li>This is a planning aid, not a training plan. If you are new to structured training or have a health condition, talk to a doctor or coach before increasing your training.</li>
     </ul>

     <h2 id="method">Methodology</h2>
     <p>
      Each week’s hours are spread evenly over your riding days. Build weeks add the chosen percentage of the first week’s hours each week; an
      easy week drops to {Math.round(EASY_WEEK_SCALE * 100)}% of that block’s level, and the next block starts one step higher than the last.
      Daily load is hours × intensity² × 100, the same estimate the workout builder uses, with intensity as a fraction of FTP. Fitness and
      fatigue are 42- and 7-day exponentially weighted averages of daily load, as SurgeIQ Lab computes them, starting from your recent average.
      Other platforms use similar models with different details, so their numbers won’t match exactly.
     </p>

     <NextSteps items={[
      {to: '/guides/training-load-fitness-fatigue/', label: 'Training load, fitness and fatigue', why: 'What the lines mean and how to use them.'},
      {to: '/tools/workout-builder/', label: 'Workout builder', why: 'See the estimated load of a real session.', event: 'guide_to_tool'},
      {to: '/guides/recovery-in-training-plans/', label: 'Recovery in training plans', why: 'Why easy weeks matter.'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
