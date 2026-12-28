import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../Article';
import WorkoutStepChart from '../../components/workout/WorkoutStepChart';
import {AccountCta, Flow, NextSteps, PageHead, PublicLayout, WorkoutFigure, ZoneScale} from '../components';
import {STRAVA_ENABLED} from '../../features';
import {ADD_RIDES, PAGES, pageMeta} from '../site';
import {EXAMPLES} from '../training-data';
import {GARMIN_SERIES} from './guides/garmin/shared';

export function TrainingHub() {
 return (
  <Article
   meta={pageMeta('/training/')}
   lede="The parts of endurance training that make a plan work — structure, intensity, recovery, progression and consistency — and where to go deeper on each."
   outline={[
    {id: 'structure', label: 'Structured training'},
    {id: 'plans', label: 'Training plans'},
    {id: 'intensity', label: 'Intensity'},
    {id: 'balance', label: 'Balancing easy and hard'},
    {id: 'recovery', label: 'Recovery'},
    {id: 'progression', label: 'Progression'},
    {id: 'consistency', label: 'Consistency'},
    {id: 'strength', label: 'Strength alongside riding'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Workout builder'}, {to: '/tools/power-zones/', label: 'Power zone calculator'}]}
   sources={[{label: 'Seiler, S. (2010). What is best practice for training intensity and duration distribution in endurance athletes? IJSPP 5(3), 276–291', href: 'https://doi.org/10.1123/ijspp.5.3.276'}]}
  >
   <h2 id="structure">Structured training</h2>
   <p>
    Structured training means each session has a defined purpose and is written as steps with durations and targets. It turns a plan into
    something you can execute and repeat. <Link to="/guides/structured-training/">Understanding structured training</Link> covers the building blocks.
   </p>
   <WorkoutFigure structure={EXAMPLES.classic.structure} caption="A structured session: warmup, a repeat block of work and recovery, cooldown."/>

   <h2 id="plans">Training plans</h2>
   <p>
    A plan arranges sessions over weeks: which days are hard, which are easy, which are rest, and how the load changes from one week to the next.
    The value is in the arrangement — the same four workouts do different things depending on what surrounds them.
   </p>
   <Flow label="Plan hierarchy" steps={[{title: 'Plan', detail: 'goal + weeks'}, {title: 'Week', detail: 'hard / easy / rest'}, {title: 'Workout', detail: 'purpose'}, {title: 'Steps', detail: 'duration + target'}]}/>

   <h2 id="intensity">Intensity</h2>
   <p>
    Intensity is how hard a step is. Power as a percentage of FTP is the most precise way to prescribe it on a bike; heart rate and perceived
    effort are useful alongside or instead of power. Zones group intensities into bands with typical purposes.
   </p>
   <figure><ZoneScale/><figcaption>Power zones as a percentage of FTP, as used by SurgeIQ Lab.</figcaption></figure>
   <p><Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link> explains the numbers; the <Link to="/tools/power-zones/" data-track="guide_to_tool">calculator</Link> gives you yours.</p>

   <h2 id="balance">Balancing easy and hard</h2>
   <p>
    Studies of how successful endurance athletes train consistently find most of their training time at low intensity, with a smaller share of
    hard work (Seiler, 2010). A practical reading: keep easy days genuinely easy so that the few hard sessions can be done well.
    <Link to="/guides/endurance-threshold-vo2/"> Endurance vs threshold vs VO2max</Link> shows what those sessions look like.
   </p>

   <h2 id="recovery">Recovery</h2>
   <p>
    Recovery happens inside workouts (between intervals), between sessions (easy days and rest days) and across weeks (lighter weeks).
    See <Link to="/guides/recovery-in-training-plans/">how recovery fits into a plan</Link>.
   </p>

   <h2 id="progression">Progression</h2>
   <p>
    Progression is the gradual increase in what a plan asks: a longer interval, one more repeat, a slightly higher target, or more total time.
    Changing one thing at a time makes it clear what you’re adapting to. Because structured workouts are explicit, progression is visible — compare
    3 × 10 min at threshold in one block with 3 × 12 in the next.
   </p>

   <h2 id="consistency">Consistency</h2>
   <p>
    Missing a session is normal; what matters is the pattern over weeks. A plan you can actually complete beats a more ambitious one you abandon.
    Tracking completed sessions against the plan shows where the plan and your life don’t fit, so you can adjust the plan rather than the other way round.
   </p>

   <h2 id="strength">Strength alongside riding</h2>
   <p>
    Many cyclists add strength sessions. The scheduling question is the same as for any hard session: where does it fit so it doesn’t undermine
    the key rides? A common approach is to put strength on or next to hard days rather than before them, keeping easy days easy. In SurgeIQ Lab,
    strength sessions can be scheduled alongside rides with exercises and an effort rating. For exercise selection and technique, work with a
    qualified coach or professional.
   </p>

   <NextSteps items={[
    {to: '/cycling/', label: 'Cycling training', why: 'Targets, workout types and bike computers.'},
    {to: '/guides/structured-training/', label: 'Understanding structured training', why: 'The building blocks in depth.'},
    {to: '/tools/workout-builder/', label: 'Build a workout', why: 'Put the ideas into a session.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}

const WORKOUT_TYPES = [
 {key: 'endurance', text: 'Long, steady and conversational — the base most training is built on.'},
 {key: 'threshold', text: 'Blocks around FTP with short recoveries; even pacing is the skill.'},
 {key: 'vo2', text: 'Hard efforts of a few minutes above FTP with equal recovery.'},
 {key: 'sprints', text: 'Short, very hard efforts with a cadence target.'},
 {key: 'recovery', text: 'Very easy riding that lets the hard days work.'},
];

export function CyclingHub() {
 return (
  <Article
   meta={pageMeta('/cycling/')}
   lede="Cycling is where structured training is most precise: power meters and bike computers can hold you to an exact target. This hub covers the targets, the main workout types and how workouts get onto your bike."
   outline={[
    {id: 'ftp', label: 'FTP-based training'},
    {id: 'targets', label: 'Power, heart rate and cadence'},
    {id: 'types', label: 'Workout types'},
    {id: 'plans', label: 'Cycling training plans'},
    {id: 'devices', label: 'Bike computers and FIT'},
   ]}
   tools={[{to: '/tools/power-zones/', label: 'Power zone calculator'}, {to: '/tools/climb-calculator/', label: 'Climb calculator'}, {to: '/tools/workout-builder/', label: 'Workout builder'}]}
  >
   <h2 id="ftp">FTP-based training</h2>
   <p>
    Most cycling targets are written as a percentage of functional threshold power (FTP), so one workout suits riders of any fitness.
    <Link to="/guides/ftp-and-power-zones/"> FTP and power zones</Link> explains how FTP is estimated and how zones follow from it; the
    <Link to="/tools/power-zones/" data-track="guide_to_tool"> power zone calculator</Link> turns your FTP into watts, and the
    <Link to="/tools/climb-calculator/" data-track="guide_to_tool"> climb calculator</Link> shows what those watts mean on a real climb.
   </p>

   <h2 id="targets">Power, heart rate and cadence</h2>
   <ul>
    <li><strong>Power</strong> responds instantly and is the most precise target for intervals. Write it as %FTP for portability or watts for one rider.</li>
    <li><strong>Heart rate</strong> lags effort by a minute or more, so it suits long steady work better than short intervals. Use bpm or % of max heart rate; <Link to="/guides/heart-rate-zones/">heart rate zones</Link> explains how to set them.</li>
    <li><strong>Cadence</strong> is a secondary target: “5 min at 90–95% FTP, 95–105 rpm” practises pedalling speed at a given power. See <Link to="/guides/cycling-cadence/">cycling cadence</Link>.</li>
   </ul>
   <p>SurgeIQ Lab workouts support all three, including power and cadence on the same step.</p>

   <h2 id="types">Workout types</h2>
   <p>Five kinds of session cover most cycling training. Each chart below is a real, exportable workout.</p>
   <div style={{display: 'grid', gap: 18, margin: '18px 0'}}>
    {WORKOUT_TYPES.map(({key, text}) => (
     <div key={key} style={{display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.2fr)', gap: 16, alignItems: 'center'}}>
      <div><strong>{EXAMPLES[key].name}</strong><br/><span className="small">{text}</span></div>
      <WorkoutStepChart structure={EXAMPLES[key].structure} compact/>
     </div>
    ))}
   </div>
   <p><Link to="/guides/endurance-threshold-vo2/">Endurance vs threshold vs VO2max</Link> compares their purpose and structure in detail, and
    <Link to="/guides/road-race-vs-criterium/"> road race vs criterium</Link> shows how they apply to racing — for example
    <Link to="/guides/berkeley-omnium/"> the Berkeley Omnium</Link>, a road race and a crit on back-to-back days.</p>

   <h2 id="plans">Cycling training plans</h2>
   <p>
    A cycling plan arranges these sessions across weeks around a goal. In SurgeIQ Lab you can use a built-in plan or write your own — up to 12 weeks,
    with every ride built from structured steps — and apply it to your calendar from a chosen Monday. Coaches can assign plans to athletes
    (<Link to="/coaches/">how that works</Link>).
   </p>

   <h2 id="devices">Bike computers and FIT</h2>
   <p>
    Structured workouts reach a bike computer as FIT workout files. SurgeIQ Lab exports every structured ride as one, and a whole week or
    plan as a zip of files named by date or plan day. Load them on a Garmin Edge over USB; Garmin Connect can’t import workout files, and direct
    Garmin Connect or Wahoo sync isn’t available.
   </p>
   <Flow label="From workout to bike computer" steps={[{title: 'Workout'}, {title: 'FIT workout file'}, {title: 'Garmin/NewFiles'}, {title: 'Edge workouts'}]}/>
   <p style={{marginTop: 14}}>
    Step by step, from download to the start of the first interval: <Link to="/guides/export-workout-to-garmin/">how to export a cycling workout to
    your Garmin Edge</Link>. The file format itself: <Link to="/guides/fit-workout-files/" data-track="fit_info_viewed">what’s inside a FIT workout file</Link>.
   </p>

   <NextSteps items={[
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build, visualise and download a workout.', event: 'guide_to_tool'},
    {to: '/guides/read-a-structured-workout/', label: 'Reading a structured workout', why: 'Notation and charts.'},
    {to: '/training/', label: 'Training principles', why: 'Recovery, progression and balance.'},
   ]}/>
  </Article>
 );
}

function IndexPage({path, lede, children}: {path: string; lede: string; children: React.ReactNode}) {
 const meta = pageMeta(path);
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede={lede}/>
   <div className="wrap" style={{paddingBlock: '12px 64px'}}>{children}</div>
  </PublicLayout>
 );
}

export function ToolsIndex() {
 return (
  <IndexPage path="/tools/" lede="Free cycling calculators and a workout builder, built on the same zones and workout model as the SurgeIQ Lab app. All work without an account or a subscription.">
   <div className="next">
    <Link to="/tools/workout-builder/" data-track="related_resource_selected">
     <strong>Structured workout builder</strong>
     <span>Warmup, work, recovery, repeat blocks and cooldown with %FTP, watts, heart-rate or cadence targets. Shows the profile, duration, time in zones and an estimated load, and downloads a FIT workout file.</span>
    </Link>
    <Link to="/tools/power-zones/" data-track="related_resource_selected">
     <strong>Power zone calculator</strong>
     <span>Enter your FTP to get your six power zones in watts, with watts per kilogram and what each zone is used for.</span>
    </Link>
    <Link to="/tools/climb-calculator/" data-track="related_resource_selected">
     <strong>Climb calculator</strong>
     <span>Estimate your time up a climb from your power and weight, or the power a target time needs, with speed, VAM, W/kg and where your watts go.</span>
    </Link>
    <Link to="/tools/heart-rate-zones/" data-track="related_resource_selected">
     <strong>Heart rate zone calculator</strong>
     <span>Enter your threshold or maximum heart rate to get your cycling zones in bpm, using Friel’s LTHR zones, max-HR bands or heart rate reserve.</span>
    </Link>
    <Link to="/tools/gear-calculator/" data-track="related_resource_selected">
     <strong>Gear calculator</strong>
     <span>Chainrings, cassette and tyre size in; speed at your cadence, metres per pedal turn, gear inches and the step between cogs out.</span>
    </Link>
    <Link to="/tools/training-load-planner/" data-track="related_resource_selected">
     <strong>Training load planner</strong>
     <span>Plan a block in hours a week, with build and easy weeks, and see how fitness, fatigue and form would respond.</span>
    </Link>
   </div>
   <p className="muted small" style={{marginTop: 24}}>We only publish tools that do something useful. More will follow as the product supports them.</p>
  </IndexPage>
 );
}

const GUIDE_GROUPS = [
 {id: 'garmin', title: 'Getting workouts onto your Garmin',
  intro: 'From a planned workout to a Garmin Edge and back: exporting it, Garmin Connect, the Garmin calendar, targets and FTP, riding intervals on real roads, and what to do when a workout doesn’t show up.',
  paths: [...GARMIN_SERIES.map(g => g.path), '/guides/fit-workout-files/']},
 {id: 'training', title: 'Structured training',
  intro: 'How structured training works: FTP and zones, heart rate zones, rating effort by feel (RPE), watts per kilogram, cadence, riding workouts on a smart trainer, indoor vs outdoor power, reading a workout, warming up, the main session types including sweet spot and over-unders, how to split intensity across a week, planning a season, normalized power and intensity factor, reading a power curve, critical power and W′, durability, aerobic decoupling, Efficiency Factor, training load and fatigue, where recovery fits, coming back after time off, and how much to eat on long rides.',
  paths: ['/guides/structured-training/', '/guides/ftp-and-power-zones/', '/guides/ftp-test/', '/guides/heart-rate-zones/', '/guides/rpe-cycling/', '/guides/watts-per-kilogram/', '/guides/cycling-cadence/', '/guides/erg-vs-slope-mode/', '/guides/indoor-vs-outdoor-power/', '/guides/read-a-structured-workout/', '/guides/cycling-warm-up/', '/guides/endurance-threshold-vo2/', '/guides/sweet-spot-training/', '/guides/over-under-intervals/', '/guides/polarized-vs-pyramidal-training/', '/guides/season-periodization/', '/guides/normalized-power/', '/guides/power-curve/', '/guides/critical-power-w-prime/', '/guides/cycling-durability/', '/guides/aerobic-decoupling/', '/guides/efficiency-factor/', '/guides/training-load-fitness-fatigue/', '/guides/recovery-in-training-plans/', '/guides/time-off-cycling/', '/guides/carbs-per-hour-cycling/']},
 {id: 'racing', title: 'Racing', intro: 'The Northern California race calendar, race formats, pacing climbs, gearing for climbs and preparing for specific races.',
  paths: ['/guides/norcal-race-calendar/', '/guides/berkeley-omnium/', '/guides/road-race-vs-criterium/', '/guides/pacing-a-climb/', '/guides/gearing-for-climbs/']},
];

export function GuidesIndex() {
 const guides = PAGES.filter(p => p.path.startsWith('/guides/') && p.path !== '/guides/');
 const grouped = new Set(GUIDE_GROUPS.flatMap(g => g.paths));
 const groups = [...GUIDE_GROUPS, {id: 'more', title: 'More guides', intro: '', paths: guides.map(g => g.path).filter(path => !grouped.has(path))}]
  .filter(g => g.paths.length);
 return (
  <IndexPage path="/guides/" lede="In-depth guides to structured cycling training and to getting your workouts onto a bike computer, each linked to the tools that put it into practice.">
   {groups.map(group => (
    <section key={group.id} aria-labelledby={`group-${group.id}`} className="hub-group">
     <h2 id={`group-${group.id}`}>{group.title}</h2>
     {group.intro && <p className="muted" style={{maxWidth: 760}}>{group.intro}</p>}
     <div className="next">
      {group.paths.map(path => guides.find(g => g.path === path)!).map(g => (
       <Link key={g.path} to={g.path} data-track="related_resource_selected"><strong>{g.title}</strong><span>{g.description}</span></Link>
      ))}
     </div>
    </section>
   ))}
  </IndexPage>
 );
}

export function AthletesPage() {
 const meta = pageMeta('/athletes/');
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="If you coach yourself, SurgeIQ Lab keeps your plan, your workouts and your rides in one place — and gets each session onto your bike computer.">
    <div style={{marginTop: 24, maxWidth: 720}}><Flow label="Athlete workflow" steps={[{title: 'Plan'}, {title: 'Workout'}, {title: 'Ride'}, {title: 'Track'}]}/></div>
   </PageHead>
   <div className="wrap">
    <section className="band split">
     <div><h2>Plan</h2><p>Start from a built-in plan or write your own, up to 12 weeks. Apply it to your calendar from any Monday; each workout lands on its day.</p></div>
     <div><h2>Structure every ride</h2><p>Build workouts from warmup, work, recovery, repeat and cooldown steps, with %FTP, watts, heart-rate or cadence targets. Old free-text workouts are flagged until they have steps, so nothing reaches your bike computer half-defined.</p></div>
    </section>
    <section className="band split">
     <div><h2>Ride it</h2><p>Download a workout — or a whole week — as FIT workout files for a Garmin Edge, or as .ZWO / .ERG for trainer apps. See <Link to="/guides/export-workout-to-garmin/">how to get a workout onto your Garmin Edge</Link>.</p></div>
     <div><h2>Track</h2><p>{ADD_RIDES}, mark sessions complete, and see training load, zones based on your FTP, and trends. A daily suggestion leans easier when your logged readiness is low or fatigue is high.</p></div>
    </section>
    <div style={{padding: '8px 0 64px'}}>
     <AccountCta className="btn btn-primary" event="training_plan_cta" soon>Create an account</AccountCta>
     <NextSteps items={[
      {to: '/tools/workout-builder/', label: 'Try the workout builder', why: 'No account needed.'},
      {to: '/guides/structured-training/', label: 'Structured training', why: 'How the pieces fit.'},
      {to: '/coaches/', label: 'For coaches', why: 'Working with a coach instead?'},
     ]}/>
    </div>
   </div>
  </PublicLayout>
 );
}

export function CoachesPage() {
 const meta = pageMeta('/coaches/');
 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Write a plan once, assign it to the athletes it suits, review it on their calendars, and publish when it’s right. Each athlete exports workouts to their own device.">
    <div style={{marginTop: 24, maxWidth: 820}}><Flow label="Coach workflow" steps={[{title: 'Create', detail: 'structured plan'}, {title: 'Assign', detail: 'as drafts'}, {title: 'Review', detail: 'on their calendar'}, {title: 'Publish', detail: 'athlete sees it'}, {title: 'Athlete rides', detail: 'FIT on their device'}]}/></div>
   </PageHead>
   <div className="wrap">
    <section className="band split">
     <div><h2>Create</h2><p>Author multi-week plan templates with the same structured workout editor athletes use: repeat blocks, %FTP targets, cadence and instructions for each step.</p></div>
     <WorkoutFigure structure={EXAMPLES.threshold.structure} caption="Targets stay as %FTP, so one plan fits every athlete; each athlete’s own FTP applies on their device."/>
    </section>
    <section className="band split">
     <div><h2>Assign and publish</h2><p>Invite athletes by email; once they accept, assign a plan from a start date and it appears on their calendar as drafts only you can see. Remove or adjust drafts, then publish when ready.</p></div>
     <div><h2>Athletes stay in control of their accounts</h2><p>Athletes decide who coaches them: they accept invitations and can remove a coach at any time. Device exports belong to the athlete, and coaches never handle athletes’ device {STRAVA_ENABLED && 'or Strava '}credentials.</p></div>
    </section>
    <div style={{padding: '8px 0 64px'}}>
     <AccountCta className="btn btn-primary" event="training_plan_cta" soon>Create a coach account</AccountCta>
     <NextSteps items={[
      {to: '/guides/read-a-structured-workout/', label: 'Reading structured workouts', why: 'Share with athletes new to structure.'},
      {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Draft a session without signing in.'},
      {to: '/athletes/', label: 'For athletes', why: 'What your athletes see.'},
     ]}/>
    </div>
   </div>
  </PublicLayout>
 );
}
