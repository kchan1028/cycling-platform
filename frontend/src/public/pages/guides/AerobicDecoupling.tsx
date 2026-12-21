import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {
 FIRST_HALF_HR, SECOND_HALF_HR, SMALLER_RISE_HR, STEADY_MIN, STEADY_W, WARMUP_MIN,
 decouplingPercent, exampleRide, round1, wattsPerBeat,
} from '../../decoupling';

const meta = pageMeta('/guides/aerobic-decoupling/');

const pct = (secondHr: number) => round1(decouplingPercent(STEADY_W, FIRST_HALF_HR, STEADY_W, secondHr)).toFixed(1);
const perBeat = (hr: number) => wattsPerBeat(STEADY_W, hr).toFixed(2);

// Chart geometry, in viewBox units.
const W = 420, H = 290, LEFT = 40, RIGHT = 408, TOP = 58, BOTTOM = 246;
const TOTAL_MIN = WARMUP_MIN + STEADY_MIN;
const x = (minute: number) => LEFT + (RIGHT - LEFT) * minute / TOTAL_MIN;
const yHr = (bpm: number) => BOTTOM - (BOTTOM - TOP) * (bpm - 95) / (145 - 95);
const yW = (watts: number) => BOTTOM - (BOTTOM - TOP) * watts / 500;

function DriftChart() {
 const ride = exampleRide();
 const line = (y: (p: typeof ride[number]) => number) => ride.map((p, i) => `${i ? 'L' : 'M'}${x(p.minute).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
 const mid = WARMUP_MIN + STEADY_MIN / 2;
 const label = {fill: '#c7cedb', fontSize: 14};
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" style={{width: '100%', height: 'auto'}}
    aria-label={`Line chart of a two-hour ride at a steady ${STEADY_W} watts after a ${WARMUP_MIN}-minute warm-up. Heart rate rises from about 127 to 140 beats per minute. Power per beat falls from ${perBeat(FIRST_HALF_HR)} watts in the first hour to ${perBeat(SECOND_HALF_HR)} in the second, a decoupling of ${pct(SECOND_HALF_HR)} percent.`}>
    <rect x={x(0)} y={TOP} width={x(WARMUP_MIN) - x(0)} height={BOTTOM - TOP} fill="#ffffff" opacity={0.04}/>
    <rect x={x(WARMUP_MIN)} y={TOP} width={x(mid) - x(WARMUP_MIN)} height={BOTTOM - TOP} fill="#8ecbff" opacity={0.08}/>
    <rect x={x(mid)} y={TOP} width={x(TOTAL_MIN) - x(mid)} height={BOTTOM - TOP} fill="#ff9f5a" opacity={0.08}/>
    {[[WARMUP_MIN, mid, '1st hour', FIRST_HALF_HR], [mid, TOTAL_MIN, '2nd hour', SECOND_HALF_HR]].map(([from, to, name, hr]) => (
     <text key={name} x={(x(from as number) + x(to as number)) / 2} y={22} textAnchor="middle" {...label}>
      <tspan x={(x(from as number) + x(to as number)) / 2}>{name}</tspan>
      <tspan x={(x(from as number) + x(to as number)) / 2} dy={18} fontWeight={700}>{perBeat(hr as number)} W per beat</tspan>
     </text>
    ))}
    <path d={line(p => yW(p.watts))} fill="none" stroke="#8ecbff" strokeWidth={4}/>
    <path d={line(p => yHr(p.hr))} fill="none" stroke="#ff9f5a" strokeWidth={4} strokeDasharray="10 6"/>
    <text x={x(WARMUP_MIN + 4)} y={yW(STEADY_W) - 10} {...label} fill="#8ecbff">Power {STEADY_W} W</text>
    <text x={x(TOTAL_MIN) - 4} y={yHr(140.5) - 12} textAnchor="end" {...label} fill="#ff9f5a">Heart rate</text>
    {[110, 130, 140].map(b => (
     <text key={b} x={LEFT - 6} y={yHr(b) + 5} textAnchor="end" fontSize={13} fill="#8b93a3">{b}</text>
    ))}
    <text x={LEFT - 6} y={TOP - 2} textAnchor="end" fontSize={12} fill="#8b93a3">bpm</text>
    {[0, 30, 60, 90, 120].map(m => (
     <text key={m} x={x(m + WARMUP_MIN)} y={BOTTOM + 18} textAnchor="middle" fontSize={13} fill="#8b93a3">{m}</text>
    ))}
    <text x={x(WARMUP_MIN / 2)} y={BOTTOM - 10} textAnchor="middle" fontSize={11} fill="#8b93a3">warm-up</text>
    <line x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} stroke="#3a4150"/>
    <text x={(LEFT + RIGHT) / 2} y={H - 6} textAnchor="middle" fontSize={13} fill="#8b93a3">Minutes after the warm-up</text>
   </svg>
   <figcaption>
    An illustrative ride. At a steady {STEADY_W} W, heart rate averaged {FIRST_HALF_HR} bpm in the first hour and {SECOND_HALF_HR} bpm
    in the second, so each beat bought {pct(SECOND_HALF_HR)}% less power. The {WARMUP_MIN}-minute warm-up is left out.
   </figcaption>
   <details className="chart-table">
    <summary>Chart data</summary>
    <table>
     <thead><tr><th scope="col">Minutes after warm-up</th><th scope="col">Power (W)</th><th scope="col">Heart rate (bpm)</th></tr></thead>
     <tbody>
      {ride.filter(p => !p.warmup && (p.minute - WARMUP_MIN - 0.5) % 20 === 0).map(p => (
       <tr key={p.minute}><td>{Math.floor(p.minute - WARMUP_MIN)}</td><td>{p.watts}</td><td>{Math.round(p.hr)}</td></tr>
      ))}
     </tbody>
    </table>
   </details>
  </figure>
 );
}

export default function AerobicDecoupling() {
 return (
  <Article
   meta={meta}
   lede={<>Aerobic decoupling is how much your power per heartbeat falls from the first half of a long, steady ride to the second.
    Coaches usually read under 5% as good aerobic endurance at that intensity. A bigger number means the effort was too hard to hold
    aerobically, or heat, dehydration or fatigue pushed your heart rate up. One ride’s number says little on its own; the same ride
    repeated over weeks says much more.</>}
   outline={[
    {id: 'what', label: 'How it’s worked out'},
    {id: 'why', label: 'Why heart rate drifts'},
    {id: 'read', label: 'Reading the number'},
    {id: 'conditions', label: 'Heat, fluid and fatigue'},
    {id: 'measure', label: 'Measuring it cleanly'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a steady test ride'},
    {to: '/tools/heart-rate-zones/', label: 'Your heart rate zones'},
   ]}
   sources={[
    {label: 'Joe Friel, TrainingPeaks: Aerobic Endurance and Decoupling', href: 'https://www.trainingpeaks.com/coach-blog/aerobic-endurance-and-decoupling/',
     note: 'power to heart rate, first half against second; the under 5%, 5 to 10% and over 10% readings'},
    {label: 'Coyle, E. F., & González-Alonso, J. (2001). Cardiovascular drift during prolonged exercise: new perspectives. Exercise and Sport Sciences Reviews, 29(2), 88–92',
     href: 'https://doi.org/10.1097/00003677-200104000-00009'},
    {label: 'Heaps, C. L., González-Alonso, J., & Coyle, E. F. (1994). Hypohydration causes cardiovascular drift without reducing blood volume. International Journal of Sports Medicine, 15(2), 74–79',
     href: 'https://doi.org/10.1055/s-2007-1021023'},
    {label: 'Smyth, B., Maunder, E., Meyler, S., Hunter, B., & Muniz-Pumares, D. (2022). Decoupling of internal and external workload during a marathon: an analysis of durability in 82,303 recreational runners. Sports Medicine, 52, 2283–2295',
     href: 'https://doi.org/10.1007/s40279-022-01680-5'},
   ]}
   methodology={<p>
    The definition and the reading bands come from coaching practice as Joe Friel and TrainingPeaks describe them. For the physiology we
    used Coyle and González-Alonso’s review of cardiovascular drift, and for the effect of fluid loss a study of trained cyclists by Heaps,
    González-Alonso and Coyle. Evidence linking decoupling to performance comes from marathon runners, since we found no cycling study of
    that size. The worked example and chart are illustrative, and their arithmetic is checked by the site’s tests. Treat the 5% and 10%
    bands as rules of thumb, not lab thresholds. How SurgeIQ Lab measures decoupling was checked against the app’s own calculation.
    Training notes are general, not a plan for any one rider.
   </p>}
  >
   <h2 id="what">Decoupling compares power per heartbeat in the two halves of a steady ride</h2>
   <p>
    Split a steady ride into two halves of equal time. For each half, divide average power by average heart rate. That ratio is sometimes
    written Pw:HR, and it’s how many watts you get for each beat. Decoupling is how far the ratio falls from the first half to the second,
    as a percentage of the first. <Link to="/guides/efficiency-factor/">Efficiency Factor</Link> tracks the same ratio from ride to ride.
   </p>
   <p>
    A worked example: you ride two steady hours at {STEADY_W} W. Your heart rate averages {FIRST_HALF_HR} bpm in the first hour and
    {' '}{SECOND_HALF_HR} bpm in the second.
   </p>
   <ul>
    <li>First half: {STEADY_W} W ÷ {FIRST_HALF_HR} bpm = {perBeat(FIRST_HALF_HR)} W per beat</li>
    <li>Second half: {STEADY_W} W ÷ {SECOND_HALF_HR} bpm = {perBeat(SECOND_HALF_HR)} W per beat</li>
    <li>Decoupling: ({perBeat(FIRST_HALF_HR)} − {perBeat(SECOND_HALF_HR)}) ÷ {perBeat(FIRST_HALF_HR)} = {pct(SECOND_HALF_HR)}%</li>
   </ul>
   <p>
    When power is the same in both halves, the calculation reduces to heart rate alone: 1 − {FIRST_HALF_HR} ÷ {SECOND_HALF_HR} =
    {' '}{pct(SECOND_HALF_HR)}%. If your heart rate had only reached {SMALLER_RISE_HR} bpm, decoupling would be {pct(SMALLER_RISE_HR)}%.
   </p>
   <DriftChart/>
   <p>
    Power doesn’t have to be identical in both halves, because the ratio accounts for it, but it does have to be steady. A ride with long
    climbs, hard group surges or many stops mixes efforts that heart rate can’t follow, and the result measures the ride’s pattern rather
    than your endurance.
   </p>

   <h2 id="why">Heart rate drifts upward on a long ride even when power doesn’t change</h2>
   <p>
    On a long ride at constant power, heart rate creeps up. Physiologists call this cardiovascular drift. Edward Coyle and José
    González-Alonso describe it as heart rate rising while stroke volume, the amount of blood the heart pumps with each beat, falls,
    starting 10 to 20 minutes into exercise. They argue the faster heart rate is itself the main reason each beat pumps less, since the
    heart has less time to fill. Rising body temperature and fluid loss add to the drift.
   </p>
   <p>
    Decoupling is that drift seen from the rider’s side. Your power meter says the work hasn’t changed; your heart rate says it’s costing
    more. The fitter you are aerobically at a given power, the less the cost rises over an hour or two.
   </p>

   <h2 id="read">Under 5% is read as good aerobic endurance; over 10% usually means the ride was too hard</h2>
   <p>The thresholds most riders see come from coaching practice. Joe Friel popularised the measure, and TrainingPeaks reads it in three bands:</p>
   <div className="table-scroll">
    <table>
     <caption>How coaches usually read decoupling on a steady ride</caption>
     <thead><tr><th scope="col">Decoupling</th><th scope="col">Usual reading</th></tr></thead>
     <tbody>
      <tr><td className="nowrap">Under 5%</td><td>Strong aerobic endurance at that intensity</td></tr>
      <tr><td className="nowrap">5 to 10%</td><td>Some endurance limit or fatigue</td></tr>
      <tr><td className="nowrap">Over 10%</td><td>The effort was probably above aerobic threshold, or longer than the rider’s endurance can support yet</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    These bands are rules of thumb, not lab cut-offs. They apply to the intensity you rode: 3% at an easy Zone 2 power and 3% at a harder
    tempo power say different things. A good result means you can hold this power for this long without much strain; it doesn’t mean
    you’d stay coupled at a higher power. <Link to="/guides/heart-rate-zones/">Heart rate zones</Link> explains where Zone 2 sits.
   </p>
   <p>
    Research outside cycling points the same way. In a study of 82,303 marathon runners, the third with the least decoupling ran faster
    relative to their critical speed and began to decouple later in the race than those with the most. Decoupling also varied widely
    between individuals, which is one reason to compare your number with your own past rides rather than with someone else’s.
   </p>

   <h2 id="conditions">Heat, dehydration and fatigue raise decoupling too, so compare like with like</h2>
   <p>
    Fitness isn’t the only thing that moves the number. In a cycling study by Christopher Heaps, José González-Alonso and Edward Coyle,
    riders at 65% of their peak oxygen uptake had heart rates 10 bpm higher when they had lost about 0.9% of body weight in fluid, and
    18 bpm higher at about 2.8%, compared with riding fully hydrated. The drift grew with the fluid deficit.
   </p>
   <p>So the same ride can show 3% on a cool morning and 8% on a hot afternoon with no change in fitness. When the number jumps, check these before deciding your endurance has changed:</p>
   <ul>
    <li>Heat, including a warm room on an indoor trainer with no fan.</li>
    <li>Too little fluid, especially on rides longer than an hour.</li>
    <li>Fatigue from hard training in the days before. <Link to="/guides/training-load-fitness-fatigue/">Training load, fitness and fatigue</Link> shows how it builds.</li>
    <li>Heart rate monitor errors, such as a wrist sensor losing contact or a chest strap that reads erratically until it’s wet.</li>
   </ul>

   <h2 id="measure">A clean measurement needs an hour or more of steady riding after the warm-up</h2>
   <p>To get a number you can compare over weeks:</p>
   <ol>
    <li>Ride at least an hour, plus a warm-up, at a steady endurance power you can hold without surges. Many riders use the top half of
     Zone 2 or a fixed wattage they repeat each time.</li>
    <li>Leave the first 10 minutes out. Heart rate takes several minutes to settle after you start, so including the warm-up skews the
     first half and can push the number up or down.</li>
    <li>Keep power steady: no hard climbs, sprints or long stops in the stretch you measure. An indoor trainer in
     {' '}<Link to="/guides/erg-vs-slope-mode/">ERG mode</Link> makes this easy, with a fan to keep heat drift out.</li>
    <li>Eat and drink as you normally would (<Link to="/guides/carbs-per-hour-cycling/">how many carbs per hour</Link> covers
     the eating), and repeat the test in similar conditions: the same route or trainer setup, similar temperature,
     similar fatigue.</li>
    <li>Compare the number with your earlier tests at the same power. A falling number at the same power, or the same number at a higher
     power, suggests your aerobic endurance is improving.</li>
   </ol>
   <p>
    The <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> can make the test ride a single steady block
    you repeat each time, so the power target never changes between tests.
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Decoupling on the ride page is part of SurgeIQ Lab <Link to="/accounts/">accounts</Link>; that page
    says what’s available. The calculation skips the first 10 minutes, then looks for at least an hour where power and heart rate were both
    recorded with no pauses or gaps. That stretch only counts if minute-by-minute power stayed steady and the two halves’ average power
    were within 10% of each other. The page shows the percentage, your average heart rate in each half, and a button that highlights the
    stretch it measured on the ride timeline. Rides without a steady hour show no decoupling number rather than a misleading one.
   </p>
   <p>
    Decoupling is the heart rate side of a question <Link to="/guides/cycling-durability/">durability</Link> asks with power alone: how
    well do you hold up as a ride goes on? Durability looks at how much power you can still produce after hours of work; decoupling looks
    at what holding a steady power costs you as the hours pass.
   </p>
   <p className="small">
    This guide is general information, not a training plan or medical advice. Heart rate that rises unusually fast, or that comes with
    chest pain, dizziness or breathlessness out of proportion to the effort, is a reason to stop and see a doctor, not a training number.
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
    {to: '/guides/cycling-durability/', label: 'Durability', why: 'The power side: how much you can still produce after hours of work.'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'The endurance riding decoupling tests.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build a steady test ride you can repeat.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
