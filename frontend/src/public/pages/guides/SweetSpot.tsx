import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLE_FTP, SWEET_SPOT, loadPerHour, sessionComparison, sweetSpotSession, watts} from '../../sweetSpot';
import {SweetSpotBand} from '../../SweetSpotCharts';

const meta = pageMeta('/guides/sweet-spot-training/');

export default function SweetSpot() {
 const n = SWEET_SPOT.narrow, o = SWEET_SPOT.originator;
 const sessions = sessionComparison();
 const [endurance, sweet, threshold] = sessions;

 return (
  <Article
   meta={meta}
   lede={<>Sweet spot training is steady riding just below your FTP: {o.low}–{o.high}% of FTP in the definition of the coach who named it,
    and {n.low}–{n.high}% in many training plans. Coaches use it because it packs a lot of training into a short session while staying easy enough
    to repeat several times a week. It suits riders with limited time who want to build aerobic fitness, but it works best as one part of a
    plan, alongside easy riding, recovery and some harder intervals.</>}
   outline={[
    {id: 'what', label: 'What sweet spot is'},
    {id: 'why', label: 'Why coaches use it'},
    {id: 'sessions', label: 'What a session looks like'},
    {id: 'limits', label: 'Where it falls short'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a sweet spot workout'},
    {to: '/tools/power-zones/', label: 'Your sweet spot in watts'},
   ]}
   sources={[
    {label: 'Frank Overton, FasCat Coaching: Sweet Spot Training', href: 'https://fascatcoaching.com/blogs/training-tips/sweet-spot-training/',
     note: 'origin of the term and the 84–97% of FTP definition'},
    {label: 'TrainerRoad: Sweet Spot Training', href: 'https://www.trainerroad.com/sweet-spot-training', note: 'the 88–94% of FTP definition'},
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'the power levels the zones on this page follow'},
    {label: 'Cycling Weekly: Hit a plateau in your cycling fitness? It might be time to look past sweet spot training',
     href: 'https://cyclingweekly.com/fitness/training/hit-a-plateau-in-your-cycling-fitness-it-might-be-time-to-look-past-sweet-spot-training',
     note: 'the case for moving beyond sweet spot'},
   ]}
   methodology={<p>
    Sweet spot is a coaching method, and its definitions come from coaches and training platforms rather than one governing body; both
    published ranges are shown. Session loads use the same estimate as the <Link to="/tools/workout-builder/">workout builder</Link> (hours ×
    intensity² × 100, from each step’s %FTP target), and the zones are the ones SurgeIQ Lab uses. The sessions are general examples, not a
    plan for any individual rider. If you are new to hard efforts or have a health condition, check with a doctor before starting intense training.
   </p>}
  >
   <h2 id="what">Sweet spot sits between tempo and threshold, and its exact range depends on who defines it</h2>
   <p>
    Frank Overton of FasCat Coaching coined the term and defines sweet spot as {o.low}–{o.high}% of FTP, the top of tempo (zone 3) and the
    bottom of threshold (zone 4). Many training plans, including TrainerRoad’s, use a narrower {n.low}–{n.high}%. For a rider with
    a {EXAMPLE_FTP} W FTP, that is {watts(o.low)}–{watts(o.high)} W in the wide version and {watts(n.low)}–{watts(n.high)} W in the narrow one.
   </p>
   <SweetSpotBand/>
   <p>
    It should feel comfortably hard: you can speak in short sentences, and you could hold it a good deal longer than a threshold effort.
    Because the range is a percentage of FTP, it is only as accurate as your FTP; <Link to="/guides/ftp-and-power-zones/">FTP and power
    zones</Link> covers how FTP is estimated. Without a power meter, FasCat applies the same percentages to threshold heart
    rate; <Link to="/guides/heart-rate-zones/">heart rate zones</Link> explains how to find yours.
   </p>

   <h2 id="why">Coaches use it because it delivers a lot of training per hour and stays repeatable</h2>
   <p>
    Training load, the measure most training software uses, grows with the square of intensity. An hour at 65% of FTP scores
    about {loadPerHour(65)}; an hour at 91%, the middle of the narrow range, scores about {loadPerHour(91)}; an hour at FTP
    scores {loadPerHour(100)}. Sweet spot gets you most of the way to threshold-level load, at an intensity you can hold for longer and recover
    from sooner.
   </p>
   <p>Here are three sessions scored with the workout builder’s load estimate:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Session</th><th>Duration</th><th>Minutes at 88%+ FTP</th><th>Est. load</th></tr></thead>
     <tbody>
      {sessions.map(s => (
       <tr key={s.name}><td>{s.name}<br/><small className="muted">{s.summary}</small></td><td className="num">{s.minutes} min</td>
        <td className="num">{s.hardMinutes} min</td><td className="num">{s.load}</td></tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    The sweet spot session scores {sweet.load} in {sweet.minutes} minutes, against {endurance.load} for {endurance.minutes} minutes of endurance
    riding and {threshold.load} for the {threshold.minutes}-minute threshold session. That is the appeal for a rider with an hour or so on a
    weekday evening. Load is only an estimate of training stress, though: it doesn’t say what kind of fitness a session builds, and a higher
    number isn’t automatically better.
   </p>

   <h2 id="sessions">A typical session is two to four steady blocks of 10–20 minutes</h2>
   <p>
    Common formats are 3 × 15 min or 2 × 20 min in the sweet spot range, with about 5 minutes of easy riding between blocks. Riders usually
    progress by making the blocks longer or adding one, rather than by raising the power. Ride the blocks evenly from the first minute; the
    usual mistake is starting near threshold and fading.
   </p>
   <WorkoutFigure structure={sweetSpotSession(3, 15)} ftp={EXAMPLE_FTP} caption={`Sweet spot 3 × 15 at ${n.low}–${n.high}% FTP (${watts(n.low)}–${watts(n.high)} W at a ${EXAMPLE_FTP} W FTP) with 5 minutes of recovery: ${sweet.minutes} minutes in total, estimated load ${sweet.load}.`}/>
   <p>
    Sweet spot also works outdoors on steady roads or long climbs, where holding a range on average matters more than every second.
    The <Link to="/guides/structured-workouts-outdoors/">intervals outdoors</Link> guide covers choosing the road, and
    the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> turns a session like this into a FIT file for your
    bike computer.
   </p>

   <h2 id="limits">Sweet spot is one tool, not a whole plan</h2>
   <ul>
    <li>
     It doesn’t replace easy riding. Long, genuinely easy rides build endurance with little fatigue; filling every session with sweet spot
     leaves you tired without the volume. <Link to="/guides/endurance-threshold-vo2/">Endurance, threshold and VO2max</Link> explains what each
     session type is for.
    </li>
    <li>
     It doesn’t train the top end. Short climbs, attacks and sprints need harder work above threshold, which sweet spot never reaches; <Link to="/guides/over-under-intervals/">over-under intervals</Link> are a common next step at threshold. Some coaches
     argue that riders who do mostly sweet spot eventually plateau and need a change of stimulus;
     see <Link to="/guides/polarized-vs-pyramidal-training/">polarized vs pyramidal training</Link> for how the two approaches compare.
    </li>
    <li>
     It still causes fatigue. Several sweet spot days in a row add up, and the moderate feel makes that easy to miss. Plan easier days and
     lighter weeks; see <Link to="/guides/recovery-in-training-plans/">recovery in training plans</Link>.
    </li>
   </ul>
   <p>
    Used for a block of weeks, or as one or two sessions a week alongside easy and hard days, it is a sensible way to build aerobic fitness
    when time is short. It is a coaching method, not a guarantee: how a rider responds depends on the rest of the plan and on the rider.
   </p>

   <section aria-labelledby="faq">
    <h2 id="faq">Questions</h2>
    {meta.faq!.map(item => (
     <React.Fragment key={item.q}>
      <h3>{item.q}</h3>
      <p>{item.a}</p>
     </React.Fragment>
    ))}
   </section>

   <NextSteps items={[
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build a sweet spot session and download it as a FIT file.', event: 'guide_to_tool'},
    {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Your zones in watts from your FTP.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'Where sweet spot fits among the other session types.'},
   ]}/>
  </Article>
 );
}
