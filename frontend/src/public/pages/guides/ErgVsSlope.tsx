import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {ErgTorqueChart} from '../../ErgCharts';

const meta = pageMeta('/guides/erg-vs-slope-mode/');

export default function ErgVsSlope() {
 return (
  <Article
   meta={meta}
   lede="Use ERG mode for steady intervals and recoveries at a set power: the trainer changes its resistance to hold the target whatever your cadence, so every interval lands on the number. Switch ERG off for sprints and short all-out efforts, for very easy targets below what the trainer can resist, and when you want to practise pacing, because in ERG the trainer reacts to your cadence rather than letting you decide the effort."
   outline={[
    {id: 'modes', label: 'How each mode works'},
    {id: 'erg', label: 'When ERG helps'},
    {id: 'off', label: 'When to turn it off'},
    {id: 'files', label: 'What sets the watts'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a workout'},
    {to: '/tools/power-zones/', label: 'Your zones in watts'},
   ]}
   sources={[
    {label: 'Zwift Support: ERG Mode in Workouts', href: 'https://support.zwift.com/en_us/erg-mode-in-workouts-SkQJC8OEH',
     note: 'how ERG sets resistance from cadence, free ride blocks and the resistance floor'},
    {label: 'Zwift Support: Workout Mode for Cycling', href: 'https://support.zwift.com/en_us/workout-mode-for-cycling-HkhS0S0F',
     note: 'turning ERG on and off during a workout and adjusting intensity'},
   ]}
   methodology={<p>
    Mode behaviour follows Zwift’s support documentation; other apps and trainer makers describe the same principles, though controls and
    names differ. The torque figures come from power = torque × angular velocity, as in the <Link to="/guides/cycling-cadence/">cadence
    guide</Link>. File formats and SurgeIQ Lab’s export behaviour come from SurgeIQ Lab’s own exporter. We didn’t find controlled studies
    comparing training outcomes in ERG and slope mode, so the guide makes no claim that one produces better results. The export options
    describe SurgeIQ Lab as of November 2026, and app settings can change; recheck both before revising this guide.
   </p>}
  >
   <h2 id="modes">ERG holds the target for you; slope mode leaves it to you</h2>
   <p>A smart trainer can control its resistance in two main ways:</p>
   <ul>
    <li>
     <strong>ERG mode</strong> (from “ergometer”): the app sends a target in watts, and the trainer changes its resistance to match. Zwift’s
     support documentation describes the rule: at a lower cadence the trainer adds resistance to hold the target, and at a higher cadence it
     reduces resistance. Road gradient doesn’t affect resistance during ERG intervals.
    </li>
    <li>
     <strong>Slope or SIM mode:</strong> the trainer simulates the road. Resistance follows the virtual gradient, and the watts you produce
     depend on your gear and cadence, as they would outside.
    </li>
   </ul>
   <p>
    Most trainers and apps also have a fixed resistance or level mode, where the brake stays at a set level and your power again depends on
    gear and cadence.
   </p>
   <ErgTorqueChart/>
   <p>
    In ERG, cadence changes force, not power. A side effect: if your cadence sags late in a hard interval, the trainer adds resistance, which
    makes the pedals heavier still. Zwift recommends a steady cadence or gradual changes for the smoothest ride.
   </p>

   <h2 id="erg">ERG suits steady work at a known target</h2>
   <p>ERG does what a structured workout asks: it holds each step at its target and switches to the next on time. That makes it a good fit for:</p>
   <ul>
    <li>Endurance and recovery steps, where the hard part is staying easy.</li>
    <li>
     Sweet spot and threshold intervals, such as 3 × 15 min at 88–94% FTP. With an FTP of 250 W the target is about 228 W, and ERG keeps you
     there instead of drifting up on a fresh start or down as you tire.
    </li>
    <li>Longer VO2max intervals, such as 4 × 5 min at 105–110% FTP, where an even effort matters more than a fast start.</li>
   </ul>
   <p>
    Because the trainer holds the power, you can concentrate on cadence, position and breathing. If an interval is too hard on the day, most
    apps let you scale the targets: Zwift’s workout mode adjusts intensity by up to 25% either way while ERG is on.
   </p>

   <h2 id="off">Turn ERG off for sprints, pacing practice and very easy targets</h2>
   <p>ERG adjusts resistance in response to cadence, which takes a moment. That works for steady efforts, but it fits badly in three situations:</p>
   <ul>
    <li>
     <strong>Sprints and short all-out efforts.</strong> In a sprint you want to choose the gear and the force yourself. Many structured
     workouts, including Zwift’s, put sprints in free ride blocks, where ERG switches off automatically and you control the effort with gears
     and cadence.
    </li>
    <li>
     <strong>Pacing practice.</strong> Outdoors nothing holds the watts for you. Riding some intervals in slope or resistance mode, and hitting
     the targets yourself, practises the pacing you’ll need on the road. <Link to="/guides/pacing-a-climb/">Pacing a climb</Link> covers what
     to aim for.
    </li>
    <li>
     <strong>Targets below the trainer’s resistance floor.</strong> Every trainer has a minimum resistance. If a recovery target is lower than
     that, the trainer can’t reduce resistance enough, and power stays above the target. Zwift’s example: a 60 W target on a trainer whose
     minimum is 65 W. Shifting to an easier gear brings the power down.
    </li>
   </ul>
   <p>
    Riding without ERG doesn’t make a workout less structured. You still follow the same steps and targets; you just hold them yourself. If
    your targets feel harder indoors in any mode, see <Link to="/guides/indoor-vs-outdoor-power/">why power is often lower indoors</Link>.
   </p>

   <h2 id="files">The workout file and the app’s FTP decide the watts</h2>
   <p>Structured workouts reach trainer apps as files, and the two common formats store power differently:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Format</th><th scope="col">How power is stored</th><th scope="col">What you ride</th></tr></thead>
     <tbody>
      <tr><th scope="row">.ZWO (Zwift)</th><td>As a fraction of FTP, e.g. 0.90</td><td>90% of the FTP set in the app</td></tr>
      <tr><th scope="row">.ERG</th><td>As absolute watts, e.g. 225 W</td><td>225 W, whatever the app’s FTP</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    So the same workout can come out differently. If a 90% step is exported as .ERG from an FTP of 250 W, the file says 225 W. Exported as .ZWO
    and ridden in an app where your FTP is 240 W, the same step is 216 W. Keep the FTP the same everywhere you train, and re-export .ERG files
    after your FTP changes. <Link to="/guides/fit-workout-files/">FIT workout files</Link> explains the same issue for bike computers.
   </p>
   <p>
    Both formats hold one power value per step and only support power targets. A workout written with ranges or heart rate targets has to be
    simplified to fit them.
   </p>

   <h3>Getting a workout onto a trainer from SurgeIQ Lab</h3>
   <p className="small muted">This section describes SurgeIQ Lab as of November 2026. Recheck it if the export options change.</p>
   <ul>
    <li>The free <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> downloads a FIT workout file for a bike computer.</li>
    <li>
     .ZWO and .ERG export is part of the <Link to="/accounts/">free accounts</Link> (invite-only for now). Those exports use the FTP confirmed in
     your profile, write power ranges at their midpoint, and flag steps the format can’t hold, such as heart rate targets, rather than
     dropping them silently.
    </li>
   </ul>

   <section aria-labelledby="faq">
    <h2 id="faq">Questions</h2>
    {meta.faq!.map(item => (
     <React.Fragment key={item.q}>
      <h3>{item.q}</h3>
      <p>{item.a}</p>
     </React.Fragment>
    ))}
   </section>

   <NextSteps items={[
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build a session to ride indoors.', event: 'guide_to_tool'},
    {to: '/guides/cycling-cadence/', label: 'Cycling cadence', why: 'Why the same watts feel different at different cadences.'},
    {to: '/guides/structured-workouts-outdoors/', label: 'Intervals outdoors', why: 'The same workout on the road.'},
   ]}/>
  </Article>
 );
}
