import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {NextSteps} from '../../../components';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/garmin-workout-troubleshooting/';
const meta = pageMeta(PATH);
const ids = ['missing', 'not-synced', 'wont-import', 'alerts', 'ftp-changed', 'skip', 'redo', 'edited', 'mac'];

// Extra detail under each question; the short answer comes from site.ts so it matches the FAQPage markup.
const DETAIL: Record<string, React.ReactNode> = {
 missing: (
  <ul>
   <li><strong>Copied over USB:</strong> check the file went into <code>Garmin/NewFiles</code> (not your downloads folder, and not as a .zip), then eject before unplugging. Restarting the Edge after copying is a common rider fix, though Garmin doesn’t document it.</li>
   <li><strong>Sent from Garmin Connect:</strong> see the next question.</li>
   <li><strong>Looking in the wrong place:</strong> a FIT file copied over USB is in Training › Workouts only, never on the calendar.</li>
   <li><strong>Unsupported device:</strong> structured workouts with power targets need an Edge that supports them. The guides here are checked against the Edge 540, 840, 1040 and 1050; for other models, check the manual.</li>
  </ul>
 ),
 'not-synced': (
  <p>
   The Garmin Connect app syncs a paired Edge automatically when it’s within about 10 m (30 ft) of your phone. Wi‑Fi works once it’s set up
   through the app or Garmin Express. Garmin Express over USB is the fallback that doesn’t depend on your phone. Full steps in{' '}
   <Link to="/guides/send-workout-to-garmin-edge/#sync">how to send a workout from Garmin Connect</Link>.
  </p>
 ),
 'wont-import': (
  <div className="table-scroll">
   <table>
    <thead><tr><th>File</th><th>What it is</th><th>Where it goes</th></tr></thead>
    <tbody>
     <tr><td>Activity (.fit, .gpx, .tcx)</td><td>A ride that happened</td><td>Garmin Connect import, Strava</td></tr>
     <tr><td>Course</td><td>A route to follow</td><td>Garmin Connect courses, or the Edge</td></tr>
     <tr><td>Workout (.fit)</td><td>A ride to do: steps and targets</td><td>The Edge’s <code>Garmin/NewFiles</code> folder over USB</td></tr>
    </tbody>
   </table>
  </div>
 ),
 alerts: (
  <p>
   Also check the range itself: a 5-watt window outdoors is asking for trouble. On heart rate, remember it lags. It’s normal to be “below target” for
   the first minute of an interval. More in <Link to="/guides/garmin-workout-targets/">power, heart-rate and cadence targets</Link>.
  </p>
 ),
 'ftp-changed': (
  <p>
   Nothing to re-download for a % FTP workout: change the FTP on the Edge (on the Edge 1040, Menu › My Stats › Training Zones › Power Zones) and every
   workout uses it. Worked numbers are in <Link to="/guides/garmin-workout-targets/#ftp">why your FTP matters</Link>.
  </p>
 ),
 skip: (
  <p>
   Use it at the end of a warm-up when you’re ready early, or to get out of an interval a junction has ruined. The full control table for each
   model is in <Link to="/guides/start-workout-garmin-edge/#controls">how to start a structured workout on a Garmin Edge</Link>.
  </p>
 ),
 redo: (
  <p>
   If the next stretch of road can’t take another full interval, move on. The plan can absorb one missing interval; it struggles with a rider who
   chases every one of them. See <Link to="/guides/structured-workouts-outdoors/">riding intervals outdoors</Link>.
  </p>
 ),
 edited: (
  <>
   <p>
    For workouts copied over USB, the old file stays on the Edge until you delete it, so you can end up with two workouts with the same name.
    Delete the old one from the Edge’s workout list. For scheduled workouts, Garmin’s fēnix 7 manual notes that sending scheduled workouts from
    Garmin Connect overwrites the training calendar on the device, so re-send the week rather than a single day if things look wrong.
   </p>
   <p>
    In SurgeIQ Lab accounts (invite-only for now), editing a session rebuilds its workout, but the Edge only gets the new version when you download and copy
    it again.
   </p>
  </>
 ),
 mac: (
  <p>
   If Garmin Express doesn’t get you to the folders you need, Route B in{' '}
   <Link to="/guides/export-workout-to-garmin/#connect">the export guide</Link> avoids the cable: rebuild the workout in Garmin Connect and sync
   from your phone.
  </p>
 ),
};

export default function Troubleshooting() {
 const faq = meta.faq || [];
 return (
  <Article
   meta={meta}
   lede={<>Most Garmin workout problems are one of three things: the workout never reached the Edge, the Edge is using a different FTP than you think, or the file was the wrong kind for where you put it.</>}
   outline={faq.map((item, i) => ({id: ids[i], label: item.q}))}
   sources={[GARMIN.followFromConnect, GARMIN.sync, GARMIN.wifi, GARMIN.transferFiles, GARMIN.stop1040, GARMIN.stop540,
    GARMIN.calendarOverwrite, GARMIN.powerZones, GARMIN.newFiles, GARMIN.fitWorkout]}
   methodology={<p>Fixes are based on Garmin’s Edge manuals (checked October 2026). Where a fix is something riders report but Garmin doesn’t document, such as restarting the Edge, we say so.</p>}
  >
   <SeriesNav current={PATH}/>
   {faq.map((item, i) => (
    <section key={item.q} aria-labelledby={ids[i]}>
     <h2 id={ids[i]}>{item.q}</h2>
     <p>{item.a}</p>
     {DETAIL[ids[i]]}
    </section>
   ))}

   <NextSteps items={[
    {to: '/guides/export-workout-to-garmin/', label: 'Start over: export to Garmin', why: 'The whole route, step by step.'},
    {to: '/guides/fit-workout-files/', label: 'What’s in a FIT workout file', why: 'Workout vs activity vs course, in detail.'},
    {to: '/contact/', label: 'Still stuck?', why: 'Tell us what you tried.'},
   ]}/>
  </Article>
 );
}
