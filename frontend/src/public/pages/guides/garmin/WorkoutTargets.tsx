import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {NextSteps} from '../../../components';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/garmin-workout-targets/';
const meta = pageMeta(PATH);

export default function WorkoutTargets() {
 return (
  <Article
   meta={meta}
   lede={<>Each step of a Garmin workout can carry a target: a power range, a heart-rate range, a cadence range, or nothing, with the lap button ending the step. The Edge shows the target next to what you’re doing and alerts you when you leave it. Which one fits depends on the session, and a power target is only as right as the FTP on your Edge.</>}
   outline={[
    {id: 'power', label: 'Power targets'},
    {id: 'hr', label: 'Heart-rate targets'},
    {id: 'cadence', label: 'Cadence targets'},
    {id: 'open', label: 'Open steps and the lap button'},
    {id: 'which', label: 'Which target when'},
    {id: 'ftp', label: 'Why your FTP matters'},
    {id: 'exports', label: 'What SurgeIQ Lab exports'},
   ]}
   tools={[{to: '/tools/power-zones/', label: 'Power zone calculator'}, {to: '/tools/workout-builder/', label: 'Workout builder'}]}
   sources={[GARMIN.createOnDevice, GARMIN.start1050, GARMIN.powerZones, GARMIN.fitWorkout, GARMIN.indoorTrainer]}
   methodology={<p>How the Edge displays and alerts on targets is from Garmin’s Edge 1050 and 1040 manuals; how targets are stored in a workout file is from Garmin’s FIT SDK documentation; what SurgeIQ Lab exports is from its own exporter. Checked October 2026.</p>}
  >
   <SeriesNav current={PATH}/>

   <h2 id="power">Power targets</h2>
   <p>
    The Edge shows a range such as <strong>230–250 W</strong> beside your current power, and beeps with a message when you go above or below it.
    Power suits sessions where the exact effort is the point: threshold, sweet spot, VO2max, tempo. It responds immediately, so a 3-minute interval
    is at the right effort from the first pedal stroke rather than the last minute.
   </p>
   <p>
    Outdoors, instant power jumps with every pedal stroke, gust and change of gradient. Put a smoothed power field on the interval screen and aim
    for the middle of the range rather than the bottom edge. If the alerts never stop on a flat road, the range is probably narrower than real
    riding allows.
   </p>

   <h2 id="hr">Heart-rate targets</h2>
   <p>
    A heart-rate target is a range such as <strong>135–150 bpm</strong>, or a heart-rate zone. Garmin’s manual describes the alert: each time you go
    above or below the range, the Edge beeps and shows a message. Heart rate suits endurance and recovery rides, especially outdoors, where holding
    exact watts on rolling roads is fiddly and the aim is to keep it easy. It also works when you have no power meter, or don’t trust your FTP.
   </p>
   <p>
    Heart rate lags, though. In a 3-minute VO2max interval it’s still climbing when the interval ends, so a heart-rate target would tell you to go
    harder the whole time. Heat, caffeine, sleep and the last few days of training move it too. For short hard work, use power or plain effort.
    <Link to="/guides/heart-rate-zones/">Heart rate zones for cycling</Link> covers how to set the zones these targets use.
   </p>

   <h2 id="cadence">Cadence targets</h2>
   <p>
    A cadence target is a range such as <strong>100–110 rpm</strong>, used for cadence drills and low-cadence strength intervals where the
    pedalling is the point. On its own it says nothing about how hard to ride. A step can carry a second target, so a drill can hold you to
    100–110 rpm while power or heart rate keeps the effort easy.
   </p>

   <h2 id="open">Open steps and the lap button</h2>
   <p>
    A step doesn’t have to end on time or distance. An open step runs until you press the lap button: “ride to the bottom of the climb, then lap”,
    or “easy until you’re clear of town”. Outdoors that’s often more useful than a fixed warm-up, because the road decides when the interval can
    start. A step can also have no target at all, which is fine for a warm-up you ride by feel.
   </p>

   <h2 id="which">Which target when</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Session</th><th>Best target</th><th>Why</th></tr></thead>
     <tbody>
      <tr><td>Recovery spin</td><td>Heart rate, or power ceiling</td><td>The only job is staying easy.</td></tr>
      <tr><td>Endurance</td><td>Heart rate or power range</td><td>Either works; heart rate is less fiddly on rolling roads.</td></tr>
      <tr><td>Tempo, sweet spot, threshold</td><td>Power</td><td>Long, steady and precise; heart rate is too slow to settle.</td></tr>
      <tr><td>VO2max, 2–5 min</td><td>Power (or effort)</td><td>Heart rate lags too far behind short efforts.</td></tr>
      <tr><td>Sprints, under 30 s</td><td>Open step, no target</td><td>Go as hard as you can; a range only distracts.</td></tr>
      <tr><td>Cadence drills</td><td>Cadence plus an effort target</td><td>Cadence sets the legs, the second target keeps it easy.</td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="ftp">Why your FTP matters before you export</h2>
   <p>
    Most structured cycling workouts write power as a percentage of FTP, and SurgeIQ Lab does too. The percentage only becomes watts on the Edge,
    using the FTP stored on the Edge. Take <strong>2 × 20 min at 95% FTP</strong>:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>FTP on the Edge</th><th>Target</th><th>If your real FTP is 220 W</th></tr></thead>
     <tbody>
      <tr><td className="num">250 W</td><td className="num">≈ 238 W</td><td>108% of your actual threshold. The first interval hurts, the second one fails.</td></tr>
      <tr><td className="num">220 W</td><td className="num">≈ 209 W</td><td>What the session was meant to be.</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    Thirty watts doesn’t look like much on paper. At threshold it’s the difference between a hard, controlled 20 minutes and blowing up at minute
    twelve. The reverse matters too: an FTP set too low gives you an easy day you thought was a hard one.
   </p>
   <ul>
    <li>Check the number on the Edge before you load a block of workouts. On the Edge 1040 it’s under Menu › My Stats › Training Zones › Power Zones, where you can view zones in watts or as % FTP. Garmin also lets you set zones in Garmin Connect.</li>
    <li>Some Edges can change FTP on their own after hard rides. That’s useful, but look at the number before an important session.</li>
    <li>After time off, the FTP you set months ago is probably too high. Ride by heart rate or effort until you’ve retested (see <Link to="/guides/ftp-and-power-zones/">cycling FTP and power zones explained</Link>).</li>
   </ul>
   <p>
    If you rebuilt the workout in Garmin Connect with <strong>fixed watts</strong>, none of this applies automatically: the targets stay at the watts
    you typed, whatever your FTP does next. Fine for one-off sessions; tedious across a training block.
   </p>

   <h2 id="exports">What SurgeIQ Lab exports</h2>
   <ul>
    <li><strong>Power</strong> stays a percentage of FTP in the file. The Edge applies its own FTP, so one file works for any rider and keeps working after a new test. If a step was written in watts, it exports in watts.</li>
    <li><strong>Heart rate</strong> exports as written: a beats-per-minute range, a percentage of maximum heart rate, or a zone.</li>
    <li><strong>Cadence</strong> exports as its own target, or as the second target when the step also has a power or heart-rate target.</li>
    <li><strong>Ramps</strong> (power rising across a step) aren’t possible in a Garmin workout file, so they export as a steady low–high range. Ride a ramp as a gradual build within that range.</li>
   </ul>
   <p>
    How each target is encoded in the file is covered in <Link to="/guides/fit-workout-files/#targets">how targets are stored in a FIT workout file</Link>.
   </p>

   <NextSteps items={[
    {to: '/tools/power-zones/', label: 'Check your zones in watts', why: 'Make sure the Edge FTP matches.', event: 'guide_to_tool'},
    {to: '/guides/structured-workouts-outdoors/', label: 'Targets on real roads', why: 'When the range meets the terrain.'},
    {to: '/guides/garmin-workout-troubleshooting/', label: 'Troubleshooting', why: 'Constant target alerts?'},
   ]}/>
  </Article>
 );
}
