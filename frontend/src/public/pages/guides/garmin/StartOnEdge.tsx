import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {NextSteps} from '../../../components';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/start-workout-garmin-edge/';
const meta = pageMeta(PATH);

export default function StartOnEdge() {
 return (
  <Article
   meta={meta}
   lede={<>Helmet on, Edge on, workout loaded. On an Edge 540, 840, 1040 or 1050, select Training › Workouts, choose the workout, select Ride, then press start. Once you’re rolling, the lap button ends the current step and starts the next, which covers most of what a red light or a missed interval throws at you.</>}
   outline={[
    {id: 'before', label: 'Before you roll out'},
    {id: 'start', label: 'Starting the workout'},
    {id: 'screen', label: 'What the screen shows'},
    {id: 'controls', label: 'Skip, repeat, pause, end'},
    {id: 'calendar', label: 'Scheduled workouts'},
    {id: 'after', label: 'When it’s done'},
    {id: 'older', label: 'Other Edge models'},
   ]}
   tools={[{to: '/tools/power-zones/', label: 'Check your power zones'}]}
   sources={[GARMIN.start540, GARMIN.stop540, GARMIN.start840, GARMIN.stop840, GARMIN.start1040, GARMIN.stop1040,
    GARMIN.start1050, GARMIN.stop1050, GARMIN.trainingCalendar, GARMIN.score1050, GARMIN.powerZones]}
   methodology={<p>Menu paths and controls come from Garmin’s owner’s manual for each model named, checked in October 2026.</p>}
  >
   <SeriesNav current={PATH}/>

   <h2 id="before">Before you roll out</h2>
   <ul>
    <li>Wake the power meter (spin the cranks) and put the heart-rate strap on before you start, so the Edge has found both before the first target.</li>
    <li>Check the FTP. A % FTP target turns into watts using the FTP on the Edge; on the Edge 1040 it’s under Menu › My Stats › Training Zones › Power Zones. If the number dates from last spring, fix it now rather than halfway up the first interval.</li>
    <li>Make sure the workout is in the list. If it isn’t, go to <Link to="/guides/garmin-workout-troubleshooting/">troubleshooting</Link> before you leave; it won’t turn up on its own mid-ride.</li>
   </ul>

   <h2 id="start">Starting the workout</h2>
   <p>The same four steps on the Edge 540, 840, 1040 and 1050:</p>
   <ol>
    <li>Select <strong>Training › Workouts</strong>.</li>
    <li>Choose the workout. You can open it to check the steps first.</li>
    <li>Select <strong>Ride</strong>.</li>
    <li>Press the start/stop button to start the timer.</li>
   </ol>
   <p>
    On the Edge 1050 you can add a course before you select Ride, if you want the route on screen as well. Start the workout somewhere
    the warm-up can be a warm-up. Starting it in the driveway and spending ten minutes of “easy” in traffic is fine; starting it at the
    bottom of the climb with no warm-up isn’t.
   </p>

   <h2 id="screen">What the screen shows</h2>
   <p>
    Once you’re rolling, the Edge shows the current step, its target (if it has one) and your current numbers. When a step is about to end it
    sounds an alarm and counts down the time or distance to the next step, so the start of an interval doesn’t catch you mid-sip.
   </p>
   <p>
    If you drift outside a target, the Edge beeps and shows a message. Garmin’s manuals use heart rate as the example. On power, that can happen a
    lot; why, and how to stop it nagging, is in <Link to="/guides/garmin-workout-targets/">the targets guide</Link>.
   </p>

   <h2 id="controls">Skip, repeat, pause or end a step</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>To…</th><th>Edge 540 (buttons)</th><th>Edge 840, 1040, 1050 (touchscreen)</th></tr></thead>
     <tbody>
      <tr><td>End this step and start the next</td><td>Press Lap</td><td>Press Lap</td></tr>
      <tr><td>Pause the current step</td><td>Hold Menu, select pause</td><td>Swipe up from the bottom of the workout screen, select pause</td></tr>
      <tr><td>Go back and repeat the previous step</td><td>Hold Menu, select previous</td><td>Swipe up, select previous</td></tr>
      <tr><td>Jump to the next step</td><td>Hold Menu, select next</td><td>Swipe up, select next</td></tr>
      <tr><td>Stop the timer</td><td>Press start/stop</td><td>Press start/stop</td></tr>
      <tr><td>End the workout</td><td>Press Menu, select Stop Workout and confirm</td><td>Swipe down from the top, select Stop Workout on the controls widget and confirm</td></tr>
     </tbody>
    </table>
   </div>
   <p>How that plays out on the road:</p>
   <ul>
    <li><strong>Red light mid-interval:</strong> stop like everyone else. Pausing the step keeps the interval from ticking away while you wait; how you finish it is up to you.</li>
    <li><strong>Warm-up done early:</strong> if your legs are ready and the climb is here, press Lap and start the interval.</li>
    <li><strong>Interval wrecked by a descent or traffic:</strong> use previous to run it again on a better stretch, or let it go. One lost rep rarely matters; riding the next two badly to make up for it does.</li>
    <li><strong>Session isn’t happening:</strong> end the workout and ride home easy. The ride still records.</li>
   </ul>

   <h2 id="calendar">Scheduled workouts and the training calendar</h2>
   <p>
    Workouts scheduled in Garmin Connect and sent to the Edge also appear in its training calendar. On the Edge 1040 that’s
    Training › Training Plan, then the calendar icon, then the day, where you can view or start the workout. A FIT file copied over USB has no date,
    so it’s only in Training › Workouts. How to get a whole week onto the calendar is in{' '}
    <Link to="/guides/garmin-training-calendar/">the Garmin calendar guide</Link>.
   </p>

   <h2 id="after">When it’s done</h2>
   <p>
    Save the ride as usual. On the Edge 1050, workouts with power, heart-rate, speed or pace targets end with a <strong>workout execution
    score</strong>: how closely you rode the steps, weighted toward the hard parts, with the cool-down not counted. A low score on a windy day with
    three traffic lights says more about the road than about your fitness.
   </p>

   <h2 id="older">Other Edge models</h2>
   <p>
    The steps above are confirmed in Garmin’s manuals for the Edge 540, 840, 1040 and 1050. Older Edges and the Explore range lay their menus out
    differently, and some don’t support every target. Look up “Starting a Workout” in your model’s manual on Garmin’s site.
   </p>

   <NextSteps items={[
    {to: '/guides/structured-workouts-outdoors/', label: 'Riding intervals outdoors', why: 'Pick roads that fit the session.'},
    {to: '/guides/garmin-workout-targets/', label: 'Targets and FTP', why: 'What the numbers on screen mean.'},
    {to: '/guides/export-workout-to-garmin/', label: 'Getting the workout on', why: 'If it isn’t on the Edge yet.'},
   ]}/>
  </Article>
 );
}
