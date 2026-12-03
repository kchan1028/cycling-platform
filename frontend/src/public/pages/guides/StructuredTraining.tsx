import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {Flow, NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/structured-training/');

export default function StructuredTraining() {
 return (
  <Article
   meta={meta}
   lede="A structured workout replaces “ride hard for a bit” with precise steps: how long, how hard, how many times. Here is what that structure consists of and why it is useful."
   outline={[
    {id: 'what', label: 'What makes a workout structured'},
    {id: 'anatomy', label: 'Anatomy of a session'},
    {id: 'targets', label: 'Targets'},
    {id: 'why', label: 'Why structure helps'},
    {id: 'plans', label: 'From workouts to plans'},
    {id: 'limits', label: 'Where structure stops'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Build a structured workout'}, {to: '/tools/power-zones/', label: 'Calculate your power zones'}]}
   methodology={<p>This guide describes common structured-training practice and how SurgeIQ Lab represents workouts. It avoids prescribing individual training and makes no performance claims.</p>}
  >
   <h2 id="what">What makes a workout structured</h2>
   <p>
    A workout is structured when every part of it is defined by two things: a <strong>duration</strong> (a time, a distance,
    or “until I press lap”) and a <strong>target</strong> (a power range, a heart-rate range, a cadence, or deliberately no
    target). Put those parts in order, group the repeated ones, and you have a session that anyone — you next month, a coach,
    or a bike computer — can read and execute the same way.
   </p>
   <WorkoutFigure structure={EXAMPLES.threshold.structure}
    caption="Threshold 3 × 10: a 15 min warmup, three repeats of 10 min at 95–100% FTP with 5 min recovery, and a 10 min cooldown. The dashed bracket marks the repeat block."/>

   <h2 id="anatomy">Anatomy of a session</h2>
   <p>Most structured rides use the same building blocks:</p>
   <ul>
    <li><strong>Warmup</strong> — a gradual start so the hard work begins with the body ready for it (<Link to="/guides/cycling-warm-up/">how long a warm-up should be</Link>).</li>
    <li><strong>Work intervals</strong> — the purpose of the session, at a defined intensity.</li>
    <li><strong>Recoveries</strong> — easy riding between work intervals; their length is part of the workout’s design, not dead time.</li>
    <li><strong>Repeat blocks</strong> — a group of steps done several times, like “4 × (5 min hard + 3 min easy)”.</li>
    <li><strong>Cooldown</strong> — easy riding to finish.</li>
   </ul>
   <p>
    SurgeIQ Lab stores exactly these blocks. A repeat stays a repeat — “repeat 4 times: work, recovery” — rather than eight
    unrelated steps, which keeps the workout readable and lets a bike computer show “interval 3 of 4”.
   </p>

   <h2 id="targets">Targets</h2>
   <p>Targets tell you how hard each step should be. The common options, and when each is useful:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Target</th><th>Example</th><th>Useful when</th></tr></thead>
     <tbody>
      <tr><td>% of FTP</td><td className="num">105–110% FTP</td><td>You ride with a power meter; the workout scales with your fitness.</td></tr>
      <tr><td>Watts</td><td className="num">250–280 W</td><td>A workout is written for one rider’s current numbers.</td></tr>
      <tr><td>Heart rate</td><td className="num">135–150 bpm or 70–80% max HR</td><td>No power meter, or for long steady work.</td></tr>
      <tr><td>Cadence</td><td className="num">95–105 rpm</td><td>The session practises pedalling speed.</td></tr>
      <tr><td>No target</td><td>—</td><td>Warmups or recoveries ridden by feel.</td></tr>
     </tbody>
    </table>
   </div>
   <p>Percent-of-FTP targets are the most portable: the same workout fits a rider with a 200 W FTP and one with 320 W. <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link> explains where those numbers come from.</p>

   <h2 id="why">Why structure helps</h2>
   <ul>
    <li><strong>Repeatability.</strong> You can do the same session again and compare.</li>
    <li><strong>Intent.</strong> Easy days stay easy and hard days have a clear job, instead of every ride drifting to the same medium effort.</li>
    <li><strong>Communication.</strong> A coach and athlete agree on exactly what was planned.</li>
    <li><strong>Execution.</strong> A bike computer can count down each step and show the target, so you are not doing arithmetic mid-interval.</li>
   </ul>

   <h2 id="plans">From workouts to plans</h2>
   <p>A training plan arranges workouts across weeks so that hard sessions, easy sessions and rest days sit in a deliberate order.</p>
   <Flow label="Plan hierarchy" steps={[{title: 'Plan'}, {title: 'Weeks'}, {title: 'Workouts'}, {title: 'Steps'}]}/>
   <p style={{marginTop: 16}}>
    In SurgeIQ Lab, a plan’s workouts sit on week-and-day slots; applying the plan puts them on your calendar from a chosen Monday.
    Recovery is part of that design — see <Link to="/guides/recovery-in-training-plans/">how recovery fits into a plan</Link>.
   </p>

   <h2 id="limits">Where structure stops</h2>
   <p>
    Structure describes the plan, not the rider. Sleep, illness, heat, terrain and life stress all change how a session feels,
    and a target that was right last week may not be today. Treat targets as a guide, adjust when something is clearly off,
    and get professional advice for anything health-related.
   </p>

   <NextSteps items={[
    {to: '/guides/read-a-structured-workout/', label: 'Read a structured workout', why: 'Notation, charts and repeat blocks in detail.'},
    {to: '/tools/workout-builder/', label: 'Build one yourself', why: 'Try the blocks in the workout builder.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Workout types', why: 'Endurance, threshold and VO2max compared.'},
   ]}/>
  </Article>
 );
}
