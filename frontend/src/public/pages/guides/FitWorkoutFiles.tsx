import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {Flow, NextSteps, WorkoutFigure} from '../../components';
import {track} from '../../analytics';
import {previewFitWorkout, type FitPreview} from '../../publicApi';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/fit-workout-files/');
const EXAMPLE = EXAMPLES.classic;

// The actual FIT messages SurgeIQ Lab's exporter produces for the example,
// fetched from the same code that builds downloads.
function FitMessages() {
 const [preview, setPreview] = useState<FitPreview | null>(null);
 const [error, setError] = useState('');
 useEffect(() => {
  previewFitWorkout(EXAMPLE.name, EXAMPLE.structure).then(setPreview).catch(err => setError(err.message));
 }, []);
 if (error) return <p className="muted small">Couldn’t load the live example ({error}). The table below describes the same fields.</p>;
 if (!preview) return <p className="muted small" role="status">Loading the encoded example…</p>;
 return (
  <div className="table-scroll">
   <table>
    <thead><tr><th>#</th><th>Name</th><th>Intensity</th><th>Duration</th><th>Target</th><th>Low / high</th></tr></thead>
    <tbody>
     {preview.steps.map(s => (
      <tr key={s.message_index}>
       <td className="num">{s.message_index}</td>
       <td>{s.wkt_step_name || '—'}</td>
       <td>{s.intensity || '—'}</td>
       <td className="num">{s.duration_type}{s.duration_value !== undefined ? ` = ${s.duration_value}` : ''}</td>
       <td className="num">{s.target_type}{s.target_value !== undefined ? ` = ${s.target_value}` : ''}</td>
       <td className="num">{s.custom_target_value_low !== undefined ? `${s.custom_target_value_low} / ${s.custom_target_value_high}` : '—'}</td>
      </tr>
     ))}
    </tbody>
   </table>
  </div>
 );
}

export default function FitWorkoutFiles() {
 useEffect(() => { track('fit_info_viewed', {page: meta.path}); }, []);
 return (
  <Article
   meta={meta}
   lede="Bike computers don’t read training plans — they read files. This guide follows one structured workout from a plan to a Garmin Edge, and shows exactly what goes into the FIT workout file on the way."
   outline={[
    {id: 'journey', label: 'The journey'},
    {id: 'fit', label: 'What FIT is'},
    {id: 'workout-vs-activity', label: 'Workout vs activity files'},
    {id: 'inside', label: 'Inside a workout file'},
    {id: 'targets', label: 'How targets are stored'},
    {id: 'repeats', label: 'How repeats are stored'},
    {id: 'example', label: 'A real encoded example'},
    {id: 'device', label: 'Getting it onto a device'},
    {id: 'limits', label: 'Limitations'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Build a workout and download its FIT file'}]}
   sources={[
    {label: 'Garmin FIT SDK — Workout file type', href: 'https://developer.garmin.com/fit/file-types/workout/'},
    {label: 'Garmin FIT SDK — Encoding workout files (cookbook)', href: 'https://developer.garmin.com/fit/cookbook/encoding-workout-files/'},
    {label: 'Garmin support — manually installing a file on an Edge', href: 'https://support.garmin.com/en-US/?faq=rzvP53Si4O3barYoXzw5L7'},
   ]}
   methodology={<p>Technical details follow Garmin’s published FIT documentation. SurgeIQ Lab writes files with Garmin’s official FIT SDK; compatibility claims are limited to what we have implemented. We have not verified loading FIT workout files onto Wahoo devices and don’t claim it.</p>}
  >
   <h2 id="journey">The journey</h2>
   <Flow label="From training plan to bike computer" steps={[
    {title: 'Training plan', detail: 'weeks of workouts'},
    {title: 'Workout', detail: 'e.g. VO2max 4 × 5'},
    {title: 'Steps', detail: 'warmup · 4 × work/recover · cooldown'},
    {title: 'Structured workout', detail: 'durations + targets'},
    {title: 'FIT workout file', detail: '.fit'},
    {title: 'Bike computer', detail: 'step-by-step guidance'},
   ]}/>
   <WorkoutFigure structure={EXAMPLE.structure} caption="The example used throughout this guide: VO2max 4 × 5 (10 min warmup, 4 × 5 min at 105–110% FTP with 3 min recovery, 10 min cooldown)."/>

   <h2 id="fit">What FIT is</h2>
   <p>
    FIT (Flexible and Interoperable Data Transfer) is a compact binary file format defined by Garmin for fitness data. The same format
    is used for several kinds of file, each identified by a “file type” in the file’s header message.
   </p>

   <h2 id="workout-vs-activity">Workout files vs activity files</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th></th><th>FIT workout file</th><th>FIT activity file</th></tr></thead>
     <tbody>
      <tr><td>Describes</td><td>What to do: steps, durations, targets</td><td>What happened: a recorded ride</td></tr>
      <tr><td>Created by</td><td>A coach, an app, or you — before the ride</td><td>The device, during the ride</td></tr>
      <tr><td>Contains</td><td>Workout and workout-step messages</td><td>Records of power, heart rate, GPS, laps…</td></tr>
      <tr><td>In SurgeIQ Lab</td><td>What “Download FIT” produces</td><td>What you import from Strava</td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="inside">Inside a workout file</h2>
   <p>Garmin’s specification requires three kinds of message, in this order:</p>
   <ol>
    <li><strong>File ID</strong> — marks the file as a workout.</li>
    <li><strong>Workout</strong> — one message with the sport (cycling), the workout name and the number of steps.</li>
    <li><strong>Workout steps</strong> — one per step, numbered from 0, in the order they are performed.</li>
   </ol>
   <p>Each step carries an <strong>intensity</strong> (warmup, active, recovery, rest, cooldown), a <strong>duration</strong> (time, distance, or open — ended by the lap button), a <strong>target</strong>, and optionally a name and a note.</p>

   <h2 id="targets">How targets are stored</h2>
   <p>Power and heart-rate targets can be relative or absolute, distinguished by reserved number ranges:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Target</th><th>Stored as</th><th>Example</th></tr></thead>
     <tbody>
      <tr><td>Power, % of FTP</td><td>0–1000 = percent of FTP</td><td className="num">105–110% → 105 / 110</td></tr>
      <tr><td>Power, watts</td><td>watts + 1000</td><td className="num">250–280 W → 1250 / 1280</td></tr>
      <tr><td>Heart rate, % of max</td><td>0–100 = percent of max HR</td><td className="num">70–80% → 70 / 80</td></tr>
      <tr><td>Heart rate, bpm</td><td>bpm + 100</td><td className="num">135–150 bpm → 235 / 250</td></tr>
      <tr><td>Cadence</td><td>rpm, no offset</td><td className="num">95–105 rpm → 95 / 105</td></tr>
     </tbody>
    </table>
   </div>
   <div className="note">
    <p><strong>Why your FTP setting matters.</strong> A percent-of-FTP target stays a percentage in the file, and the device converts it using the FTP stored on the device. If the device’s FTP differs from the one you plan with, the watts on screen will too. SurgeIQ Lab keeps targets as percentages for exactly this portability.</p>
   </div>

   <h2 id="repeats">How repeats are stored</h2>
   <p>
    A repeat is a special step placed after the steps it repeats. Its duration type is “repeat until steps complete”, its duration value
    points back to the first step of the block, and its target value is the number of repetitions. So “4 × (work, recovery)” is three
    messages — work, recovery, repeat — not eight.
   </p>

   <h2 id="example">A real encoded example</h2>
   <p>These are the workout-step messages SurgeIQ Lab’s exporter produces for the example workout (time durations are in milliseconds):</p>
   <FitMessages/>
   <p className="small muted">Step 3 is the repeat: duration value 1 means “repeat from step 1”, target value 4 means four times.</p>

   <h2 id="device">Getting it onto a device</h2>
   <ul>
    <li><strong>Garmin Edge:</strong> connect by USB and copy the file into the <code>Garmin/NewFiles</code> folder; the device files it under workouts after you disconnect.</li>
    <li><strong>Garmin Connect:</strong> it can’t import a workout file. Rebuild the workout in its editor and send it from there instead.</li>
    <li><strong>Direct Garmin Connect / Wahoo sync:</strong> not available in SurgeIQ Lab. Both require approval through their developer programmes.</li>
    <li><strong>Trainer apps:</strong> SurgeIQ Lab can also export .ZWO (Zwift) and .ERG files for indoor sessions; <Link to="/guides/erg-vs-slope-mode/">ERG vs slope mode</Link> explains how each stores power.</li>
   </ul>
   <p>The full route, from download to starting the workout on the bike, is in <Link to="/guides/export-workout-to-garmin/">how to export a cycling workout to your Garmin Edge</Link>.</p>

   <h2 id="limits">Limitations</h2>
   <ul>
    <li>FIT has no ramp step; SurgeIQ Lab exports a ramp as a steady range and warns you.</li>
    <li>A workout file carries no calendar date. Plan exports name files by date or plan day instead.</li>
    <li>Zone targets (e.g. “HR zone 2”) use the zones configured on the device.</li>
    <li>How a device displays names, notes and secondary targets varies by model.</li>
   </ul>

   <NextSteps items={[
    {to: '/guides/export-workout-to-garmin/', label: 'Export a workout to your Garmin', why: 'USB or Garmin Connect, step by step.'},
    {to: '/tools/workout-builder/', label: 'Build and download a FIT workout', why: 'Try it with your own intervals.', event: 'guide_to_tool'},
    {to: '/guides/read-a-structured-workout/', label: 'Reading structured workouts', why: 'Notation and charts explained.'},
    {to: '/tools/power-zones/', label: 'Check your zones', why: 'Make sure the device FTP matches yours.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
