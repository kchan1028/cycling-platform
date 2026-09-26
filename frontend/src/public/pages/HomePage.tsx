import React from 'react';
import {Link} from 'react-router-dom';
import WorkoutStepChart from '../../components/workout/WorkoutStepChart';
import {Flow, NextSteps, PublicLayout} from '../components';
import {pageMeta} from '../site';
import {EXAMPLES} from '../training-data';

const meta = pageMeta('/');

const PLAN_WEEK = [
 {day: 'Tue', example: EXAMPLES.classic},
 {day: 'Thu', example: EXAMPLES.threshold},
 {day: 'Sat', example: EXAMPLES.endurance},
 {day: 'Sun', example: EXAMPLES.recovery},
];

export default function HomePage() {
 return (
  <PublicLayout meta={meta}>
   <section className="band" style={{paddingTop: 'clamp(36px,6vw,72px)'}}>
    <div className="wrap split" style={{alignItems: 'center'}}>
     <div>
      <h1>Train with structure. Understand your progress.</h1>
      <p className="lede" style={{marginTop: 20}}>
       SurgeIQ Lab turns training goals into structured cycling workouts you can see, schedule and follow —
       warmups, intervals, recoveries and targets — then loads them onto your bike computer as FIT workout files.
       For self-coached riders and the coaches who plan for them.
      </p>
      <div style={{display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 28}}>
       <Link className="btn btn-primary" to="/tools/workout-builder/" data-track="related_resource_selected">Build a workout</Link>
       <a className="btn btn-ghost" href="/today" data-track="tool_to_signup">Create an account</a>
      </div>
     </div>
     <figure style={{margin: 0}}>
      <WorkoutStepChart structure={EXAMPLES.classic.structure}/>
      <figcaption>A real workout from the app: 10 min warmup, 4 × 5 min at 105–110% FTP with 3 min recoveries, 10 min cooldown. This is the same data the FIT export encodes.</figcaption>
     </figure>
    </div>
   </section>

   <section className="band">
    <div className="wrap">
     <h2 style={{maxWidth: '24ch'}}>What SurgeIQ Lab helps you do</h2>
     <div className="cols">
      <div><h3>Plan</h3><p>Lay out multi-week training plans — up to 12 weeks, day by day — and apply them to your calendar in one step.</p></div>
      <div><h3>Structure</h3><p>Build every ride from steps with a duration and a target: % of FTP, watts, heart rate or cadence, with real repeat blocks.</p></div>
      <div><h3>Execute</h3><p>Download any workout as a FIT workout file for a Garmin Edge, or as .ZWO / .ERG for trainer apps.</p></div>
      <div><h3>Track</h3><p>Import rides from Strava, mark sessions complete, and see training load, FTP-based zones and trends.</p></div>
     </div>
    </div>
   </section>

   <section className="band">
    <div className="wrap split">
     <div>
      <h2>Structured training, not a wall of notes</h2>
      <p className="lede" style={{marginTop: 14}}>
       A structured workout says exactly what to do and for how long: ten minutes easy, five minutes at a precise
       intensity, three minutes to recover, repeat four times. That precision is what makes a session repeatable,
       comparable week to week, and executable by a bike computer.
      </p>
      <p><Link to="/training/">How structured training fits together →</Link></p>
     </div>
     <div>
      <h3 style={{marginBottom: 12}}>Built for cycling</h3>
      <p>
       Workouts, targets and exports are designed around cycling: FTP-based power targets, heart rate and cadence.
       Strength sessions can be scheduled alongside rides with exercises and effort. Running workouts with pace
       targets aren’t supported yet, so we don’t pretend otherwise.
      </p>
      <p><Link to="/cycling/">Cycling training and workout types →</Link></p>
     </div>
    </div>
   </section>

   <section className="band">
    <div className="wrap">
     <h2>How training plans work</h2>
     <p className="lede" style={{marginTop: 14}}>A plan is a sequence of weeks; each week holds workouts; each workout is a list of steps. Applying a plan schedules its workouts on real dates.</p>
     <div style={{marginTop: 28}}>
      <Flow label="Training plan structure" steps={[
       {title: 'Training plan', detail: 'e.g. 8-week build'},
       {title: 'Week', detail: 'Mon–Sun'},
       {title: 'Workout', detail: 'e.g. Threshold 3 × 10'},
       {title: 'Steps', detail: 'warmup · repeat · cooldown'},
      ]}/>
     </div>
     <figure>
      <div style={{display: 'grid', gap: 14}}>
       {PLAN_WEEK.map(({day, example}) => (
        <div key={day} style={{display: 'grid', gridTemplateColumns: '48px minmax(0,1fr) minmax(120px,2fr)', gap: 14, alignItems: 'center'}}>
         <strong className="muted">{day}</strong>
         <span><strong>{example.name}</strong><br/><span className="small muted">{example.summary}</span></span>
         <WorkoutStepChart structure={example.structure} compact/>
        </div>
       ))}
      </div>
      <figcaption>One example week. Each row is a structured workout drawn from its steps; block width follows duration.</figcaption>
     </figure>
    </div>
   </section>

   <section className="band">
    <div className="wrap split">
     <div>
      <h2>From plan to bike computer</h2>
      <p className="lede" style={{marginTop: 14}}>
       Every structured ride can be downloaded as a FIT workout file — the format Garmin defines for workouts, separate from
       the activity files a ride recording produces. Copy it to a Garmin Edge over USB and it appears in your workouts.
      </p>
      <p>
       Direct sending to Garmin Connect or Wahoo isn’t available: both require developer-program approval we don’t have yet.
       Downloading a file never sends anything to an account.
      </p>
      <p><Link to="/guides/fit-workout-files/" data-track="fit_info_viewed">What’s inside a FIT workout file →</Link></p>
     </div>
     <div style={{paddingTop: 8}}>
      <Flow label="From plan to bike computer" steps={[
       {title: 'Plan'}, {title: 'Workout'}, {title: 'Steps & targets'}, {title: 'FIT workout file'}, {title: 'Bike computer'},
      ]}/>
     </div>
    </div>
   </section>

   <section className="band">
    <div className="wrap split">
     <div>
      <h2>Tools you can use now</h2>
      <p className="lede" style={{marginTop: 14}}>No account needed.</p>
     </div>
     <div className="next" style={{marginTop: 0}}>
      <Link to="/tools/workout-builder/" data-track="related_resource_selected"><strong>Structured workout builder</strong><span>Build intervals and repeats, see the profile, estimate load, download a FIT file.</span></Link>
      <Link to="/tools/power-zones/" data-track="related_resource_selected"><strong>Power zone calculator</strong><span>Your six FTP-based power zones in watts, with what each is for.</span></Link>
     </div>
    </div>
   </section>

   <section className="band">
    <div className="wrap split">
     <div>
      <h2>For athletes and coaches</h2>
     </div>
     <div style={{display: 'grid', gap: 24}}>
      <div>
       <h3 style={{marginBottom: 10}}>Self-coached athlete</h3>
       <Flow label="Athlete workflow" steps={[{title: 'Plan'}, {title: 'Structure'}, {title: 'Ride'}, {title: 'Track'}]}/>
       <p style={{marginTop: 10}}><Link to="/athletes/">How athletes use SurgeIQ Lab →</Link></p>
      </div>
      <div>
       <h3 style={{marginBottom: 10}}>Coach</h3>
       <Flow label="Coach workflow" steps={[{title: 'Create plan'}, {title: 'Assign as drafts'}, {title: 'Review & publish'}, {title: 'Athlete rides it'}]}/>
       <p style={{marginTop: 10}}><Link to="/coaches/">How coaches use SurgeIQ Lab →</Link></p>
      </div>
     </div>
    </div>
   </section>

   <section className="band" style={{borderBottom: 0}}>
    <div className="wrap">
     <h2>Learn the training behind the workouts</h2>
     <NextSteps title="Start with a guide" items={[
      {to: '/guides/structured-training/', label: 'Understanding structured training', why: 'What structure is and why it helps.'},
      {to: '/guides/ftp-and-power-zones/', label: 'FTP and power zones', why: 'The numbers most cycling targets are built on.'},
      {to: '/guides/read-a-structured-workout/', label: 'Reading a structured workout', why: 'Decode “4 × 5 min @ 105–110% FTP”.'},
      {to: '/guides/fit-workout-files/', label: 'FIT workout files', why: 'How a workout reaches your bike computer.'},
     ]}/>
     <p style={{marginTop: 36}} className="muted small">
      SurgeIQ Lab is an independent training product. <Link to="/about/">About SurgeIQ Lab</Link>.
     </p>
     <div style={{display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 20}}>
      <a className="btn btn-primary" href="/today" data-track="training_plan_cta">Start planning your training</a>
     </div>
    </div>
   </section>
  </PublicLayout>
 );
}
