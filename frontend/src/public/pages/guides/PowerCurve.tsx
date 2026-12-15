import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {COMPARE_SECONDS, CP_W, CURVE, TABLE_SECONDS, W_PRIME_J, change, point, wattsPerKg} from '../../powerCurve';

const meta = pageMeta('/guides/power-curve/');

const fmt = (watts: number) => `${Math.round(watts).toLocaleString('en-US')} W`;
const signed = (watts: number) => `${watts > 0 ? '+' : '−'}${Math.abs(Math.round(watts))} W`;
const gain5 = change(300), gain20 = change(1200), dip1 = change(60);

// Chart geometry, in viewBox units. Time is on a log scale from 1 minute to 2 hours.
const W = 420, H = 300, LEFT = 44, RIGHT = 408, TOP = 40, BOTTOM = 250;
const MIN_S = 60, MAX_S = 7200, MIN_W = 180, MAX_W = 480;
const x = (s: number) => LEFT + (RIGHT - LEFT) * Math.log(s / MIN_S) / Math.log(MAX_S / MIN_S);
const y = (w: number) => BOTTOM - (BOTTOM - TOP) * (w - MIN_W) / (MAX_W - MIN_W);
const charted = CURVE.filter(p => p.seconds >= MIN_S);
const path = (key: 'last' | 'previous') => charted.map((p, i) => `${i ? 'L' : 'M'}${x(p.seconds).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');

function CurveChart() {
 const muted = {fontSize: 13, fill: '#8b93a3'};
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} role="img" style={{width: '100%', height: 'auto'}}
    aria-label={`Two power curves for an illustrative rider, from 1 minute to 2 hours. The last 90 days sit ${gain20} to ${gain5} watts above the previous 90 days between 5 and 20 minutes, and ${Math.abs(dip1)} watts below at 1 minute because no all-out minute was ridden.`}>
    <line x1={LEFT} x2={LEFT + 26} y1={14} y2={14} stroke="#8ecbff" strokeWidth={4}/>
    <text x={LEFT + 32} y={19} fontSize={14} fill="#c7cedb">Last 90 days</text>
    <line x1={226} x2={252} y1={14} y2={14} stroke="#ff9f5a" strokeWidth={4} strokeDasharray="8 5"/>
    <text x={258} y={19} fontSize={14} fill="#c7cedb">Previous 90 days</text>
    {[200, 300, 400].map(w => (
     <g key={w}>
      {w > 200 && <line x1={LEFT} x2={RIGHT} y1={y(w)} y2={y(w)} stroke="#3a4150" strokeDasharray="2 4"/>}
      <text x={LEFT - 6} y={y(w) + 5} textAnchor="end" {...muted}>{w}</text>
     </g>
    ))}
    <text x={LEFT - 6} y={TOP - 6} textAnchor="end" fontSize={12} fill="#8b93a3">W</text>
    <path d={path('previous')} fill="none" stroke="#ff9f5a" strokeWidth={4} strokeDasharray="10 6"/>
    <path d={path('last')} fill="none" stroke="#8ecbff" strokeWidth={4}/>
    <circle cx={x(60)} cy={y(point(60).previous)} r={5} fill="#ff9f5a"/>
    <circle cx={x(60)} cy={y(point(60).last)} r={5} fill="#8ecbff"/>
    <text x={104} y={66} fontSize={14} fill="#c7cedb">
     <tspan x={104} fontWeight={700}>{signed(dip1)} at 1 min</tspan>
     <tspan x={104} dy={17}>no all-out minute</tspan>
    </text>
    <text x={250} y={140} textAnchor="middle" fontSize={14} fill="#c7cedb">
     <tspan x={250} fontWeight={700}>{signed(gain20)} to {signed(gain5)}</tspan>
     <tspan x={250} dy={17}>from 5 to 20 min</tspan>
    </text>
    <line x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} stroke="#3a4150"/>
    {[[60, '1 min'], [300, '5 min'], [1200, '20 min'], [3600, '1 h'], [7200, '2 h']].map(([s, l]) => (
     <text key={s} x={x(s as number)} y={BOTTOM + 18} textAnchor={s === MAX_S ? 'end' : s === MIN_S ? 'start' : 'middle'} {...muted}>{l}</text>
    ))}
    <text x={(LEFT + RIGHT) / 2} y={H - 6} textAnchor="middle" {...muted}>Effort duration (log scale)</text>
   </svg>
   <figcaption>
    An illustrative rider’s power curve from 1 minute to 2 hours. They gained {Math.round(gain20)} to {Math.round(gain5)} W from 5 to
    20 minutes. The {Math.abs(dip1)} W dip at 1 minute comes from a missing effort, not lost fitness.
   </figcaption>
   <details className="chart-table">
    <summary>Chart data</summary>
    <table>
     <thead><tr><th scope="col">Duration</th><th scope="col">Previous 90 days (W)</th><th scope="col">Last 90 days (W)</th></tr></thead>
     <tbody>
      {CURVE.map(p => <tr key={p.seconds}><td>{p.label}</td><td>{Math.round(p.previous)}</td><td>{Math.round(p.last)}</td></tr>)}
     </tbody>
    </table>
   </details>
  </figure>
 );
}

export default function PowerCurve() {
 return (
  <Article
   meta={meta}
   lede={<>A power curve plots the best average power you held for every duration in a chosen period, from a one-second sprint to a ride
    of several hours. The left end shows sprint power, the middle shows short hard efforts, and the right end shows how long you can hold
    a high pace. Comparing two periods shows where your power changed. A lower point only means you lost power if you went all out for
    that duration in both periods.</>}
   outline={[
    {id: 'what', label: 'What the curve is'},
    {id: 'shape', label: 'Reading its shape'},
    {id: 'compare', label: 'Comparing two periods'},
    {id: 'limits', label: 'When a point misleads'},
    {id: 'measure', label: 'Keeping it honest'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/power-zones/', label: 'Your power zones'},
    {to: '/tools/workout-builder/', label: 'Build an all-out effort session'},
   ]}
   sources={[
    {label: 'Pinot, J. & Grappe, F. (2011). The record power profile to assess performance in elite cyclists. International Journal of Sports Medicine, 32(11), 839–844',
     href: 'https://doi.org/10.1055/s-0031-1279773', note: 'the curve’s shape and how it differs by rider type'},
    {label: 'Quod, M. J., Martin, D. T., Martin, J. C. & Laursen, P. B. (2010). The power profile predicts road cycling MMP. International Journal of Sports Medicine, 31(6), 397–401',
     href: 'https://doi.org/10.1055/s-0030-1247528', note: 'best efforts from races matched a lab test from 1 to 10 minutes'},
    {label: 'Jones, A. M., Vanhatalo, A., Burnley, M., Morton, R. H. & Poole, D. C. (2010). Critical power: implications for determination of V̇O2max and exercise tolerance. Medicine & Science in Sports & Exercise, 42(10), 1876–1890',
     href: 'https://doi.org/10.1249/MSS.0b013e3181d9cf7f', note: 'critical power and W′'},
   ]}
   methodology={<p>
    Every rider and number in the examples is illustrative, and the 3 to 20-minute bests come from a critical power of {CP_W} W and a W′
    of {W_PRIME_J / 1000} kJ so the curve has a realistic shape. The site’s tests check that each curve falls as duration rises and that
    the tables match the chart. The studies were checked for authors, volume and pages. Pinot and Grappe studied 17 professional and elite
    riders, and Quod and colleagues studied ten well-trained young men, so neither describes every rider. We left out power-profile tables
    that rank riders by category, because they vary between coaches and sources. How SurgeIQ Lab draws its curve was checked against the
    app. Training notes are general, not a plan for any one rider.
   </p>}
  >
   <h2 id="what">A power curve plots your best average power for every duration in a period</h2>
   <p>
    For each duration, an app slides a window of that length across every ride in the period and keeps the highest average power it
    finds. Your best 5 minutes might come from a climb in one ride and your best 20 minutes from a time trial in another. Plotted together,
    those bests form one line, sometimes called a mean maximal power (MMP) or power-duration curve.
   </p>
   <p>
    The line always slopes down from left to right. Any 10-minute stretch contains a 5-minute stretch with at least the same average, so
    your best 5 minutes can never be lower than your best 10. Apps draw the time axis on a log scale so that seconds, minutes and hours
    all fit.
   </p>
   <div className="table-scroll">
    <table>
     <caption>An illustrative rider’s bests over 90 days</caption>
     <thead><tr><th scope="col">Duration</th><th scope="col">Best average power</th></tr></thead>
     <tbody>
      {TABLE_SECONDS.map(s => <tr key={s}><td>{point(s).label}</td><td className="nowrap">{fmt(point(s).last)}</td></tr>)}
     </tbody>
    </table>
   </div>

   <h2 id="shape">The shape of the curve shows what kind of rider you are</h2>
   <p>Read the curve in three parts:</p>
   <ul>
    <li>The left end, up to about 30 seconds, is sprint power: how hard you can jump out of a corner or contest a finish.</li>
    <li>The middle, from about 1 to 10 minutes, is short, hard efforts: an attack, a short climb, a bridge to a break.</li>
    <li>The right end, from 20 minutes up, is how long you can hold a high pace. Your best 20 to 60 minutes sits close to your threshold,
     which is why the curve is a cross-check on your <Link to="/guides/ftp-and-power-zones/">FTP</Link>.</li>
   </ul>
   <p>
    Julien Pinot and Frédéric Grappe followed 17 professional and elite riders through a season with power meters. Each rider’s record
    curve had the same falling shape, but the details differed by rider type. Sprinters held the highest records at the short, high-power
    end, while climbers and flat-road specialists beat the sprinters at the longest durations. The authors called the curve a signature of
    a rider’s capacities.
   </p>
   <p>
    To compare yourself with heavier or lighter riders, divide by body weight. The same {fmt(point(1200).last)} for 20 minutes is
    {' '}{wattsPerKg(point(1200).last, 70)} W/kg for a 70 kg rider and {wattsPerKg(point(1200).last, 60)} W/kg for a 60 kg rider.
    {' '}<Link to="/guides/watts-per-kilogram/">Watts per kilogram</Link> explains which power and which weight to use.
   </p>
   <p>
    Beyond a few minutes, the curve flattens toward a power you can sustain for a long time without tiring quickly. That level is your
    {' '}<Link to="/guides/critical-power-w-prime/">critical power</Link>, and the extra work you can do above it is W′. Andrew Jones and
    colleagues describe how the two numbers fit this part of the curve.
   </p>

   <h2 id="compare">Comparing two periods shows where your power changed</h2>
   <p>Lay this 90 days over the 90 before and read the gap at each duration. In the illustrative rider’s case:</p>
   <div className="table-scroll">
    <table>
     <caption>The same rider, two 90-day periods</caption>
     <thead><tr><th scope="col">Duration</th><th scope="col">Previous 90 days</th><th scope="col">Last 90 days</th><th scope="col">Change</th></tr></thead>
     <tbody>
      {COMPARE_SECONDS.map(s => (
       <tr key={s}>
        <td>{point(s).label}</td><td className="nowrap">{fmt(point(s).previous)}</td>
        <td className="nowrap">{fmt(point(s).last)}</td><td className="nowrap">{signed(change(s))}</td>
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <CurveChart/>
   <p>
    In this example the rider spent the block on threshold and VO2max intervals, which fits the gains at 5 and 20 minutes, and rode fewer
    long rides, which fits the small dip at 2 hours. Compare periods that are alike where you can: winter against last winter, or a build
    against the build before it. A race season against an off-season mostly shows what you did, not what you could do.
   </p>

   <h2 id="limits">A low point often means you didn’t go all out, not that you lost fitness</h2>
   <p>
    The curve only knows what you rode. The {Math.abs(dip1)} W drop at 1 minute in the example came from a block with no hard one-minute
    efforts. Training intervals, group rides and races all fill different parts of the curve, so a quiet stretch at one duration can look
    like a loss.
   </p>
   <p>When a point moves sharply, check these first:</p>
   <ul>
    <li>Did you ride all out for that duration in both periods? If not, the lower number is a missing effort.</li>
    <li>Is the best effort real? A power-meter spike can set a 5-second record far above anything you can repeat. Open the ride and look.</li>
    <li>Did your equipment change? A new power meter, a fresh calibration or a different bike can move every point a few percent.</li>
    <li>Was it indoors or outside? Many riders produce less power on a trainer than on the road, so a winter indoors can pull the right
     end down. <Link to="/guides/indoor-vs-outdoor-power/">Indoor vs outdoor power</Link> covers why.</li>
   </ul>

   <h2 id="measure">All-out efforts at a few durations keep the curve honest</h2>
   <p>
    You don’t need a lab test. Max Quod and colleagues found that ten riders’ best efforts from road races matched their laboratory power
    profile test for durations from 1 to 10 minutes. Hard riding fills the curve when it is genuinely all out.
   </p>
   <ol>
    <li>Every few weeks, go all out at a few durations that matter to you: a sprint of 5 to 15 seconds, a 1-minute effort, a 5-minute
     effort and a 20-minute effort cover most of the curve.</li>
    <li>Ride them fresh, after a <Link to="/guides/cycling-warm-up/">warm-up</Link>, and on the same bike and power meter when you can.</li>
    <li>Compare the curve over 90 days, not one week, so a single bad day doesn’t decide the picture.</li>
    <li>Open the ride behind any surprising best and check the power trace before you trust it.</li>
   </ol>
   <p>
    <strong>In SurgeIQ Lab.</strong> The power curve on the Performance page is part of SurgeIQ Lab <Link to="/accounts/">accounts</Link>;
    that page says what’s available. It draws a 90-day curve from your saved best efforts, from 1 second to 2 hours, with the previous 90
    days as a dashed line. Pick a duration to see your watts in each period, the difference, whether it is a new best over 180 days, and
    the ride that set it.
   </p>
   <p>
    The curve shows fresh power. How much of it you keep late in a long ride is a separate question, covered
    in <Link to="/guides/cycling-durability/">durability</Link>.
   </p>
   <p className="small">
    This guide is general information, not a training plan or medical advice. Going all out is hard on the body. If you have a heart
    condition, are returning from illness or injury, or are unsure whether maximal efforts are safe for you, see a doctor first.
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
    {to: '/guides/critical-power-w-prime/', label: 'Critical power and W′', why: 'The model fitted to the right-hand side of the curve.'},
    {to: '/guides/watts-per-kilogram/', label: 'Watts per kilogram', why: 'Compare your curve with riders of a different weight.'},
    {to: '/guides/ftp-test/', label: 'FTP test', why: 'An all-out effort that fills the threshold end of the curve.'},
   ]}/>
  </Article>
 );
}
