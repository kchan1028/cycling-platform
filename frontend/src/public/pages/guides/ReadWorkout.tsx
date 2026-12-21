import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/read-a-structured-workout/');

export default function ReadWorkout() {
 return (
  <Article
   meta={meta}
   lede="Workout descriptions pack a lot into a short line. Here is how to read the notation, the chart, and the details that are easy to miss."
   outline={[
    {id: 'notation', label: 'The notation'},
    {id: 'chart', label: 'Reading the chart'},
    {id: 'repeats', label: 'Repeat blocks'},
    {id: 'ranges', label: 'Ranges, “below” and ramps'},
    {id: 'durations', label: 'Time, distance and lap'},
    {id: 'cadence', label: 'Cadence and instructions'},
    {id: 'executing', label: 'Executing it'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Rebuild this workout'}]}
  >
   <h2 id="notation">The notation</h2>
   <p>Take a common VO2max session:</p>
   <p style={{fontSize: '1.2rem', color: '#f5f7fb'}}><strong className="num">10 min warmup · 4 × (5 min @ 105–110% FTP / 3 min @ 50–60%) · 10 min cooldown</strong></p>
   <ul>
    <li><strong>4 ×</strong> — the part in brackets is done four times.</li>
    <li><strong>5 min @ 105–110% FTP</strong> — the work interval: five minutes, holding power between 105% and 110% of FTP.</li>
    <li><strong>/ 3 min @ 50–60%</strong> — the recovery after each work interval.</li>
    <li>Warmup and cooldown bracket the main set (<Link to="/guides/cycling-warm-up/">what goes in a warm-up</Link>).</li>
   </ul>
   <p>Total time: 10 + 4 × (5 + 3) + 10 = 52 minutes, of which 20 minutes are work.</p>

   <h2 id="chart">Reading the chart</h2>
   <WorkoutFigure structure={EXAMPLES.classic.structure}
    caption="Block width follows duration and height follows intensity. Blue blocks are easy (warmup, recovery, cooldown); orange blocks are work. The dashed line and “4×” mark the repeat block."/>
   <p>Charts like this let you see the shape of a session at a glance: how much of it is hard, how long the recoveries are relative to the work, and where the hardest part sits.</p>

   <h2 id="repeats">Repeat blocks</h2>
   <p>
    A repeat block is a group of steps with a count. It is not the same as writing the steps out eight times: the workout knows
    the steps belong together, so a bike computer can show “interval 2 of 4” and a coach can change the count in one place.
    Blocks can contain more than two steps — for example <Link to="/guides/over-under-intervals/">over-unders</Link> alternating 95% and 105% FTP.
   </p>
   <WorkoutFigure structure={EXAMPLES.sprints.structure}
    caption="10 × 30 s hard / 30 s easy: a repeat block of short efforts, followed by easy spinning and a cooldown."/>

   <h2 id="ranges">Ranges, “below” and ramps</h2>
   <ul>
    <li><strong>A range</strong> such as 105–110% gives a window to stay inside. Aim for the middle; drifting to the top on the first interval usually costs you the last.</li>
    <li><strong>“Below 60% FTP”</strong> sets a ceiling only — common for cooldowns and recovery.</li>
    <li><strong>A ramp</strong> (for example 50% rising to 75% over 10 minutes) changes the target during the step. Note that FIT workout files have no ramp step, so SurgeIQ Lab exports a ramp as a steady range and tells you so.</li>
   </ul>

   <h2 id="durations">Time, distance and lap</h2>
   <p>Most steps end after a time. Some end after a distance (useful outdoors on a known road) and some are “open”: they last until you press the lap button — handy for a warmup that ends when you reach the start of a climb.</p>
   <WorkoutFigure structure={EXAMPLES.openWarmup.structure}
    caption="An open, lap-controlled warmup followed by 2 × 15 min tempo. Open steps are drawn at a nominal width because their length isn’t known in advance."/>

   <h2 id="cadence">Cadence and instructions</h2>
   <p>
    A step may carry a cadence range (for example 95–110 rpm) alongside its power target, and a short instruction such as
    “stay seated” or “even pacing from the first minute”. Both travel with the workout into the FIT file, so they show on the device.
   </p>

   <h2 id="executing">Executing it</h2>
   <ul>
    <li>Know your FTP before the session so the percentages turn into sensible watts.</li>
    <li>Start the first interval at the bottom of the range; adjust after a minute.</li>
    <li>Take the recoveries as written — shortening them changes the workout.</li>
    <li>If you cannot hold the range on the last repeats, note it; it is useful information for the next session, not a failure.</li>
   </ul>
   <p>Want to see the file your bike computer receives? <Link to="/guides/fit-workout-files/" data-track="fit_info_viewed">What is a FIT workout file</Link>.</p>

   <NextSteps items={[
    {to: '/tools/workout-builder/', label: 'Build this workout', why: 'Load the example and change it.', event: 'guide_to_tool'},
    {to: '/guides/fit-workout-files/', label: 'FIT workout files', why: 'How these steps become a device file.', event: 'fit_info_viewed'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Workout types', why: 'Why a session has this shape.'},
   ]}/>
  </Article>
 );
}
