import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {AccountCta, Flow, NextSteps, WorkoutFigure} from '../../../components';
import {STRAVA_ENABLED} from '../../../../features';
import {pageMeta} from '../../../site';
import {Faq, GARMIN, SeriesNav, THRESHOLD_2X15} from './shared';

const PATH = '/guides/export-workout-to-garmin/';
const meta = pageMeta(PATH);

export default function ExportToGarmin() {
 return (
  <Article
   meta={meta}
   lede={<>Download the workout as a FIT file and copy it onto your Edge over USB; in the morning it’s under Training › Workouts. Garmin Connect can’t import that file, so if you want the session on your Garmin calendar, or want to send it from your phone, you rebuild it in Garmin Connect instead.</>}
   outline={[
    {id: 'short', label: 'The short version'},
    {id: 'what', label: 'What you’re sending'},
    {id: 'export', label: '1. Export from SurgeIQ Lab'},
    {id: 'routes', label: '2. Pick a route to the Edge'},
    {id: 'usb', label: 'Route A: USB file'},
    {id: 'connect', label: 'Route B: Garmin Connect'},
    {id: 'ride', label: '3. Find it and ride it'},
    {id: 'checklist', label: 'Night-before checklist'},
    {id: 'loop', label: 'After the ride'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Build a workout and download its FIT file'}, {to: '/tools/power-zones/', label: 'Check your power zones'}]}
   sources={[GARMIN.followFromConnect, GARMIN.createInConnect, GARMIN.start1050, GARMIN.start1040, GARMIN.start840, GARMIN.start540,
    GARMIN.stop1040, GARMIN.transferFiles, GARMIN.newFiles, GARMIN.fitWorkout, GARMIN.trainingApi]}
   methodology={<p>Every Garmin step here comes from Garmin’s current owner’s manuals for the Edge 540, 840, 1040 and 1050, checked in October 2026 and linked under Sources. Menus on older Edges can differ. SurgeIQ Lab is described as it works today: free accounts aren’t open yet, so anything that needs one is marked. SurgeIQ Lab has no direct connection to Garmin.</p>}
  >
   <SeriesNav current={PATH}/>

   <h2 id="short">The short version</h2>
   <ol>
    <li>Download the workout from SurgeIQ Lab as a FIT workout file.</li>
    <li>Plug your Edge into a computer and copy the file into the <code>Garmin/NewFiles</code> folder.</li>
    <li>Disconnect the Edge properly. It files the workout into its workout list.</li>
    <li>On the bike: Training › Workouts › choose the workout › Ride, then press start.</li>
   </ol>
   <p>
    If you train from the workout list, that’s the whole job. If you want the session on the Garmin calendar, or you’d rather send it from your
    phone than find a cable, rebuild it in Garmin Connect. Garmin Connect won’t import the file itself (<a href="#connect">Route B</a> explains).
   </p>

   <h2 id="what">What you’re sending</h2>
   <p>A structured workout is the session written as steps, each with a length and a target. Take a standard threshold session:</p>
   <div className="note">
    <p><strong>Threshold 2 × 15</strong></p>
    <p>Warm-up: 15 min easy<br/>Main set: 2 × 15 min at 95–100% FTP, 5 min easy between<br/>Cool-down: 10 min easy</p>
   </div>
   <p>The Edge runs that as five steps, one after another:</p>
   <Flow label="Threshold 2 × 15 as Garmin workout steps" steps={[
    {title: 'Warm-up', detail: '15 min easy'},
    {title: 'Interval 1', detail: '15 min @ 95–100% FTP'},
    {title: 'Recovery', detail: '5 min easy'},
    {title: 'Interval 2', detail: '15 min @ 95–100% FTP'},
    {title: 'Cool-down', detail: '10 min easy'},
   ]}/>
   <WorkoutFigure structure={THRESHOLD_2X15} caption="Threshold 2 × 15, the example used across these guides. Bar height shows the target as a percentage of FTP."/>
   <p>
    With the workout on the Edge you don’t have to remember “fifteen hard, five easy, fifteen hard”, and nothing gets taped to the stem. The Edge
    shows the current step and its target, counts down to the next one and beeps before it changes.
   </p>
   <p>
    A <strong>workout</strong> file describes a ride that hasn’t happened yet. An <strong>activity</strong> file is a ride that has (what your
    Edge records), and a <strong>course</strong> is a route to follow. Garmin handles the three differently, which is why a workout file can’t be
    uploaded just anywhere. The file itself is covered in{' '}
    <Link to="/guides/fit-workout-files/">what’s inside a FIT workout file</Link>.
   </p>

   <h2 id="export">Step 1: Export the workout from SurgeIQ Lab</h2>
   <h3>Available now: the free workout builder</h3>
   <p>
    No account needed. Build the session in the <Link to="/tools/workout-builder/">workout builder</Link> (warm-up, intervals, repeats and
    cool-down, with % FTP, watts, heart-rate or cadence targets), then select <strong>Download FIT workout</strong>. You get one .fit file
    holding the workout’s name, each step’s length and target, the repeats, and any note you added to a step. Nothing goes to Garmin and nothing is
    saved; the file lands in your downloads folder.
   </p>
   <h3>Coming with free accounts: your weekly plan</h3>
   <p>Accounts aren’t open yet. Once they are, your week sits on the <strong>This Week</strong> page, and each ride on it has:</p>
   <ul>
    <li><strong>View workout</strong>: the step chart, the duration and the heart-rate, power and RPE targets.</li>
    <li><strong>Why this workout?</strong>: the reason the session is in your week.</li>
    <li><strong>Edit</strong>: move it, change its length or number of intervals, or make it easier. The structured workout is rebuilt, so the next file you download matches.</li>
    <li><strong>Export to Garmin</strong>: <strong>Download .FIT</strong> for the Edge, plus trainer-app files for indoor sessions.</li>
   </ul>
   <p>
    You can also download every ride in the week as one .zip. What you won’t find is a button that sends workouts to Garmin Connect. The page says
    so: sending workouts into someone’s Garmin account needs Garmin’s approval for its Training API, and SurgeIQ Lab doesn’t have it.
   </p>
   <AccountCta className="btn btn-ghost" event="training_plan_cta" soon>Open your weekly plan</AccountCta>
   <h3>Check it before you export</h3>
   <p>Thirty seconds tonight saves a confused interval tomorrow. Look at:</p>
   <ul>
    <li>total time, and whether it fits the time you have;</li>
    <li>the warm-up: long enough for what comes after it?</li>
    <li>interval length, number of repeats and the recovery between them;</li>
    <li>the cool-down;</li>
    <li>the targets and what they’re based on. A % FTP target becomes watts using the FTP set on your Edge, not the one in SurgeIQ Lab (see <Link to="/guides/garmin-workout-targets/#ftp">why your FTP matters</Link>).</li>
   </ul>

   <h2 id="routes">Step 2: Pick a route onto the Edge</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th></th><th>Route A: copy the file over USB</th><th>Route B: rebuild in Garmin Connect</th></tr></thead>
     <tbody>
      <tr><td>What you do</td><td>Copy the .fit file onto the Edge</td><td>Type the workout into Garmin Connect, then send it</td></tr>
      <tr><td>Time</td><td>About a minute</td><td>A few minutes per workout</td></tr>
      <tr><td>You need</td><td>A computer and the Edge’s USB cable</td><td>A Garmin Connect account and the app or website</td></tr>
      <tr><td>On the Garmin calendar</td><td>No: it goes in the workout list</td><td>Yes, if you schedule it</td></tr>
      <tr><td>Wireless</td><td>No</td><td>Yes: phone, Wi‑Fi or Garmin Express</td></tr>
      <tr><td>Targets</td><td>Exactly as written, % FTP included</td><td>Whatever you type in</td></tr>
     </tbody>
    </table>
   </div>
   <p>For tomorrow’s session, if you’re at a computer, Route A is quicker and nothing gets lost in the retyping.</p>

   <h2 id="usb">Route A: copy the file over USB</h2>
   <ol>
    <li>Plug the Edge into your computer with its USB cable.</li>
    <li>Open the Edge in your file browser (on Windows it shows up as a portable device or drive), then open <code>Garmin</code> and then <code>NewFiles</code>.</li>
    <li>Copy the downloaded .fit file into <code>NewFiles</code>.</li>
    <li>Eject the Edge before you unplug it.</li>
    <li>On the Edge, open Training › Workouts. The workout is listed under its name.</li>
   </ol>
   <p>
    On a Mac, Garmin’s Edge 1040 manual says the computer won’t see the Edge by default and points you to Garmin Express for
    working with its files. Riders often use a separate file-transfer app to reach the folders, but Garmin doesn’t document that, so we can’t
    promise it for your setup. If the cable is the problem, Route B skips it.
   </p>
   <p>
    For a whole week at once, unzip the download and copy the .fit files, not the .zip. On your computer the files are named by date;
    on the Edge each workout shows only its own name, so two rides called “Endurance ride” look identical in the list. Load each one the night
    before, or delete last week’s copies as you go.
   </p>

   <h2 id="connect">Route B: rebuild it in Garmin Connect</h2>
   <p>
    Garmin documents no way to import a workout file into Garmin Connect. Its import feature is for activities, rides that already happened. What
    Garmin Connect can do is build the same workout in its own editor and send it to your Edge:
   </p>
   <ol>
    <li>In the Garmin Connect app, open the menu and select Training & Planning › Workouts › Create a Workout. On the website, it’s Training & Planning › Workouts.</li>
    <li>Choose cycling and enter the steps from SurgeIQ Lab: warm-up, each interval and recovery (or a repeat block), and cool-down, with the same lengths and targets.</li>
    <li>Save it and give it a name you’ll recognise on the Edge.</li>
    <li>Select Send to Device (or the send icon), choose your Edge, and sync.</li>
   </ol>
   <p>
    If you type power in as fixed watts, convert from the FTP you trust first: 95–100% of 250 W is 238–250 W. Fixed watts don’t move when your FTP
    does, so you’ll have to edit those workouts after a new test. The full walk-through, including how to check that the sync went through,
    is in <Link to="/guides/send-workout-to-garmin-edge/">how to send a workout from Garmin Connect to your Edge</Link>. Route B is also how a session
    gets a date on the Garmin calendar; see <Link to="/guides/garmin-training-calendar/">putting a training plan on the Garmin calendar</Link>.
   </p>

   <h2 id="ride">Step 3: Find it and ride it</h2>
   <p>On an Edge 540, 840, 1040 or 1050:</p>
   <ol>
    <li>Select Training › Workouts.</li>
    <li>Choose the workout.</li>
    <li>Select Ride.</li>
    <li>Press the start button.</li>
   </ol>
   <p>
    The Edge shows the current step, its target and your numbers. As a step is about to end it beeps and counts you into the next one. The lap button
    ends a step early and moves on. Model-by-model controls for pausing, repeating and ending steps are in{' '}
    <Link to="/guides/start-workout-garmin-edge/">how to start a structured workout on a Garmin Edge</Link>.
   </p>

   <h2 id="checklist">The night-before checklist</h2>
   <ul>
    <li>Edge charged, and the power meter and heart-rate strap paired and on fresh batteries.</li>
    <li>The FTP on the Edge matches the one your plan uses.</li>
    <li>The workout is under Training › Workouts. Open it and scroll the steps once.</li>
    <li>A road picked for the session. Two 15-minute threshold intervals need two uninterrupted 15-minute stretches, which rules out most commutes (more in <Link to="/guides/structured-workouts-outdoors/">riding intervals outdoors</Link>).</li>
    <li>Old copies of the same workout deleted, so you don’t start last week’s version.</li>
   </ul>

   <h2 id="loop">After the ride: {STRAVA_ENABLED && 'Strava, and '}planned vs completed</h2>
   <p>Getting the workout onto the Edge is half the loop. The other half is what happens to the ride afterwards:</p>
   <Flow label="From plan to completed ride" steps={[
    {title: 'Plan', detail: 'SurgeIQ Lab writes the workout'},
    {title: 'Execute', detail: 'the Edge steps you through it'},
    {title: 'Record', detail: 'the Edge records the ride'},
    STRAVA_ENABLED ? {title: 'Sync', detail: 'the ride reaches Strava'} : {title: 'Upload', detail: 'you add the ride’s FIT file'},
    {title: 'Analyze', detail: 'planned vs completed'},
    {title: 'Adapt', detail: 'coming later'},
   ]}/>
   <div className="table-scroll" style={{marginTop: 16}}>
    <table>
     <thead><tr><th>Available now</th><th>With a free account (invite-only for now)</th><th>Coming later</th></tr></thead>
     <tbody>
      <tr>
       <td>Build a workout, download the FIT file and ride it from the Edge’s workout list.</td>
       <td>A weekly plan with Export to Garmin on each ride or the whole week; {STRAVA_ENABLED ? 'rides imported from Strava' : 'rides you upload as FIT files'}; each planned session matched to the ride that completed it, with time against plan and average heart rate and power.</td>
       <td>Upcoming sessions that adjust themselves to what you rode. Direct sending to Garmin Connect only if Garmin approves it.</td>
      </tr>
     </tbody>
    </table>
   </div>
   <p>
    {STRAVA_ENABLED
     ? 'The Sync step depends on your own Garmin Connect account being linked to Strava; SurgeIQ Lab reads rides from Strava, not from Garmin.'
     : 'The Upload step is yours: copy the ride’s FIT file from the Edge, or download it from Garmin Connect, and upload it to SurgeIQ Lab, which doesn’t read rides from Garmin.'}{' '}
    See <Link to="/accounts/">what free accounts will include</Link>.
   </p>

   <Faq path={PATH} title="Questions about getting workouts onto a Garmin"/>

   <NextSteps items={[
    {to: '/guides/start-workout-garmin-edge/', label: 'Start the workout on your Edge', why: 'Where it is, and the buttons mid-ride.'},
    {to: '/guides/garmin-workout-targets/', label: 'Targets and FTP on Garmin', why: 'Why the watts on the screen might be wrong.'},
    {to: '/guides/garmin-workout-troubleshooting/', label: 'Troubleshooting', why: 'Workout missing? File won’t import?'},
   ]}/>
  </Article>
 );
}
