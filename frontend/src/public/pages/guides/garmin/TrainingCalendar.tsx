import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {Flow, NextSteps} from '../../../components';
import {GARMIN_ENABLED} from '../../../../features';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/garmin-training-calendar/';
const meta = pageMeta(PATH);

const WEEK = [
 ['Monday', 'Recovery'], ['Tuesday', 'Threshold'], ['Wednesday', 'Endurance'], ['Thursday', 'Recovery'],
 ['Friday', 'VO2max'], ['Saturday', 'Long ride'], ['Sunday', 'Endurance'],
];

export default function TrainingCalendar() {
 return (
  <Article
   meta={meta}
   lede={<>A workout appears on a day in your Edge’s training calendar only if it was scheduled in Garmin Connect and sent from there. A FIT file copied over USB has no date, so it sits in the workout list. SurgeIQ Lab can’t write to your Garmin calendar today, but you can still get a week onto it by rebuilding the structured sessions in Garmin Connect. It takes some typing.</>}
   outline={[
    {id: 'goal', label: 'The week you want on the Edge'},
    {id: 'garmin', label: 'What Garmin supports'},
    {id: 'today', label: 'Doing it with SurgeIQ Lab today'},
    {id: 'status', label: 'Available now vs later'},
    {id: 'habits', label: 'Making it stick'},
   ]}
   sources={[GARMIN.trainingPlans, GARMIN.trainingCalendar, GARMIN.calendarOverwrite, GARMIN.followFromConnect, GARMIN.fitWorkout, GARMIN.trainingApi]}
   methodology={<p>Garmin’s behaviour is taken from the Edge 1040 manual (training plans and the training calendar) and the fēnix 7 manual, which spells out that sending scheduled workouts replaces the calendar on the device; the Edge manuals we checked don’t say either way. Checked October 2026. SurgeIQ Lab’s side describes the product as it is, with account features marked as invite-only.</p>}
  >
   <SeriesNav current={PATH}/>

   <h2 id="goal">The week you want on the Edge</h2>
   <p>A typical week from a plan looks like this, and the aim is for each session to show up on its day without you thinking about it:</p>
   <div className="table-scroll">
    <table>
     <thead><tr>{WEEK.map(([day]) => <th key={day}>{day.slice(0, 3)}</th>)}</tr></thead>
     <tbody><tr>{WEEK.map(([day, session]) => <td key={day}>{session}</td>)}</tr></tbody>
    </table>
   </div>
   <Flow label="From weekly plan to Edge calendar" steps={[
    {title: 'Weekly plan', detail: 'seven sessions'},
    {title: 'Garmin Connect calendar', detail: 'each on its day'},
    {title: 'Sync', detail: 'phone, Wi‑Fi or USB'},
    {title: 'Edge training calendar', detail: 'pick today, ride'},
   ]}/>

   <h2 id="garmin">What Garmin supports</h2>
   <ul>
    <li>Workouts in Garmin Connect can be put on dates in your Garmin Connect calendar.</li>
    <li>Scheduled workouts sent to the Edge appear in its training calendar. On the Edge 1040 that’s Training › Training Plan, the calendar icon, then a day, where you can view or start the workout.</li>
    <li>Garmin’s fēnix 7 manual states that sending scheduled workouts from Garmin Connect overwrites the training calendar already on the device. If a session vanishes after you change the week, re-send the whole schedule.</li>
    <li>A FIT workout file has no field for a calendar date. Copied over USB, it lands in Training › Workouts with everything else.</li>
   </ul>
   <p>
    Training apps that fill your Garmin calendar automatically do it through Garmin’s Training API, which needs Garmin’s approval as a developer
    partner. A downloaded file can’t do that part.
   </p>

   <h2 id="today">Doing it with SurgeIQ Lab today</h2>
   <h3>Option 1: the workout list, no calendar</h3>
   <p>
    Download the workouts, copy them onto the Edge over USB, and each day pick the right one from Training › Workouts. A whole week downloads as one
    .zip, its files named by date. Unzip it and copy the .fit files. On the Edge the workouts show by name, not date, so a week with two
    “Endurance ride” sessions has two identical entries; load the day’s workout the night before if that bothers you. Steps in{' '}
    <Link to="/guides/export-workout-to-garmin/#usb">how to export a cycling workout to your Garmin Edge</Link>.
   </p>
   <h3>Option 2: rebuild and schedule in Garmin Connect</h3>
   <ol>
    <li>On Sunday evening, open next week’s plan in SurgeIQ Lab.</li>
    <li>For each structured session, build it in Garmin Connect’s workout editor (<Link to="/guides/send-workout-to-garmin-edge/#build">how</Link>).</li>
    <li>Put each one on its day in the Garmin Connect calendar.</li>
    <li>Sync the Edge, then check Training › Training Plan on the device.</li>
   </ol>
   <p>
    Only rebuild what needs structure. An easy spin or an endurance ride doesn’t need a workout file to be ridden properly. The threshold and VO2max
    days do. In the week above that’s two workouts to type, not seven. If you ride the same key sessions most weeks, save them once in Garmin
    Connect and just reschedule them.
   </p>

   <h2 id="status">Available now vs coming later</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Feature</th><th>Status</th></tr></thead>
     <tbody>
      <tr><td>Build a workout and download a FIT file (free, no account)</td><td>Available now</td></tr>
      <tr><td>Weekly plan with Export to Garmin on each ride, and the whole week as a .zip</td><td>With a free account (invite-only for now)</td></tr>
      <tr><td>Each session linked to the ride that completed it</td><td>With a free account (invite-only for now)</td></tr>
      <tr><td>Sending a session straight to its day on the Garmin calendar</td><td>{GARMIN_ENABLED ? 'With a free account, once you connect Garmin: you choose Send for each workout' : 'Not available yet: needs Garmin’s approval to use its Training API'}</td></tr>
      <tr><td>Edits in SurgeIQ Lab updating your Garmin calendar</td><td>{GARMIN_ENABLED ? 'For workouts you’ve sent. The app tells you if an update didn’t reach Garmin and the workout needs sending again' : 'Not available yet, for the same reason'}</td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="habits">Making it stick</h2>
   <p>
    Sessions move around during a week, and the Edge doesn’t mind. If Tuesday’s threshold becomes Wednesday’s, start it from Training › Workouts on
    Wednesday rather than re-scheduling everything at 10 p.m. Keep the hard days apart: two hard sessions back to back because the calendar got
    shuffled is how a good week goes sideways. See{' '}
    <Link to="/guides/recovery-in-training-plans/">how recovery fits into a training plan</Link>.
   </p>

   <NextSteps items={[
    {to: '/guides/send-workout-to-garmin-edge/', label: 'Build a workout in Garmin Connect', why: 'The step-by-step for each session.'},
    {to: '/guides/start-workout-garmin-edge/', label: 'Start it on the Edge', why: 'From the calendar or the workout list.'},
    {to: '/guides/garmin-workout-troubleshooting/', label: 'Troubleshooting', why: 'Calendar out of date on the Edge?'},
   ]}/>
  </Article>
 );
}
