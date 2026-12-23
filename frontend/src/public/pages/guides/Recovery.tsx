import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/recovery-in-training-plans/');

export default function Recovery() {
 return (
  <Article
   meta={meta}
   lede="Training only works if you recover from it. Recovery shows up at every level of a plan — inside a workout, between sessions, and across weeks."
   outline={[
    {id: 'levels', label: 'Four levels of recovery'},
    {id: 'intervals', label: 'Between intervals'},
    {id: 'rides', label: 'Recovery rides'},
    {id: 'rest', label: 'Rest days'},
    {id: 'weeks', label: 'Lighter weeks'},
    {id: 'adjust', label: 'When to adjust'},
    {id: 'app', label: 'How SurgeIQ Lab uses it'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Build a recovery ride'}]}
   methodology={<p>This guide describes widely used training practice in general terms. It is not medical advice; see a qualified professional about illness, injury or unusual fatigue.</p>}
  >
   <h2 id="levels">Four levels of recovery</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Level</th><th>What it is</th><th>Example</th></tr></thead>
     <tbody>
      <tr><td>Within a workout</td><td>Easy riding between work intervals</td><td>3 min at 50–60% FTP between VO2max efforts</td></tr>
      <tr><td>Between sessions</td><td>Easy days after hard ones</td><td>A 45 min recovery spin</td></tr>
      <tr><td>Rest days</td><td>No training</td><td>One or more days a week</td></tr>
      <tr><td>Across weeks</td><td>Periodic lighter weeks</td><td>Reduced volume after a few building weeks</td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="intervals">Between intervals</h2>
   <p>
    Recoveries inside a workout are part of its design. Longer recoveries let each effort be done at the target; shorter ones make
    the session harder in a different way. That is why a structured workout specifies them and why you should ride them as written.
   </p>

   <h2 id="rides">Recovery rides</h2>
   <p>
    A recovery ride is short and very easy — below about 55% FTP — often with a relaxed, comfortable cadence. The common failure is
    riding it too hard. If it doesn’t feel almost too easy, it probably isn’t a recovery ride.
   </p>
   <WorkoutFigure structure={EXAMPLES.recovery.structure} caption="Recovery spin 45: 45 minutes below 55% FTP at 85–95 rpm."/>

   <h2 id="rest">Rest days</h2>
   <p>Complete rest days give the body and the schedule room. Many plans put them after the hardest days or before long weekend rides.</p>

   <h2 id="weeks">Lighter weeks</h2>
   <p>
    Many plans build load for a few weeks and then include a lighter week with less volume and fewer hard sessions, before building again.
    The exact rhythm varies by rider and coach; the principle is that load rises in steps with room to absorb it.
    <Link to="/guides/training-load-fitness-fatigue/"> Training load, fitness and fatigue</Link> shows what an easy week does to the numbers, and
    <Link to="/guides/season-periodization/"> planning a season</Link> shows where lighter weeks fit around base, build and taper.
   </p>

   <h2 id="adjust">When to adjust</h2>
   <p>Consider swapping a hard session for an easy one, or resting, when:</p>
   <ul>
    <li>you can’t reach the targets that were achievable recently, especially early in a session;</li>
    <li>easy rides feel unusually hard (<Link to="/guides/rpe-cycling/">rating them by RPE</Link> makes this easier to spot), or heart rate is unusually high for a given power;</li>
    <li>sleep, illness or stress has been poor.</li>
   </ul>
   <p>Moving one workout is rarely a problem; pushing through repeatedly is where plans go wrong. If symptoms persist, speak to a professional.
    After a week or more off, <Link to="/guides/time-off-cycling/">coming back from time off</Link> covers how to rebuild.</p>

   <h2 id="app">How SurgeIQ Lab uses it</h2>
   <p>
    Recovery rides, rest days and recoveries between intervals are all ordinary steps and workouts in SurgeIQ Lab plans. The app’s daily
    suggestion also leans towards recovery: when your readiness is low or recent fatigue is high relative to your fitness, it
    suggests a recovery session instead of intensity. It is a rule of thumb from your logged data, not a diagnosis.
   </p>
   <p><Link to="/training/">More on how training fits together</Link>.</p>

   <NextSteps items={[
    {to: '/guides/endurance-threshold-vo2/', label: 'Workout types', why: 'The hard sessions that recovery supports.'},
    {to: '/guides/structured-training/', label: 'Structured training', why: 'Recoveries as part of workout design.'},
    {to: '/tools/workout-builder/', label: 'Build a recovery ride', why: 'Set a “below 55% FTP” target and cadence.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
