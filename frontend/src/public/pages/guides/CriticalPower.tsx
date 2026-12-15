import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {CriticalPowerChart} from '../../CriticalPowerChart';
import {CP, W_PRIME, critSurges, shareRecovered, timeToEmpty} from '../../criticalPower';

const meta = pageMeta('/guides/critical-power-w-prime/');
const kj = (joules: number) => Math.round(joules / 1000);
const pct = (share: number) => Math.round(share * 100);
const clock = (seconds: number) => `${Math.floor(seconds / 60)} min ${Math.floor(seconds % 60)} s`;
const TABLE_W = [275, 300, 350, 400];
const FLOAT_W = 212.5, EASY_W = 118.75;   // midpoints of the crit float (80–90%) and VO2max recovery (40–55%) at 250 W
const TESTS_S = [180, 720];               // two example test efforts: 3 and 12 minutes
const session = critSurges();
const [firstSet, secondSet] = session.sets;

export default function CriticalPower() {
 const tests = TESTS_S.map(s => ({minutes: s / 60, watts: CP + W_PRIME / s, work: (CP + W_PRIME / s) * s}));
 const slope = (tests[1].work - tests[0].work) / (TESTS_S[1] - TESTS_S[0]);
 return (
  <Article
   meta={meta}
   lede={`Critical power (CP) is the highest power you can hold without steadily using up a limited reserve. W′ (“W prime”) is that reserve: a fixed amount of work, measured in kilojoules, that you can do above critical power. Every second above CP spends W′ at the rate you exceed it, and when it runs out you have to slow to CP or below. Below CP, W′ refills, slowly. For a rider with a CP of ${CP} W and a W′ of ${kj(W_PRIME)} kJ, 300 W lasts about ${clock(timeToEmpty(300))} and 350 W about ${clock(timeToEmpty(350))}.`}
   outline={[
    {id: 'cp', label: 'What CP is'},
    {id: 'spend', label: 'Spending W′'},
    {id: 'refill', label: 'Refilling W′'},
    {id: 'measure', label: 'Measuring'},
    {id: 'limits', label: 'Limits'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build surge sessions'},
    {to: '/tools/power-zones/', label: 'Your power zones'},
   ]}
   sources={[
    {label: 'Jones, A. M. & Vanhatalo, A. (2017). The ‘Critical Power’ Concept: Applications to Sports Performance with a Focus on Intermittent High-Intensity Exercise. Sports Med 47(Suppl 1), 65–78',
     href: 'https://doi.org/10.1007/s40279-017-0688-0'},
    {label: 'Poole, D. C., Burnley, M., Vanhatalo, A., Rossiter, H. B. & Jones, A. M. (2016). Critical Power: An Important Fatigue Threshold in Exercise Physiology. Med Sci Sports Exerc 48(11), 2320–2334',
     href: 'https://doi.org/10.1249/MSS.0000000000000939'},
    {label: 'Skiba, P. F., Chidnok, W., Vanhatalo, A. & Jones, A. M. (2012). Modeling the expenditure and reconstitution of work capacity above critical power. Med Sci Sports Exerc 44(8), 1526–1532',
     href: 'https://pubmed.ncbi.nlm.nih.gov/22382171/'},
    {label: 'Karsten, B., Petrigna, L., Klose, A., Bianco, A., Townsend, N. & Triska, C. (2021). Relationship Between the Critical Power Test and a 20-min Functional Threshold Power Test in Cycling. Front Physiol 11, 613151',
     href: 'https://doi.org/10.3389/fphys.2020.613151'},
   ]}
   methodology={<p>
    The definitions of critical power and W′, the intensity domains, the 2–15 minute testing method and the 3-minute all-out test come from two
    peer-reviewed reviews (Jones &amp; Vanhatalo, 2017; Poole et al., 2016). The comparison of CP and FTP is from Karsten et al. (2021). The W′
    balance model and its recovery time constant are from Skiba et al. (2012), as set out in the Jones &amp; Vanhatalo review. The worked rider
    (CP {CP} W, W′ {kj(W_PRIME)} kJ) is illustrative and sits near one study’s group averages; the crit surges numbers apply the 2012 model to
    SurgeIQ Lab’s own example workout ridden exactly at target. Later versions of the W′ balance model give somewhat different numbers. This
    guide is general information, not individual training advice.
   </p>}
  >
   <h2 id="cp">Critical power is the line between efforts that settle and efforts on a clock</h2>
   <p>
    Ride a little below critical power and your breathing, heart rate and oxygen use rise for a few minutes and then level off. It’s hard, but
    your body reaches a steady state. Ride a little above it and they never settle: oxygen uptake keeps climbing until it reaches its maximum,
    and you reach your limit. Exercise physiologists call these the heavy and severe intensity domains, and critical power is the boundary
    between them (Jones &amp; Vanhatalo, 2017; Poole et al., 2016).
   </p>
   <p>
    CP sits close to FTP, and many riders treat them as the same number. They aren’t quite. In one study of 17 trained cyclists and
    triathletes, CP averaged 256 W and FTP (95% of a 20-minute test) 249 W; for individual riders the gap ranged from about 19 W below to 33 W
    above (Karsten et al., 2021). This guide uses a rider whose CP and <Link to="/guides/ftp-and-power-zones/">FTP</Link> are both {CP} W to
    keep the numbers simple.
   </p>

   <h2 id="spend">W′ is a fixed amount of work above critical power, so the harder you go, the sooner it’s gone</h2>
   <p>
    W′ is measured in joules, like the energy in a battery. Riding at 300 W with a CP of {CP} W spends it at 50 joules per second; riding at
    350 W spends it at 100 joules per second. So the time you can last above CP is:
   </p>
   <p><strong>time to exhaustion = W′ ÷ (power − CP)</strong></p>
   <p>For a rider with a CP of {CP} W and a W′ of {kj(W_PRIME)} kJ ({W_PRIME.toLocaleString('en-US')} J):</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Power</th><th scope="col">Above CP</th><th scope="col">W′ spent per second</th><th scope="col">Time until W′ is empty</th></tr></thead>
     <tbody>
      {TABLE_W.map(w => (
       <tr key={w}>
        <th scope="row">{w} W</th>
        <td className="num">{w - CP} W</td>
        <td className="num">{w - CP} J</td>
        <td className="num">{clock(timeToEmpty(w))}</td>
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    So every hard effort has a price. A 20-second jump to 350 W costs this rider {kj(session.surgeCost)} kJ, a tenth of W′. It also explains
    the shape of a power-duration curve: the power you can hold falls quickly over the first few minutes and then flattens toward CP.
   </p>

   <h2 id="refill">W′ refills below critical power, slowly, and faster the easier you ride</h2>
   <p>
    Drop below CP and W′ starts coming back, but much more slowly than it went. Measured in the lab, about half of a spent W′ returns in
    roughly four to five minutes of easy riding (Jones &amp; Vanhatalo, 2017; Poole et al., 2016). Recovery is quicker the further below CP you ride.
   </p>
   <p>
    The most widely used model of this, Skiba’s W′ balance, sets the recovery time constant from how far below CP you are (Skiba et al.,
    2012). For the {CP} W rider:
   </p>
   <ul>
    <li>Floating at 85% of FTP (about {Math.round(FLOAT_W)} W), 40 seconds wins back only about {pct(shareRecovered(FLOAT_W, 40))}% of the W′ already spent.</li>
    <li>Spinning easily at about 47% of FTP ({Math.round(EASY_W)} W), 3 minutes wins back about {pct(shareRecovered(EASY_W, 180))}%.</li>
   </ul>
   <CriticalPowerChart/>
   <p>
    Repeated surges show it most clearly. SurgeIQ Lab’s Crit surges 2 × 10 workout has twenty 20-second jumps at 130–150% of FTP, each
    followed by 40 seconds at 80–90%. In the W′ balance model, the first set of ten takes this rider from {kj(W_PRIME)} kJ down to
    about {kj(firstSet.low)} kJ, because the 40-second floats are too close to CP to refill much. Eight easy minutes bring it back to
    about {kj(secondSet.before)} kJ, and the second set ends at about {kj(secondSet.low)} kJ. Across the session the rider does
    {' '}{kj(session.spentAboveCp)} kJ of work above CP, twice their W′, which is only possible
    because it keeps refilling.
   </p>
   <p>
    In a race, the power you ride between surges decides how much W′ comes back before the next one. Sitting in, soft-pedalling through
    corners and staying out of the wind all lower the power between efforts. The <Link to="/guides/road-race-vs-criterium/">road race vs
    criterium guide</Link> covers how that shapes training for each.
   </p>
   <p>
    <strong>In SurgeIQ Lab:</strong> workouts use %FTP targets, and the <Link to="/tools/workout-builder/"
    data-track="guide_to_tool">workout builder</Link> lets you set the length and power of surges and of the recoveries between them, which
    is where the W′ cost of a session is decided. Fitting a critical power and W′ to your own recent best efforts, and a W′ balance line on
    your rides, are part of <Link to="/accounts/">SurgeIQ Lab accounts</Link>; that page says what’s available.
   </p>

   <h2 id="measure">You estimate CP and W′ from several maximal efforts of about 2 to 15 minutes</h2>
   <p>
    Critical power and W′ come from the relationship between how hard you can go and for how long. The standard lab method is three to five
    all-out efforts at different fixed powers, chosen so each lasts between about 2 and 15 minutes, done on separate days (Jones &amp;
    Vanhatalo, 2017).
   </p>
   <p>
    Plot the total work of each effort against its duration and the points fall on a straight line. The slope is CP; where the line meets
    zero time is W′. With two efforts, for example:
   </p>
   <ul>
    {tests.map(t => <li key={t.minutes}>{t.minutes} minutes at {Math.round(t.watts)} W = {kj(t.work)} kJ of work</li>)}
   </ul>
   <p>
    The slope is ({kj(tests[1].work)} − {kj(tests[0].work)}) kJ ÷ {TESTS_S[1] - TESTS_S[0]} s = {Math.round(slope)} W, which is CP. W′
    is {kj(tests[0].work)} kJ − ({Math.round(slope)} W × {TESTS_S[0]} s) = {kj(tests[0].work - slope * TESTS_S[0])} kJ. More efforts across
    the range give a more reliable line.
   </p>
   <p>
    A single 3-minute all-out test is a shortcut used in research: power falls through the test and settles at about CP for the last 30
    seconds, and the work done above that end power estimates W′ (Jones &amp; Vanhatalo, 2017; Poole et al., 2016). It has to be truly
    all-out from the start, which is hard to do well outside a lab.
   </p>
   <p>
    Analysis apps often estimate CP and W′ from your best efforts in recent rides instead, the points on your
    {' '}<Link to="/guides/power-curve/">power curve</Link>. That only works if those rides include real
    maximal efforts of the right lengths; if they don’t, the numbers will be off. Maximal efforts are very hard, so check with a doctor first
    if you have any health concerns. The <Link to="/guides/ftp-test/">FTP test guide</Link> covers testing your threshold.
   </p>

   <h2 id="limits">Critical power and W′ are estimates, best for efforts of a few minutes</h2>
   <p>The model is useful, but it simplifies:</p>
   <ul>
    <li>
     <strong>It fits efforts of roughly 2 to 15 minutes best.</strong> That is the range used to measure it. For sprints of a few seconds or
     efforts approaching an hour, the simple formula predicts less well.
    </li>
    <li>
     <strong>Small errors in CP move everything.</strong> A CP estimate of 200 W could really be anywhere from about 190 to 210 W (Poole et
     al., 2016). Because the time formula divides by power minus CP, a few watts’ error changes the predicted time a lot at powers just above
     CP, and can make a W′ balance line hit zero while you are still riding.
    </li>
    <li>
     <strong>Recovery varies between riders.</strong> The review that sets out the W′ balance model notes that how fast W′ comes back is
     “highly variable between individuals” (Jones &amp; Vanhatalo, 2017). Treat a W′ balance line as an estimate, not a fuel gauge.
    </li>
    <li>
     <strong>There’s more than one version.</strong> Skiba’s group later revised the W′ balance model, and apps use different versions and
     settings, so the same ride can show different W′ balance lines in different apps.
    </li>
    <li>
     <strong>CP and W′ are measured fresh.</strong> After hard work, critical power can fall, by different amounts for different riders. The <Link
     to="/guides/cycling-durability/">durability guide</Link> covers how much power holds up late in a long ride.
    </li>
   </ul>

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
    {to: '/guides/normalized-power/', label: 'Normalized power and intensity factor', why: 'How a varied ride is summed up in one number.'},
    {to: '/guides/pacing-a-climb/', label: 'How to pace a long climb', why: 'Why starting above threshold costs you later.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Set the length and power of surges and recoveries.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
