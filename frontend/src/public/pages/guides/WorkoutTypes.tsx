import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/endurance-threshold-vo2/');

export default function WorkoutTypes() {
 return (
  <Article
   meta={meta}
   lede="Endurance, threshold and VO2max sessions look different because they ask different things of you. Here is what each is typically for, how it is usually built, and how they share a week."
   outline={[
    {id: 'glance', label: 'At a glance'},
    {id: 'endurance', label: 'Endurance'},
    {id: 'threshold', label: 'Threshold'},
    {id: 'vo2', label: 'VO2max'},
    {id: 'short', label: 'Short, hard efforts'},
    {id: 'week', label: 'Sharing a week'},
    {id: 'mistakes', label: 'Common mistakes'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Load these examples in the builder'}, {to: '/tools/power-zones/', label: 'Your zones in watts'}]}
   sources={[
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'power levels referenced for intensity ranges'},
    {label: 'Seiler, S. (2010). What is best practice for training intensity and duration distribution in endurance athletes? International Journal of Sports Physiology and Performance, 5(3), 276–291', href: 'https://doi.org/10.1123/ijspp.5.3.276'},
   ]}
   methodology={<p>Ranges use SurgeIQ Lab’s zone boundaries (see <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link>). Durations are typical examples, not prescriptions.</p>}
  >
   <h2 id="glance">At a glance</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Type</th><th>Typical intensity</th><th>Typical structure</th><th>Feels like</th></tr></thead>
     <tbody>
      <tr><td><strong>Endurance</strong></td><td className="num">55–75% FTP</td><td>One long steady block</td><td>Conversational</td></tr>
      <tr><td><strong>Threshold</strong></td><td className="num">90–105% FTP</td><td>2–4 blocks of ~8–20 min</td><td>Hard but controlled</td></tr>
      <tr><td><strong>VO2max</strong></td><td className="num">105–120% FTP</td><td>4–6 × 3–5 min, similar recovery</td><td>Very hard; breathing maxed by the end</td></tr>
      <tr><td><strong>Anaerobic / sprints</strong></td><td className="num">120%+ FTP</td><td>Many short efforts, 10 s–2 min</td><td>All-out, brief</td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="endurance">Endurance</h2>
   <p>
    Long, steady rides in zone 2 make up most training time for most endurance cyclists. Research on how well-trained endurance
    athletes distribute their training consistently finds a large share at low intensity (Seiler, 2010). These rides are easy to
    underrate and easy to overcook: the target is steady and sustainable, not a slow race. <Link to="/guides/aerobic-decoupling/">Aerobic decoupling</Link> shows
    whether a steady ride stayed aerobic from start to finish.
   </p>
   <WorkoutFigure structure={EXAMPLES.endurance.structure} caption="Endurance 90: warmup, 70 min at 60–70% FTP, cooldown."/>

   <h2 id="threshold">Threshold</h2>
   <p>
    Threshold work sits around FTP. Sessions split the time into a few long blocks so you can hold a controlled, near-FTP effort
    with short recoveries. Even pacing matters more than the exact number: the last block should look like the first. Just below it,
    <Link to="/guides/sweet-spot-training/"> sweet spot training</Link> trades a little intensity for longer, more repeatable blocks, and
    <Link to="/guides/over-under-intervals/"> over-under intervals</Link> alternate just below and just above FTP within each block.
   </p>
   <WorkoutFigure structure={EXAMPLES.threshold.structure} caption="Threshold 3 × 10: 3 × 10 min at 95–100% FTP with 5 min recovery."/>

   <h2 id="vo2">VO2max</h2>
   <p>
    VO2max intervals are hard efforts of a few minutes above FTP, with recoveries about as long as the work. They are demanding,
    so they are usually a small part of the week and are best done fresh.
   </p>
   <WorkoutFigure structure={EXAMPLES.vo2.structure} caption="VO2max 5 × 3: 5 × 3 min at 110–120% FTP with 3 min recovery."/>

   <h2 id="short">Short, hard efforts</h2>
   <p>
    Efforts from a few seconds to two minutes above 120% FTP train sprinting and the ability to handle surges. Because they are so
    short, many riders pair them with a cadence target and full concentration on form.
   </p>
   <WorkoutFigure structure={EXAMPLES.sprints.structure} caption="30/30s: 10 × 30 s at 120–140% FTP with 30 s easy."/>

   <h2 id="week">Sharing a week</h2>
   <p>
    Hard sessions are usually separated by easy days so each gets done well, and the total weekly load rises gradually across a plan
    with lighter weeks in between. A simple example week with two quality sessions:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Day</th><th>Session</th></tr></thead>
     <tbody>
      <tr><td>Mon</td><td>Rest</td></tr>
      <tr><td>Tue</td><td>VO2max 5 × 3</td></tr>
      <tr><td>Wed</td><td>Recovery spin 45 min</td></tr>
      <tr><td>Thu</td><td>Threshold 3 × 10</td></tr>
      <tr><td>Fri</td><td>Rest or easy</td></tr>
      <tr><td>Sat</td><td>Endurance 90–150 min</td></tr>
      <tr><td>Sun</td><td>Endurance or recovery</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    This is an illustration of the principle, not a plan to follow; the right mix depends on your goal, history and available time.
    <Link to="/guides/polarized-vs-pyramidal-training/"> Polarized vs pyramidal training</Link> compares the two common ways to split a week’s intensity.
   </p>

   <h2 id="mistakes">Common mistakes</h2>
   <ul>
    <li>Riding endurance days too hard, then being too tired to hit the hard days properly.</li>
    <li>Starting threshold and VO2max intervals above the range and fading.</li>
    <li>Cutting recoveries short — it changes the session into a different one.</li>
    <li>Stacking hard days with no easy day between them.</li>
   </ul>

   <NextSteps items={[
    {to: '/tools/workout-builder/', label: 'Try these in the builder', why: 'Load an example, adjust it, download a FIT file.', event: 'guide_to_tool'},
    {to: '/guides/recovery-in-training-plans/', label: 'Recovery in a plan', why: 'What makes hard sessions work.'},
    {to: '/guides/road-race-vs-criterium/', label: 'Road race vs criterium', why: 'How these workouts map to each kind of race.'},
   ]}/>
  </Article>
 );
}
