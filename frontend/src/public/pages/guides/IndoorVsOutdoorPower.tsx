import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {AirflowBars} from '../../IndoorPowerCharts';
import {AIRFLOW, INDOOR_FTP, ROAD_FTP, STUDIES, outdoorGainPct, stillAirDeficitPct, threshold} from '../../indoorPower';

const meta = pageMeta('/guides/indoor-vs-outdoor-power/');

export default function IndoorVsOutdoorPower() {
 const mieras = STUDIES.find(s => s.key === 'mieras')!;
 const jeffries = STUDIES.find(s => s.key === 'jeffries')!;
 const gap = Math.round(stillAirDeficitPct());
 const [roadLow, roadHigh] = threshold(ROAD_FTP), [indoorLow, indoorHigh] = threshold(INDOOR_FTP);
 const indoorGap = Math.round((1 - INDOOR_FTP / ROAD_FTP) * 100);

 return (
  <Article
   meta={meta}
   lede={`Many riders produce less power on an indoor trainer than on the road, mainly because of heat in still air, a bike that doesn’t move under them, and less practice riding hard indoors. The gap varies a lot between riders: studies have found anything from no average difference to over 20% at the same perceived effort. Cool the room with a strong fan, measure both places with the same power meter, and if your indoor numbers are consistently lower, set indoor targets from an indoor test.`}
   outline={[
    {id: 'gap', label: 'How big the gap is'},
    {id: 'heat', label: 'Heat'},
    {id: 'other', label: 'Measurement, feel and habit'},
    {id: 'do', label: 'What to do'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/power-zones/', label: 'Zones for each FTP'},
    {to: '/guides/ftp-test/', label: 'Test your FTP'},
   ]}
   sources={[
    {label: 'Mieras, M. E., Heesch, M. W. & Slivka, D. R. (2014). Physiological and psychological responses to outdoor vs. laboratory cycling. J Strength Cond Res 28(8), 2324–2329',
     href: 'https://doi.org/10.1519/JSC.0000000000000384'},
    {label: 'Lipski, E. S., Spindler, D. J., Hesselink, M. K. C., Myers, T. D. & Sanders, D. (2022). Differences in performance assessments conducted indoors and outdoors in professional cyclists. Int J Sports Physiol Perform 17(7), 1054–1060',
     href: 'https://doi.org/10.1123/ijspp.2021-0341'},
    {label: 'Jeffries, O., Waldron, M., Patterson, S. D. & Galna, B. (2019). An analysis of variability in power output during indoor and outdoor cycling time trials. Int J Sports Physiol Perform 14(9), 1273–1279',
     href: 'https://doi.org/10.1123/ijspp.2018-0539'},
    {label: 'Smith, M. F., Davison, R. C., Balmer, J. & Bird, S. R. (2001). Reliability of mean power recorded during indoor and outdoor self-paced 40 km cycling time-trials. Int J Sports Med 22(4), 270–274',
     href: 'https://doi.org/10.1055/s-2001-13813'},
    {label: 'Kowalski, T., Sadowska, D. & Wiecha, S. (2024). Differences between indoor and outdoor field cycling tests in triathletes are associated with training environment history and BMI. J Sports Med Phys Fitness 64(10), 1039–1047',
     href: 'https://doi.org/10.23736/S0022-4707.24.15921-X'},
    {label: 'Bright, F. M., Clark, B., Jay, O. & Périard, J. D. (2023). Influence of air velocity on self-paced exercise performance in hot conditions. Med Sci Sports Exerc 55(8), 1382–1391',
     href: 'https://doi.org/10.1249/MSS.0000000000003168'},
    {label: 'Bouillod, A., Pinot, J., Soto-Romero, G., Bertucci, W. & Grappe, F. (2017). Validity, sensitivity, reproducibility, and robustness of the PowerTap, Stages, and Garmin Vector power meters in comparison with the SRM device. Int J Sports Physiol Perform 12(8), 1023–1030',
     href: 'https://doi.org/10.1123/ijspp.2016-0436', note: 'one rider; cited only to show that two devices can disagree'},
   ]}
   methodology={<p>
    The findings come from peer-reviewed studies comparing the same riders indoors and outdoors, and from a study of airflow and performance
    in the heat. Each study is small, and they use different tests and riders, from recreational cyclists to professionals, so this guide
    reports their range rather than a single figure. We cite the power meter study, which tested one rider in specific conditions, only to
    show that two devices can disagree. Numbers in the FTP example are illustrative. This guide is general information, not individual
    training or medical advice.
   </p>}
  >
   <p>
    <strong>Health note:</strong> hard efforts indoors in a hot room raise core temperature quickly. Use a fan, drink, and stop if you feel
    dizzy, sick or unusually hot.
   </p>

   <h2 id="gap">The gap is real for many riders, but its size varies widely</h2>
   <p>
    Studies comparing the same riders indoors and outdoors don’t agree on one number, because the gap depends on the rider, the test and the
    setup:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Study</th><th scope="col">Riders and test</th><th scope="col">Indoor vs outdoor</th></tr></thead>
     <tbody>
      {STUDIES.map(s => {
       const pct = outdoorGainPct(s);
       return (
        <tr key={s.key}>
         <th scope="row">{s.cite}</th>
         <td>{s.riders}; {s.test}</td>
         <td>
          {s.indoorW && s.outdoorW && <span className="num">{Math.round(s.indoorW)} W vs {Math.round(s.outdoorW)} W ({pct! >= 0 ? '+' : ''}{pct!.toFixed(1)}% outdoors). </span>}
          {s.note}
         </td>
        </tr>
       );
      })}
     </tbody>
    </table>
   </div>
   <p>
    At one end, recreational cyclists asked to ride at the same perceived effort put out {Math.round(outdoorGainPct(mieras)!)}% more power
    outdoors. At the other, competitive cyclists in 20-minute time trials were within {Math.round(jeffries.outdoorW! - jeffries.indoorW!)} W,
    though their outdoor power fluctuated much more. Several studies also found that the gap differs a lot from rider to rider. So
    “you’ll lose 5–10% indoors” is a guess about someone else. Your own gap is the one that matters, and it can only come from your own data.
   </p>

   <h2 id="heat">Heat in still air is the biggest cause you can fix</h2>
   <p>
    Riding outdoors, you make your own wind: at 30 km/h the air moves past you at 30 km/h and carries heat away. On a trainer you’re still,
    so sweat evaporates slowly and body temperature climbs faster at the same power.
   </p>
   <AirflowBars/>
   <p>
    In that study, power was about {gap}% lower in still air, and airflow faster than {AIRFLOW[1].kmh} km/h gave no further benefit. It was
    done in the heat; in a cool room the effect will be smaller, but the principle is the same: the body gets rid of heat by moving air over
    the skin. A strong fan pointed at your torso, a cool room, and a drink within reach are the cheapest ways to close part of the gap.
   </p>

   <h2 id="other">Measurement, ride feel and habit explain much of the rest</h2>
   <p>Three other things widen or narrow the gap:</p>
   <ul>
    <li>
     <strong>Different power meters.</strong> A smart trainer’s built-in power reading and the power meter on your bike are separate
     measurements and can read a few percent apart. In one laboratory comparison, some bike power meters read about 5% lower than a reference
     device in certain conditions (Bouillod et al., 2017). If you compare indoor and outdoor numbers, record both on the same power meter.
    </li>
    <li>
     <strong>How the bike feels.</strong> On the road the bike sways, you shift your weight and stand on climbs, and the bike keeps rolling
     between pedal strokes. On a trainer the bike is fixed and the resistance feels different. Professional riders in the Lipski study chose a
     cadence about 6 rpm higher indoors in some tests, a sign that riding indoors changes how riders produce power.
    </li>
    <li>
     <strong>Habit and motivation.</strong> Riders who train mostly indoors do relatively better there (Kowalski et al., 2024), and outdoors,
     terrain, wind and other riders push the pace without your noticing. At the same perceived effort, the riders in the Mieras study simply
     rode harder outside.
    </li>
   </ul>

   <h2 id="do">Test where you train, cool the room, and keep the numbers apart if they differ</h2>
   <p>The aim is targets that feel right where you ride them:</p>
   <ol>
    <li>Use one power meter for both. If your bike has a power meter, have your indoor app record from it rather than from the trainer, so the two settings are measured the same way.</li>
    <li>Cool the room with a fan blowing on you, especially for intervals and tests.</li>
    <li>Test where you do most of your structured training. The <Link to="/guides/ftp-test/">FTP test guide</Link> covers keeping conditions the same from test to test.</li>
    <li>
     If your indoor numbers are consistently lower, keep two FTPs. Say your road FTP is {ROAD_FTP} W and an indoor test gives {INDOOR_FTP} W,
     about {indoorGap}% lower. Threshold intervals at 95–100% of FTP would be {roadLow}–{roadHigh} W indoors using the road number, which is
     too hard, or {indoorLow}–{indoorHigh} W using the indoor number. The <Link to="/tools/power-zones/" data-track="guide_to_tool">power zone
     calculator</Link> gives the zones for each.
    </li>
    <li>Check targets against feel and heart rate. If an interval that should feel like threshold feels much harder indoors, the target is probably set from the wrong number.</li>
   </ol>
   <p>
    Whichever number you use, keep it consistent, so a change in your results reflects a change in fitness rather than a change of setting.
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
    {to: '/guides/ftp-test/', label: 'How to test your FTP', why: 'Test fairly, indoors or out.'},
    {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Zones for each FTP.', event: 'guide_to_tool'},
    {to: '/guides/erg-vs-slope-mode/', label: 'ERG vs slope mode', why: 'Riding workouts on a smart trainer.'},
   ]}/>
  </Article>
 );
}
