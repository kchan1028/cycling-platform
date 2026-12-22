import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {FRIEL_BIKE, RIDER, ageMax220, ageMaxTanaka, enduranceInBpm, friel, garmin, karvonen} from '../../hrZones';
import {ZoneTwoChart} from '../../HrCharts';

const meta = pageMeta('/guides/heart-rate-zones/');

const range = (low: number | null, high: number | null) => low === null ? `below ${high}` : high === null ? `above ${low}` : `${low}–${high}`;
const FRIEL_PCT = FRIEL_BIKE.map(z => !z.low ? `below ${z.high}%` : z.high === null ? `above ${z.low}%` : `${z.low}–${z.high}%`);

export default function HeartRateZones() {
 const f = friel(), g = garmin();
 const age220 = ageMax220(RIDER.age), tanaka = ageMaxTanaka(RIDER.age);
 const z2 = f[1];

 return (
  <Article
   meta={meta}
   lede={<>Heart rate zones are bands of beats per minute set as percentages of one anchor number. The most useful anchor is your lactate
    threshold heart rate from a 30-minute test; a measured maximum is next best, and an age formula is a rough guess. Heart rate works well
    as a target for steady endurance and easy rides, where its slow response doesn’t matter. For intervals, use power or perceived effort.</>}
   outline={[
    {id: 'anchor', label: 'Choosing the anchor'},
    {id: 'systems', label: 'Why zone systems disagree'},
    {id: 'lag', label: 'Lag and drift'},
    {id: 'when', label: 'When to train by heart rate'},
    {id: 'workouts', label: 'Heart rate in workouts'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/heart-rate-zones/', label: 'Heart rate zone calculator'},
    {to: '/tools/workout-builder/', label: 'Build a heart-rate workout'},
    {to: '/tools/power-zones/', label: 'Power zone calculator'},
   ]}
   sources={[
    {label: 'Joe Friel: Quick Guide to Setting Zones (TrainingPeaks)', href: 'https://www.trainingpeaks.com/learn/articles/joe-friel-s-quick-guide-to-setting-zones/',
     note: 'the 30-minute LTHR test and the cycling zones as % of LTHR'},
    {label: 'Garmin Edge 830 owner’s manual: Heart Rate Zone Calculations', href: 'https://www8.garmin.com/manuals/webhelp/edge830/EN-US/GUID-A8716C0B-B267-4C42-B45F-B9C7928BCA19.html',
     note: 'the five default zones as % of maximum heart rate'},
    {label: 'Tanaka, H., Monahan, K. D. & Seals, D. R. (2001). Age-predicted maximal heart rate revisited. Journal of the American College of Cardiology, 37(1), 153–156',
     note: 'the 208 − 0.7 × age formula'},
    {label: 'Karvonen, M. J., Kentala, E. & Mustala, O. (1957). The effects of training on heart rate; a longitudinal study. Annales Medicinae Experimentalis et Biologiae Fenniae, 35(3), 307–315',
     note: 'the heart rate reserve method'},
    {label: 'Coyle, E. F. & González-Alonso, J. (2001). Cardiovascular drift during prolonged exercise: new perspectives. Exercise and Sport Sciences Reviews, 29(2), 88–92',
     note: 'why heart rate rises during long steady efforts'},
   ]}
   methodology={<p>
    The example rider is hypothetical, and every zone on this page is calculated from that rider’s numbers using the published percentages in
    the sources above. Zone tables differ between coaches, apps and device makers; Garmin’s table here comes from its Edge manuals, and your
    device’s own zones are whatever you set on it. This guide is general information, not medical advice: maximal and threshold tests are hard
    efforts, and if you have a heart condition or take medication that affects heart rate, ask a doctor before testing or training by heart rate.
   </p>}
  >
   <h2 id="anchor">A heart rate zone is only as good as the number it is a percentage of</h2>
   <p>
    Every zone system takes one reference number and splits the range around it into bands. Get the reference wrong and every zone is wrong
    with it, however carefully the percentages were chosen. There are three common anchors:
   </p>
   <ul>
    <li>
     Lactate threshold heart rate (LTHR), the heart rate you can hold for a hard effort of about an hour. Joe Friel’s field test is a 30-minute
     solo time trial ridden as a race; your average heart rate over the last 20 minutes approximates LTHR. Because it comes from a sustained
     effort, it lines up well with how training actually feels. With a power meter, the equivalent is an
     <Link to="/guides/ftp-test/"> FTP test</Link>.
    </li>
    <li>
     Maximum heart rate, measured during an all-out effort. It works as an anchor if the number is real, but reaching a true maximum is very
     hard and not something to attempt unless you are fit and healthy.
    </li>
    <li>
     An age formula. The classic is 220 − age; Tanaka, Monahan and Seals proposed 208 − 0.7 × age. Both describe averages across many people, and
     individuals differ widely. Friel’s advice is blunt: 220 minus age “is as likely to be wrong as right”.
    </li>
   </ul>
   <p>
    Take an example rider: {RIDER.age} years old, a measured maximum of {RIDER.maxHr} bpm, a resting heart rate of {RIDER.restHr} bpm and an LTHR
    of {RIDER.lthr} bpm from a 30-minute test. The formulas predict a maximum of {age220} bpm (220 − age) or {tanaka} bpm (Tanaka), {RIDER.maxHr - tanaka} to {RIDER.maxHr - age220} bpm
    below what this rider really reaches. Zones built on either formula would all be too low.
   </p>

   <h2 id="systems">Common zone systems give the same rider different numbers</h2>
   <p>
    Zone tables also differ in how many zones they have and where the edges sit. Here are two published systems applied to the example rider:
    Friel’s cycling zones as a percentage of LTHR, and the five zones Garmin’s Edge manuals list as a percentage of maximum heart rate.
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Friel zone</th><th>% of LTHR</th><th>bpm</th></tr></thead>
     <tbody>
      {f.map((z, i) => <tr key={z.zone}><td>{z.zone}</td><td>{FRIEL_PCT[i]}</td><td className="num">{range(z.low, z.high)}</td></tr>)}
     </tbody>
    </table>
   </div>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Garmin zone</th><th>% of max HR</th><th>bpm</th></tr></thead>
     <tbody>
      {g.map((z, i) => <tr key={z.zone}><td>{z.zone}</td><td>{50 + i * 10}–{60 + i * 10}%</td><td className="num">{range(z.low, z.high)}</td></tr>)}
     </tbody>
    </table>
   </div>
   <p>
    The two systems don’t line up. Friel’s zone 2, meant for endurance riding, is {range(z2.low, z2.high)} bpm for this rider; Garmin’s zone 2
    is {range(g[1].low, g[1].high)} bpm, which Friel’s table would put in zone 1. A third method, heart rate reserve (Karvonen), takes resting
    heart rate into account: 60–70% of reserve is {karvonen(60)}–{karvonen(70)} bpm. (Zone 2 here is not the moderate zone 2 of the three-zone model used in <Link to="/guides/polarized-vs-pyramidal-training/">polarized and pyramidal
    training</Link>.) Put “zone 2” from each side by side and the spread is clear:
   </p>
   <ZoneTwoChart/>
   <p>
    None of these is the one correct answer. Each is a convention with its own anchor. What matters is that you set one system from your own
    numbers, use it consistently, and know which one a plan or coach means when they say “zone 2”. The zones on your bike computer matter
    most, because that is what any heart-rate-zone target in a workout is measured against.
   </p>

   <h2 id="lag">Heart rate lags and drifts, so it reports effort rather than steering it</h2>
   <p>
    Power changes the moment you push harder; heart rate takes a minute or more to catch up. At the start of a hard interval your heart rate
    still reads low, and at the end it is still rising. A heart-rate target on a short interval would tell you to go harder the whole time.
   </p>
   <p>
    Over a long ride it drifts the other way. Riding at a steady power for an hour or more, heart rate tends to creep upward, a pattern known as
    cardiovascular drift. Coyle and González-Alonso argue the faster heart rate is itself the main reason each beat then pumps less blood, since
    the heart has less time to fill, and that rising body temperature and fluid loss make the drift larger. Heat, poor sleep, caffeine,
    accumulated fatigue, altitude and illness all shift heart rate too, so the same effort can read several beats apart from one day to the next.
    <Link to="/guides/aerobic-decoupling/"> Aerobic decoupling</Link> puts a number on the drift and explains how to read it, and
    {' '}<Link to="/guides/efficiency-factor/">Efficiency Factor</Link> tracks power per heartbeat across rides.
   </p>
   <p>
    None of this makes heart rate useless. It means heart rate tells you how your body is responding to the work, rather than how much work
    you are doing.
   </p>

   <h2 id="when">Heart rate suits steady riding; power or effort suits intervals</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Ride</th><th>Heart rate as the target?</th><th>Why</th></tr></thead>
     <tbody>
      <tr><td>Recovery ride</td><td>Yes, as a ceiling</td><td>Keeping heart rate low keeps the ride genuinely easy.</td></tr>
      <tr><td>Long endurance ride</td><td>Yes</td><td>Steady and long, so the lag doesn’t matter; on hilly roads it stops climbs turning into tempo.</td></tr>
      <tr><td>Tempo or threshold blocks (10+ min)</td><td>With care</td><td>Usable after the first few minutes, but power or effort is better at the start of each block.</td></tr>
      <tr><td>VO2max intervals, sprints</td><td>No</td><td>Too short for heart rate to settle; use power or perceived effort.</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    If you have a power meter, using both tells you more than either alone. If your heart rate is unusually high at a power that normally
    feels easy, you may be tired, hot, dehydrated or getting ill, and that is a reason to ride easier that day.
    The <Link to="/guides/recovery-in-training-plans/">recovery guide</Link> covers what to do when you aren’t absorbing training. Without a
    power meter, heart rate plus <Link to="/guides/rpe-cycling/">perceived effort (RPE)</Link> is a sound way to train; <Link to="/guides/structured-training/">structured training</Link> explains
    how targets fit into a session.
   </p>

   <h2 id="workouts">In SurgeIQ Lab workouts, a step can target bpm, % of max heart rate or a heart rate zone</h2>
   <p>
    The <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> lets each step carry a heart-rate target in one of
    three forms:
   </p>
   <ul>
    <li>A bpm range, such as {range(z2.low, z2.high)} bpm: exact, and the same on any device.</li>
    <li>A percentage of maximum heart rate, such as 70–80%: your bike computer turns it into bpm using the maximum heart rate set on it.</li>
    <li>A heart rate zone, such as zone 2: measured against the zones set on your bike computer.</li>
   </ul>
   <p>
    Because the last two depend on your device, set your maximum heart rate and zones there first. Here is an endurance ride for the example
    rider written in bpm, using Friel’s zone 2:
   </p>
   <WorkoutFigure structure={enduranceInBpm()} caption={`Endurance ride with heart-rate targets: a 15-minute warmup, 90 minutes at ${range(z2.low, z2.high)} bpm and an easy cooldown. Expect heart rate to drift up late in the main block; hold the effort steady rather than chasing the number down.`}/>
   <p>
    <Link to="/guides/garmin-workout-targets/">Power, heart-rate and cadence targets in Garmin workouts</Link> shows how these targets behave on
    a Garmin Edge, including the alerts when you drift outside the range.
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
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Write a ride with bpm, % max HR or zone targets.', event: 'guide_to_tool'},
    {to: '/guides/ftp-and-power-zones/', label: 'FTP and power zones', why: 'The power side of the same idea.'},
    {to: '/guides/garmin-workout-targets/', label: 'Targets on a Garmin Edge', why: 'How heart-rate targets and alerts work on the device.'},
   ]}/>
  </Article>
 );
}
