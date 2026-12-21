import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {
 AFTER_2000_KJ_20_MIN, AVERAGE_POWERS, FRESH_20_MIN, RIDER_KG, WORK_LEVELS_KJ,
 formatDuration, kjPerKg, minutesToReach, retainedPercent,
} from '../../durability';

const meta = pageMeta('/guides/cycling-durability/');
const kj = (value: number) => value.toLocaleString('en-US');

export default function Durability() {
 const kept = retainedPercent(AFTER_2000_KJ_20_MIN, FRESH_20_MIN);
 return (
  <Article
   meta={meta}
   lede="Durability is how much of your fresh power you keep after hours of riding. It’s measured by comparing your best power for a set duration, such as 5 or 20 minutes, after a set amount of work (often 1,000, 2,000 or 3,000 kJ) with your best for the same duration when fresh. Even professional cyclists lose a few percent after a long day, and in studies of pros the more successful riders lose less."
   outline={[
    {id: 'why', label: 'Why it matters'},
    {id: 'measure', label: 'How it’s measured'},
    {id: 'studies', label: 'What studies show'},
    {id: 'yours', label: 'Measuring yours'},
    {id: 'limits', label: 'Limits'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a long ride'},
    {to: '/tools/power-zones/', label: 'Your power zones'},
   ]}
   sources={[
    {label: 'Maunder, E., Seiler, S., Mildenhall, M. J., Kilding, A. E. & Plews, D. J. (2021). The importance of ‘durability’ in the physiological profiling of endurance athletes. Sports Med 51(8), 1619–1628',
     href: 'https://doi.org/10.1007/s40279-021-01459-0'},
    {label: 'Mateo-March, M., Valenzuela, P. L., Muriel, X., Gandia-Soriano, A., Zabala, M., Lucia, A., Pallares, J. G. & Barranco-Gil, D. (2022). The record power profile of male professional cyclists: fatigue matters. Int J Sports Physiol Perform 17(6), 926–931',
     href: 'https://doi.org/10.1123/ijspp.2021-0403'},
    {label: 'Valenzuela, P. L., Alejo, L. B., Ozcoidi, L. M., Lucia, A., Santalla, A. & Barranco-Gil, D. (2023). Durability in professional cyclists: a field study. Int J Sports Physiol Perform 18(1), 99–103',
     href: 'https://doi.org/10.1123/ijspp.2022-0202'},
    {label: 'van Erp, T., Sanders, D. & Lamberts, R. P. (2021). Maintaining power output with accumulating levels of work done is a key determinant for success in professional cycling. Med Sci Sports Exerc 53(9), 1903–1910',
     href: 'https://doi.org/10.1249/MSS.0000000000002656'},
    {label: 'Spragg, J., Leo, P. & Swart, J. (2023). The relationship between training characteristics and durability in professional cyclists across a competitive season. Eur J Sport Sci 23(4), 489–498',
     href: 'https://doi.org/10.1080/17461391.2022.2049886'},
    {label: 'Spragg, J., Leo, P. & Swart, J. (2023). The relationship between physiological characteristics and durability in male professional cyclists. Med Sci Sports Exerc 55(1), 133–140',
     href: 'https://doi.org/10.1249/MSS.0000000000003024'},
   ]}
   methodology={<p>
    This guide draws on a review that defined durability for endurance sport (Maunder et al., 2021) and five studies of professional
    cyclists: a multi-season analysis of 112 riders’ power profiles (Mateo-March et al., 2022), a field test of 20-minute time-trial power
    before and after a long ride (Valenzuela et al., 2023), an analysis of power after accumulated work and race success (van Erp et al.,
    2021), and two studies on what relates to durability (Spragg et al., 2023; Spragg, Leo &amp; Swart, 2023). All are of professionals, and
    the training findings are correlations. The {RIDER_KG} kg rider, the {FRESH_20_MIN} W and {AFTER_2000_KJ_20_MIN} W example and the
    time-to-kilojoule table are illustrative arithmetic, not data. Fuelling during long rides affects late-race power but is left out here.
    This guide is general information, not individual training or medical advice.
   </p>}
  >
   <h2 id="why">Fresh numbers describe the start of a long ride, not the end</h2>
   <p>
    FTP, critical power and a power curve are usually built from efforts done rested or early in a ride. They describe what you can do
    fresh. A road race or a long group ride is often decided after three or four hours, when those numbers no longer hold.
   </p>
   <p>
    A 2021 review made this case for endurance sport in general. The physiological markers used to profile athletes, such as thresholds
    and the power they can hold, change during prolonged exercise, so a profile measured fresh can mislead pacing, training and performance
    prediction late in a long event. The authors proposed measuring “durability”: when that decline starts and how large it is (Maunder et
    al., 2021).
   </p>
   <p>
    For a rider, the practical question is simpler. Two riders with the same FTP can finish a hilly 100-mile ride very differently.
    Durability is the number that tells them apart.
   </p>

   <h2 id="measure">Durability is measured as power after a set amount of work</h2>
   <p>
    The common field method counts work done in kilojoules (kJ). A power meter records it: one watt for one second is one joule, so
    1,000 kJ is the work of riding 200 W for about {Math.round(minutesToReach(1000, 200))} minutes. You then take your best power for a fixed
    duration that starts after that much work, and compare it with your best fresh power for the same duration.
   </p>
   <p>How long it takes to reach each level depends on your average power, including the time you coast:</p>
   <div className="table-scroll">
    <table>
     <caption>Riding time to reach each level of work</caption>
     <thead>
      <tr><th scope="col">Average power</th>{WORK_LEVELS_KJ.map(level => <th scope="col" key={level}>{kj(level)} kJ</th>)}</tr>
     </thead>
     <tbody>
      {AVERAGE_POWERS.map(watts => (
       <tr key={watts}>
        <th scope="row">{watts} W</th>
        {WORK_LEVELS_KJ.map(level => <td key={level} className="nowrap">{formatDuration(minutesToReach(level, watts))}</td>)}
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    Some studies scale the work to body weight instead, in kilojoules per kilogram. For a {RIDER_KG} kg rider, 1,000 kJ is about
    {' '}{Math.round(kjPerKg(1000, RIDER_KG))} kJ/kg and 3,000 kJ is {Math.round(kjPerKg(3000, RIDER_KG))} kJ/kg. Scaling makes riders of
    different sizes easier to compare; plain kilojoules are simpler for following one rider over time.
   </p>
   <p>
    The result is usually expressed as a percentage of the fresh value. If your fresh 20-minute best is {FRESH_20_MIN} W and your best 20
    minutes after 2,000 kJ is {AFTER_2000_KJ_20_MIN} W, you kept {kept}% of it, a drop of {100 - kept}%. Your fresh bests are the points on
    your <Link to="/guides/power-curve/">power curve</Link>.
   </p>

   <h2 id="studies">Even professionals lose power as work builds up, and the better ones lose less</h2>
   <p>The decline is measurable at every level studied, and it grows with the work done:</p>
   <ul>
    <li>
     In 112 professional riders followed over several seasons, best power for efforts from 10 seconds to 2 hours fell by 1.6–3.0% after
     15 kJ/kg and by 6.0–9.7% after 45 kJ/kg. When fresh, WorldTour and ProTeam riders produced similar power; after the work built up,
     WorldTour riders held more, especially for efforts of 5 minutes or longer (Mateo-March et al., 2022).
    </li>
    <li>
     Twelve professional cyclists rode a 20-minute time trial fresh and again straight after about four hours of riding (around 40 kJ/kg).
     Average power fell from 386 W to 375 W, 2.9%, but the change ranged from an 8.5% loss to a 1.1% gain between riders (Valenzuela et
     al., 2023).
    </li>
    <li>
     In 26 professional riders across 85 seasons, the more successful climbers lost less of their 5- and 20-minute power after large
     amounts of work, and the more successful sprinters lost less of their 10-second and 1-minute power (van Erp et al., 2021).
    </li>
   </ul>
   <p>
    The spread is the useful part. In the time-trial study, fresh lab measures didn’t predict who would hold up: the size of the drop
    wasn’t related to VO2max, ventilatory threshold, peak power in a lab test or recent training load (Valenzuela et al., 2023).
   </p>

   <h2 id="yours">You can measure your own with a hard effort late in a long ride</h2>
   <p>You don’t need a lab. Two ways work:</p>
   <ol>
    <li>
     <strong>From rides you already do.</strong> Look for your best 5- and 20-minute power that started after 1,000 or 2,000 kJ, and
     compare it with your best fresh power for the same duration over the same few months. This works only if some long rides included
     real hard efforts late on; otherwise the “after” number reflects how hard you chose to ride, not what you could do.
    </li>
    <li>
     <strong>A planned test.</strong> Ride a known effort fresh, such as a 20-minute climb or time trial, and repeat it on another day at
     the end of a long ride once you’ve done a set amount of work. Keep the course, conditions and food the same (<Link to="/guides/carbs-per-hour-cycling/">how many carbs per hour</Link> covers
     what to eat on the long ride). This is the design of the
     time-trial study above.
    </li>
   </ol>
   <p>
    Compare like with like: the same duration, from the same period of training, on similar terrain. A 20-minute effort on a climb and one
    on the flat can differ for reasons that have nothing to do with fatigue.
   </p>
   <p>
    The <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> can lay out a long ride with a hard block near
    the end, as a structured workout you can export to a bike computer. Tracking your durability from your own rides over time, as best
    power after 1,000, 2,000 and 3,000 kJ beside your fresh best, is part of <Link to="/accounts/">SurgeIQ Lab accounts</Link>; that page
    says what’s available.
   </p>
   <p>
    The heart rate side of the same question is <Link to="/guides/aerobic-decoupling/">aerobic decoupling</Link>: how much harder your
    heart works to hold a steady power as a long ride goes on.
   </p>
   <p>
    Hard efforts after hours of riding are demanding. Eat and drink as you would in an event, and check with a doctor first if you have a
    heart condition or other health concern.
   </p>

   <h2 id="limits">Durability is a young measure, and how to train it isn’t settled</h2>
   <p>The research is recent and mostly on professionals, so treat it with care:</p>
   <ul>
    <li>
     <strong>Most data come from professionals.</strong> The studies above are of professional riders. The method applies to anyone, but
     how much amateurs typically lose hasn’t been described as well.
    </li>
    <li>
     <strong>Kilojoules don’t say how the work was done.</strong> 2,000 kJ ridden steadily and 2,000 kJ full of surges are not the same
     load, and a simple work total treats them alike.
    </li>
    <li>
     <strong>What predicts it is unclear.</strong> In a lab study of 10 professionals, how much of their critical power they kept after
     five 8-minute efforts just above it was strongly related to peak power in a lab test (Spragg, Leo &amp; Swart, 2023). In the field
     study above, the drop in time-trial power wasn’t (Valenzuela et al., 2023). The <Link to="/guides/critical-power-w-prime/">critical
     power guide</Link> explains CP and W′ in a fresh state.
    </li>
    <li>
     <strong>Training evidence is early.</strong> In 30 under-23 professionals followed through a season, power after 2,000 kJ changed more
     across the season than fresh power. Time below the first ventilatory threshold was related to it, and a shift toward a more polarized
     distribution went with gains in 12-minute power after 2,000 kJ (Spragg et al., 2023). These were associations in one group, not a
     tested training plan.
    </li>
   </ul>
   <p>
    What riders can reasonably take from this: long rides and the hard efforts within them are where durability shows, so it’s worth
    measuring there rather than assuming fresh numbers hold. The <Link to="/guides/polarized-vs-pyramidal-training/">polarized vs
    pyramidal guide</Link> covers how riders split easy and hard training.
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
    {to: '/guides/critical-power-w-prime/', label: 'Critical power and W′', why: 'How surges spend a fixed reserve above CP.'},
    {to: '/guides/road-race-vs-criterium/', label: 'Road race vs criterium', why: 'Why road races are decided late.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Plan a long ride with a hard block near the end.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
