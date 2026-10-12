import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {Flow, NextSteps} from '../../../components';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/send-workout-to-garmin-edge/';
const meta = pageMeta(PATH);

export default function SendFromConnect() {
 return (
  <Article
   meta={meta}
   lede={<>In Garmin Connect, open Training & Planning › Workouts, find the workout, select Send to Device, then let the Edge sync. Saving a workout is not the same as sending it, and sending isn’t done until the Edge has synced. Most “it’s not on my Garmin” problems are one of those two.</>}
   outline={[
    {id: 'when', label: 'When to use Garmin Connect'},
    {id: 'build', label: 'Build the workout'},
    {id: 'targets', label: 'Entering targets'},
    {id: 'send', label: 'Send it to the Edge'},
    {id: 'sync', label: 'Make sure it synced'},
    {id: 'models', label: 'Which Edges this covers'},
   ]}
   tools={[{to: '/tools/power-zones/', label: 'Turn % FTP into watts'}]}
   sources={[GARMIN.createInConnect, GARMIN.followFromConnect, GARMIN.createOnDevice, GARMIN.repeats, GARMIN.sync, GARMIN.wifi]}
   methodology={<p>The menu paths are quoted from Garmin’s Edge 1040 and 1050 manuals (October 2026). Garmin redesigns Garmin Connect screens from time to time, so a button may move even when the path stays the same. Where Garmin doesn’t document a detail, such as the exact names of every step type in the editor, we describe the idea rather than invent a label.</p>}
  >
   <SeriesNav current={PATH}/>

   <Flow label="How a workout reaches the Edge through Garmin Connect" steps={[
    {title: 'SurgeIQ Lab', detail: 'the workout you planned'},
    {title: 'Garmin Connect', detail: 'rebuilt in the workout editor'},
    {title: 'Send to Device', detail: 'or put on the calendar'},
    {title: 'Sync', detail: 'phone, Wi‑Fi or USB'},
    {title: 'Garmin Edge', detail: 'Training › Workouts'},
   ]}/>

   <h2 id="when">When to use Garmin Connect instead of the file</h2>
   <p>
    SurgeIQ Lab gives you a FIT workout file, and the quickest way onto an Edge is copying it over USB (see{' '}
    <Link to="/guides/export-workout-to-garmin/">how to export a cycling workout to your Garmin Edge</Link>). Garmin Connect can’t import that file,
    so going through Garmin Connect means typing the workout into its editor. It’s worth the few minutes when:
   </p>
   <ul>
    <li>you want the session on a date in the Garmin calendar;</li>
    <li>you don’t have a computer handy, or your Mac won’t see the Edge;</li>
    <li>you ride the same session every week and want it saved in Garmin Connect for good.</li>
   </ul>

   <h2 id="build">Build the workout in Garmin Connect</h2>
   <h3>On your phone (Garmin Connect app)</h3>
   <ol>
    <li>Open the menu.</li>
    <li>Select Training & Planning › Workouts › Create a Workout.</li>
    <li>Choose the activity: cycling.</li>
    <li>Add the steps (below).</li>
    <li>Select Save, enter a name and select Save again.</li>
   </ol>
   <h3>On a computer (connect.garmin.com)</h3>
   <ol>
    <li>Sign in at connect.garmin.com.</li>
    <li>Go to Training & Planning › Workouts.</li>
    <li>Create a new cycling workout, add the steps and save it.</li>
   </ol>
   <p>
    The website is easier for anything with more than a few steps, because the bigger screen means less scrolling and fewer typos. Use the phone
    when you’re out of the house or making a quick change.
   </p>
   <h3>Copying the steps across</h3>
   <p>Keep SurgeIQ Lab’s step chart open beside the editor and enter it top to bottom. For Threshold 2 × 15:</p>
   <ol>
    <li>Warm-up, 15 minutes, easy.</li>
    <li>Interval, 15 minutes, 95–100% FTP.</li>
    <li>Recovery, 5 minutes, easy.</li>
    <li>Interval, 15 minutes, 95–100% FTP.</li>
    <li>Cool-down, 10 minutes, easy.</li>
   </ol>
   <p>
    For longer sets, put the interval and its recovery in a repeat block instead of typing them five times. Garmin workouts support repeating a
    group of steps a set number of times, or until a time or another condition is reached. Name the workout the way you’ll want to find it at 6 a.m.:
    “Tue Threshold 2×15” beats “Workout 3”.
   </p>

   <h2 id="targets">Entering targets</h2>
   <p>
    Garmin cycling workouts can use power, heart-rate and cadence targets, and a step can carry a second target as well, such as a power target with
    a cadence range on top. SurgeIQ Lab writes power as a percentage of FTP. If you enter fixed watts in Garmin Connect, convert first:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Workout says</th><th>FTP 220 W</th><th>FTP 250 W</th><th>FTP 280 W</th></tr></thead>
     <tbody>
      <tr><td>95–100% FTP</td><td className="num">209–220 W</td><td className="num">238–250 W</td><td className="num">266–280 W</td></tr>
      <tr><td>88–93% FTP</td><td className="num">194–205 W</td><td className="num">220–233 W</td><td className="num">246–260 W</td></tr>
      <tr><td>60–70% FTP</td><td className="num">132–154 W</td><td className="num">150–175 W</td><td className="num">168–196 W</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    Fixed watts stay fixed. After a new FTP test, every workout you entered in watts needs editing, while a % FTP target on the Edge simply follows
    the new number. That trade-off is covered in{' '}
    <Link to="/guides/garmin-workout-targets/">power, heart-rate and cadence targets in Garmin workouts</Link>.
   </p>

   <h2 id="send">Send it to the Edge</h2>
   <ol>
    <li>In the app (menu) or on the website, go to Training & Planning › Workouts.</li>
    <li>Find the workout you saved.</li>
    <li>Select the send icon or <strong>Send to Device</strong>.</li>
    <li>Follow the prompts and choose your Edge if you have more than one Garmin device.</li>
   </ol>
   <p>
    That queues the workout for the Edge. It isn’t on the Edge until the next sync. If you’d rather it showed up on a particular day, schedule it on
    the Garmin Connect calendar instead (see <Link to="/guides/garmin-training-calendar/">the Garmin calendar guide</Link>).
   </p>

   <h2 id="sync">Make sure it synced</h2>
   <p>Garmin documents three ways an Edge syncs with Garmin Connect:</p>
   <ul>
    <li><strong>Garmin Connect app on your phone.</strong> A paired Edge syncs automatically when it’s within about 10 m (30 ft) of your phone. Turn the Edge on next to your phone and give it a minute; opening the app on your phone is a good nudge.</li>
    <li><strong>Wi‑Fi.</strong> Edges that support it can connect over a known network, once you’ve set Wi‑Fi up through the Garmin Connect app or Garmin Express.</li>
    <li><strong>Garmin Express over USB.</strong> Plug the Edge into a computer running Garmin Express.</li>
   </ul>
   <p>
    Then check the Edge itself: Training › Workouts should list the workout under the name you gave it. Do this the night before. Finding out at the
    trailhead that the phone was in airplane mode is how threshold days turn into “endurance, I suppose” days. If it still isn’t there, see{' '}
    <Link to="/guides/garmin-workout-troubleshooting/">Garmin workout troubleshooting</Link>.
   </p>

   <h2 id="models">Which Edges this covers</h2>
   <p>
    Garmin’s Edge 1040 and 1050 manuals describe this exact flow, and the Edge 540 and 840 use the same Training › Workouts list on the device.
    Older and entry-level Edges may name things differently or not support every target type; check your model’s manual on Garmin’s site.
   </p>

   <NextSteps items={[
    {to: '/guides/start-workout-garmin-edge/', label: 'Start it on the Edge', why: 'The menus and buttons once you’re rolling.'},
    {to: '/guides/garmin-training-calendar/', label: 'Schedule a week', why: 'Get each session onto its day.'},
    {to: '/guides/export-workout-to-garmin/', label: 'The USB route instead', why: 'Faster for one workout tomorrow.'},
   ]}/>
  </Article>
 );
}
