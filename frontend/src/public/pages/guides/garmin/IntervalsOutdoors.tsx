import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../../Article';
import {NextSteps} from '../../../components';
import {pageMeta} from '../../../site';
import {GARMIN, SeriesNav} from './shared';

const PATH = '/guides/structured-workouts-outdoors/';
const meta = pageMeta(PATH);

export default function IntervalsOutdoors() {
 return (
  <Article
   meta={meta}
   lede={<>The Edge runs the same workout on the road as on the trainer, but a trainer never has a stop sign. Most outdoor interval problems are solved before you leave, by picking a road that fits the session, and the rest by knowing when to ignore the screen.</>}
   outline={[
    {id: 'difference', label: 'Trainer vs road'},
    {id: 'roads', label: 'Match the road to the session'},
    {id: 'interruptions', label: 'Lights, descents, junctions'},
    {id: 'setup', label: 'Set the Edge up for the road'},
    {id: 'groups', label: 'Group rides'},
    {id: 'guide', label: 'A guide, not the coach'},
   ]}
   sources={[GARMIN.indoorTrainer, GARMIN.stop1040, GARMIN.stop540]}
   methodology={<p>The Edge controls mentioned are from Garmin’s Edge 540 and 1040 manuals (October 2026). The rest is practical road-training advice, not Garmin documentation: what makes outdoor intervals work and what makes them dangerous.</p>}
  >
   <SeriesNav current={PATH}/>

   <h2 id="difference">Trainer vs road</h2>
   <p>
    Indoors, the workout is the only thing happening. A smart trainer can even hold the watts for you: Garmin’s Edge manuals describe pairing one
    and following a workout with the resistance set for you (<Link to="/guides/erg-vs-slope-mode/">ERG vs slope mode</Link> explains the trade-offs). Every interval
    starts on time and ends on time, though many riders hold slightly different power indoors (<Link to="/guides/indoor-vs-outdoor-power/">indoor vs outdoor
    power</Link>).
   </p>
   <p>
    Outdoors, the gradient changes, the wind changes, cars appear, the road tips downhill just as the interval starts. Power is noisier, intervals
    get interrupted, and the Edge doesn’t know any of that is happening. It counts down regardless. So the work moves to before the ride: choosing
    where you’ll do each part of the session.
   </p>

   <h2 id="roads">Match the road to the session</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Session</th><th>Road you want</th><th>Road to avoid</th></tr></thead>
     <tbody>
      <tr><td>VO2max, 5 × 5 min</td><td>A steady climb of five minutes or more, ridden five times: gravity keeps the pressure on and you can’t coast. Recover on the way down, then turn at the bottom.</td><td>Flat roads with junctions: five minutes at VO2 effort on the flat is fast, and fast means traffic and decisions.</td></tr>
      <tr><td>Threshold, 2 × 20 min</td><td>One long climb, or a quiet road with twenty minutes and no stops.</td><td>Anything with lights, a technical descent or a village in the middle.</td></tr>
      <tr><td>Sweet spot, tempo</td><td>Rolling roads are fine; hold the range on average rather than second by second.</td><td>Busy roads where you’ll spend the interval braking.</td></tr>
      <tr><td>Sprints</td><td>Flat or slightly uphill, good sightlines, no junctions, nobody around.</td><td>Anywhere you couldn’t safely be at full speed with your head down.</td></tr>
      <tr><td>Endurance</td><td>Anywhere you enjoy riding. Use a heart-rate target so the hills don’t turn it into tempo.</td><td>A route with so much climbing that “easy” stops being possible.</td></tr>
      <tr><td>Recovery</td><td>Flat, quiet, short.</td><td>The group ride.</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    If the only road you have doesn’t fit the session, change the session before you go. Two 20-minute threshold intervals on a road with three
    traffic lights and a technical descent won’t be two intervals; they’ll be six bits. Three 8-minute intervals on the one clear stretch you have
    are a better workout than that.
   </p>

   <h2 id="interruptions">Lights, descents and junctions</h2>
   <ul>
    <li><strong>Stop signs and red lights:</strong> the Edge says 300 W for another two minutes and there’s a stop sign ahead. Stop. The interval can wait. Pause the step while you’re stopped (swipe up on the Edge 840, 1040 or 1050; hold Menu on the Edge 540), or accept a short break in the middle and carry on.</li>
    <li><strong>Descents:</strong> no target is worth chasing downhill. Plan the route so descents fall in the recoveries. If one lands mid-interval, sit up, descend properly, and pick the effort back up at the bottom.</li>
    <li><strong>Junctions and roundabouts:</strong> back off before you get there, not at the line. Nobody gets fitter from a near miss.</li>
    <li><strong>Missed one?</strong> Use the previous-step control to run it again on a better stretch, or let it go. One lost interval won’t change your fitness; a crash while forcing it in might cost you the week.</li>
   </ul>

   <h2 id="setup">Set the Edge up for the road</h2>
   <ul>
    <li><strong>One workout screen, few fields, big numbers:</strong> step time remaining, target, smoothed power, heart rate. You should be able to read it in a glance, then look back at the road.</li>
    <li><strong>Use the warm-up to get there.</strong> If the session needs a climb fifteen minutes from home, that’s your <Link to="/guides/cycling-warm-up/">warm-up</Link>. If the warm-up ends early, press Lap at the bottom of the climb instead of starting the first interval on the way through town.</li>
    <li><strong>Trust the beeps.</strong> The Edge counts down and beeps before each step. That’s your cue to check the road ahead, not to stare at the screen.</li>
   </ul>

   <h2 id="groups">Group rides</h2>
   <p>
    Group rides and structured intervals don’t mix. The group decides the pace, the turns and where the efforts happen; your Edge doesn’t. If there’s
    a group ride in your week, treat it as its own session (often the hard one), not as a place to fit in 2 × 20. And if a workout says “recovery”,
    the bunch ride is the wrong answer however slow they promise it will be.
   </p>

   <h2 id="guide">Your Garmin is a guide, not the coach riding the bike</h2>
   <p>
    The workout was written before anyone knew how today would go. You’re the one on the bike, so you get to overrule it. Change or stop the
    session when:
   </p>
   <ul>
    <li><strong>The target feels far harder than it should.</strong> If the first interval at a familiar target is a fight, your FTP may be out of date or you’re carrying fatigue. Drop the target a few percent, cut a rep, or ride the rest as endurance.</li>
    <li><strong>Heart rate is unusual for you.</strong> Much higher than normal for an easy effort, or it won’t come up at all. Note it and ride home easy; a bike computer can’t tell you why. If you feel unwell, with chest pain, dizziness or breathlessness out of proportion to the effort, stop riding and get medical help.</li>
    <li><strong>The legs aren’t there.</strong> Give it the warm-up and one interval. If they’re still flat, it’s an endurance day.</li>
    <li><strong>The weather turns.</strong> Wet roads, strong gusts or real heat change what’s safe and what’s sensible. Shorten it, or take it indoors another day.</li>
    <li><strong>Traffic makes it unsafe.</strong> No interval is worth it.</li>
    <li><strong>Something mechanical.</strong> A rubbing brake or a slipping gear isn’t something to push through for the last rep.</li>
    <li><strong>The target doesn’t fit the terrain.</strong> 120% FTP on a false flat into a headwind, or anything on a descent: ride the effort the session intended, not the number.</li>
   </ul>
   <p>
    A modified session still counts toward your training, and it costs far less than a crash or two weeks spent digging out of a hole. With a SurgeIQ Lab
    account (invite-only for now), the ride you did is matched to the session you planned, so a shortened workout shows up as what it was.
    See <Link to="/guides/recovery-in-training-plans/">how recovery fits into a training plan</Link> for adjusting the days after.
   </p>

   <NextSteps items={[
    {to: '/guides/start-workout-garmin-edge/', label: 'Edge controls mid-ride', why: 'Pause, skip, repeat, end.'},
    {to: '/guides/garmin-workout-targets/', label: 'Power or heart rate?', why: 'Which target suits which road.'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'What each session is for.'},
   ]}/>
  </Article>
 );
}
