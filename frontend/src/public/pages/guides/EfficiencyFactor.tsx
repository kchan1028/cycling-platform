import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {STRAVA_ENABLED} from '../../../features';
import {pageMeta} from '../../site';
import {
 BASE, BENCHMARK_W, EASY, HOT_WEEK, LOWER_HR, MORE_WATTS, RIDES_EACH, TEMPO, benchmark, ef2, mixedAverages,
} from '../../efficiencyFactor';

const meta = pageMeta('/guides/efficiency-factor/');

// Chart geometry, in viewBox units.
const W = 420, H = 280, LEFT = 48, RIGHT = 400, TOP = 36, BOTTOM = 226;
const MIN_EF = 1.25, MAX_EF = 1.45;

function BenchmarkChart() {
 const weeks = benchmark();
 const first = weeks[0], last = weeks.at(-1)!, hot = weeks[HOT_WEEK - 1];
 const x = (week: number) => LEFT + (RIGHT - LEFT) * (week - 1) / (weeks.length - 1);
 const y = (ef: number) => BOTTOM - (BOTTOM - TOP) * (ef - MIN_EF) / (MAX_EF - MIN_EF);
 const muted = {fontSize: 13, fill: '#8b93a3'};
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" style={{width: '100%', height: 'auto'}}
    aria-label={`Line chart of Efficiency Factor on the same ${BENCHMARK_W} watt ride over ${weeks.length} weeks, rising from ${first.ef.toFixed(2)} to ${last.ef.toFixed(2)}, with a single low point of ${hot.ef.toFixed(2)} in week ${HOT_WEEK} on a hot day.`}>
    {[1.3, 1.35, 1.4].map(v => (
     <g key={v}>
      <line x1={LEFT} x2={RIGHT} y1={y(v)} y2={y(v)} stroke="#3a4150" strokeDasharray="2 4"/>
      <text x={LEFT - 8} y={y(v) + 5} textAnchor="end" {...muted}>{v.toFixed(2)}</text>
     </g>
    ))}
    <text x={LEFT - 8} y={TOP - 14} textAnchor="end" fontSize={12} fill="#8b93a3">EF</text>
    <path d={weeks.map((p, i) => `${i ? 'L' : 'M'}${x(p.week).toFixed(1)},${y(p.ef).toFixed(1)}`).join(' ')}
     fill="none" stroke="#8ecbff" strokeWidth={3}/>
    {weeks.map(p => {
     const isHot = p.week === HOT_WEEK;
     return (
      <g key={p.week}>
       <circle cx={x(p.week)} cy={y(p.ef)} r={isHot ? 7 : 5} fill={isHot ? '#ff9f5a' : '#8ecbff'}/>
       {(p.week === 1 || p.week === weeks.length) &&
        <text x={p.week === 1 ? x(p.week) + 10 : x(p.week)} y={y(p.ef) - 12} textAnchor={p.week === 1 ? 'start' : 'middle'}
         fontSize={14} fontWeight={700} fill="#c7cedb">{p.ef.toFixed(2)}</text>}
      </g>
     );
    })}
    <text x={x(HOT_WEEK)} y={y(hot.ef) + 24} textAnchor="middle" fontSize={14} fill="#ff9f5a">
     <tspan x={x(HOT_WEEK)} fontWeight={700}>Hot day</tspan>
     <tspan x={x(HOT_WEEK)} dy={17}>{hot.ef.toFixed(2)}</tspan>
    </text>
    <line x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} stroke="#3a4150"/>
    {weeks.map(p => <text key={p.week} x={x(p.week)} y={BOTTOM + 18} textAnchor="middle" {...muted}>{p.week}</text>)}
    <text x={(LEFT + RIGHT) / 2} y={H - 6} textAnchor="middle" {...muted}>Week</text>
   </svg>
   <figcaption>
    An illustrative benchmark ride at {BENCHMARK_W} W. Efficiency Factor rose from {first.ef.toFixed(2)} to {last.ef.toFixed(2)} over
    {' '}{weeks.length} weeks. The dip in week {HOT_WEEK} came from a hot day, not lost fitness.
   </figcaption>
   <details className="chart-table">
    <summary>Chart data</summary>
    <table>
     <thead><tr><th scope="col">Week</th><th scope="col">Normalized power (W)</th><th scope="col">Average heart rate (bpm)</th><th scope="col">Efficiency Factor</th></tr></thead>
     <tbody>
      {weeks.map(p => <tr key={p.week}><td>{p.week}{p.week === HOT_WEEK ? ' (hot day)' : ''}</td><td>{BENCHMARK_W}</td><td>{p.hr}</td><td>{p.ef.toFixed(2)}</td></tr>)}
     </tbody>
    </table>
   </details>
  </figure>
 );
}

export default function EfficiencyFactor() {
 const {tempo, easy, mixed} = mixedAverages();
 return (
  <Article
   meta={meta}
   lede={<>Efficiency Factor (EF) is your normalized power divided by your average heart rate: how many watts you produced for each
    heartbeat on a ride. On the same kind of steady, easy ride, a slow rise over weeks suggests your aerobic fitness is improving. Compare
    only similar rides, because how hard you rode, the heat and fatigue all move the number too.</>}
   outline={[
    {id: 'what', label: 'How it’s worked out'},
    {id: 'read', label: 'What a rise means'},
    {id: 'compare', label: 'What else moves it'},
    {id: 'track', label: 'Tracking it cleanly'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a benchmark ride'},
    {to: '/tools/heart-rate-zones/', label: 'Your heart rate zones'},
   ]}
   sources={[
    {label: 'Joe Friel, TrainingPeaks: Efficiency Factor and Decoupling', href: 'https://www.trainingpeaks.com/blog/efficiency-factor-and-decoupling/',
     note: 'normalized power divided by average heart rate, used on steady aerobic rides compared over weeks'},
    {label: 'Jeukendrup, A. & VanDiemen, A. (1998). Heart rate monitoring during training and competition in cyclists. Journal of Sports Sciences, 16(Suppl), S91–S99',
     href: 'https://doi.org/10.1080/026404198366722', note: 'what changes heart rate at a given power, and lower submaximal heart rate with overtraining'},
    {label: 'Lamberts, R. P., Swart, J., Noakes, T. D. & Lambert, M. I. (2011). A novel submaximal cycle test to monitor fatigue and predict cycling performance. British Journal of Sports Medicine, 45(10), 797–804',
     href: 'https://doi.org/10.1136/bjsm.2009.061325', note: 'power at fixed heart rates was repeatable and related to performance'},
   ]}
   methodology={<p>
    The definition and how coaches use Efficiency Factor come from Joe Friel’s TrainingPeaks article. What moves heart rate at a given
    power in cyclists comes from Jeukendrup and VanDiemen’s review, and the evidence that power at a fixed heart rate is repeatable and
    tracks performance comes from a study of 17 well-trained cyclists by Lamberts and colleagues. No study we found tests Efficiency Factor
    itself as a measure of fitness, so treat it as a coaching tool. Every rider and number in the examples is illustrative, and the site’s
    tests check the arithmetic. How SurgeIQ Lab shows Efficiency Factor was checked against the app. Training notes are general, not a plan
    for any one rider.
   </p>}
  >
   <h2 id="what">Efficiency Factor is normalized power divided by average heart rate</h2>
   <p>
    Ride 90 minutes at an easy, steady effort with a normalized power of {BASE.watts} W and an average heart rate of {BASE.hr} bpm, and
    your Efficiency Factor is {BASE.watts} ÷ {BASE.hr} = {ef2(BASE.watts, BASE.hr)} W per beat. A few weeks later, either of these would
    mean more power for each beat:
   </p>
   <ul>
    <li>The same {BASE.watts} W at {LOWER_HR} bpm: {BASE.watts} ÷ {LOWER_HR} = {ef2(BASE.watts, LOWER_HR)}</li>
    <li>{MORE_WATTS} W at the same {BASE.hr} bpm: {MORE_WATTS} ÷ {BASE.hr} = {ef2(MORE_WATTS, BASE.hr)}</li>
   </ul>
   <p>
    Normalized power is used rather than average power because it accounts for surges, which cost more than their average suggests.
    The <Link to="/guides/normalized-power/">normalized power guide</Link> explains how it’s worked out. On a steady ride the two are almost
    the same.
   </p>
   <p>
    <Link to="/guides/aerobic-decoupling/">Aerobic decoupling</Link> uses the same ratio within a single ride, comparing the first half
    with the second. Efficiency Factor compares whole rides with each other over weeks.
   </p>

   <h2 id="read">A slow rise on the same steady ride suggests better aerobic fitness</h2>
   <p>
    Joe Friel’s TrainingPeaks article describes using it on steady, aerobic workouts below threshold, compared over several weeks. If the
    rides are alike and Efficiency Factor climbs, you are producing more power at the same heart rate, or the same power at a lower one.
   </p>
   <p>
    Lab research supports watching that relationship. Robert Lamberts and colleagues had well-trained cyclists ride at fixed heart rates
    and measured their power. Power at a set heart rate repeated closely from test to test, with a typical error of 1.3 to 4.4%, and it
    related well to their peak power and 40 km time-trial results.
   </p>
   <p>
    Expect slow change. On the same ride the number usually moves by a few hundredths over weeks, so one ride means little. Look at the
    trend.
   </p>

   <h2 id="compare">Intensity, heat and fatigue move it as well, so compare like with like</h2>
   <p>
    The number isn’t fixed for a given fitness. Heart rate doesn’t rise in step with power, because your heart beats even at rest, so
    harder rides give a higher Efficiency Factor:
   </p>
   <div className="table-scroll">
    <table>
     <caption>The same rider on two kinds of ride</caption>
     <thead><tr><th scope="col">Ride</th><th scope="col">Normalized power</th><th scope="col">Average heart rate</th><th scope="col">EF</th></tr></thead>
     <tbody>
      <tr><td>Easy endurance</td><td className="nowrap">{EASY.watts} W</td><td className="nowrap">{EASY.hr} bpm</td><td>{easy.toFixed(2)}</td></tr>
      <tr><td>Tempo</td><td className="nowrap">{TEMPO.watts} W</td><td className="nowrap">{TEMPO.hr} bpm</td><td>{tempo.toFixed(2)}</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    So an average over a month depends on which rides went into it. Take {RIDES_EACH} tempo rides at {tempo.toFixed(2)}. Add {RIDES_EACH} easy
    rides at {easy.toFixed(2)}, and the month’s average drops to {mixed.toFixed(2)} with no change in fitness.
   </p>
   <p>
    Other things move heart rate at the same power. Asker Jeukendrup and Arnoud VanDiemen list them for cyclists: heart rate drifts up over
    a long ride, more so in heat or at altitude, and riding position changes it too. Fatigue can push the number either way. Their review
    notes that heart rate at a given effort can fall in overtrained athletes, so a rising Efficiency Factor during a hard block with poor
    sleep and heavy legs is a reason to rest, not to celebrate. <Link to="/guides/training-load-fitness-fatigue/">Training load, fitness and
    fatigue</Link> shows how fatigue builds.
   </p>
   <p>Before you read a change as fitness, check the ride against these:</p>
   <ul>
    <li>Was it the same kind of ride, with similar power, duration and terrain?</li>
    <li>Was it hot, humid or at altitude, or indoors without a fan?</li>
    <li>Were you tired, short on sleep, ill, or full of caffeine?</li>
    <li>Did the heart rate strap read cleanly from the start?</li>
   </ul>

   <h2 id="track">A repeated benchmark ride gives the cleanest trend</h2>
   <p>Choose one ride you can repeat every week or two, and keep everything else about it as similar as you can:</p>
   <ol>
    <li>Ride 60 to 90 minutes at a fixed, easy power, such as the top of <Link to="/guides/heart-rate-zones/">Zone 2</Link>, on the same
     route or trainer setup.</li>
    <li>Keep it steady: no hard climbs, sprints or long stops.</li>
    <li>Ride it rested, at a similar time of day, and in similar conditions. Indoors, use a fan and keep the room temperature the same.</li>
    <li>Write down the Efficiency Factor and watch the trend over six to eight weeks, not single rides.</li>
   </ol>
   <BenchmarkChart/>
   <p>
    The <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> can turn the benchmark ride into a single
    steady block, so the power target never changes between rides. That leaves heart rate as the only thing that moves, which is what
    you want to watch.
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Efficiency Factor in Sensor Trends and on the Performance page is part of SurgeIQ
    Lab <Link to="/accounts/">accounts</Link>; that page says what’s available. Sensor Trends shows it for two periods side by side,
    averaged by week or month, with the number of rides behind each average. Performance compares the last 28 days with the 28 before.
    Only rides with both normalized power and average heart rate count; {STRAVA_ENABLED
     ? 'for rides imported from Strava, normalized power is the weighted average power Strava calculates.'
     : 'for rides you upload as FIT files, normalized power is the figure your bike computer saved in the file.'} Because the averages mix every ride in a period, the page reminds you to compare rides of similar
    intensity and duration.
   </p>
   <p className="small">
    This guide is general information, not a training plan or medical advice. Heart rate that is unusually high or low for an easy effort,
    especially with chest pain, dizziness or unusual breathlessness, is a reason to stop and see a doctor.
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
    {to: '/guides/aerobic-decoupling/', label: 'Aerobic decoupling', why: 'The same ratio inside one ride: how much it fades as you go.'},
    {to: '/guides/normalized-power/', label: 'Normalized power', why: 'The power half of the ratio, and why it weights surges.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build a steady benchmark ride you can repeat.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
