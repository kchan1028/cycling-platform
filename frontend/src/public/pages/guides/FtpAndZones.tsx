import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, ZoneScale} from '../../components';
import {pageMeta} from '../../site';
import {POWER_ZONES} from '../../training-data';

const meta = pageMeta('/guides/ftp-and-power-zones/');

export default function FtpAndZones() {
 return (
  <Article
   meta={meta}
   lede="Functional threshold power (FTP) is the reference point most cycling power targets are written against. This guide covers what it is, how riders usually estimate it, and how power zones follow from it."
   outline={[
    {id: 'what', label: 'What FTP is'},
    {id: 'estimate', label: 'Estimating FTP'},
    {id: 'zones', label: 'From FTP to zones'},
    {id: 'using', label: 'Using zones in workouts'},
    {id: 'wkg', label: 'Watts per kilogram'},
    {id: 'limits', label: 'Limitations'},
   ]}
   tools={[{to: '/tools/power-zones/', label: 'Power zone calculator'}, {to: '/tools/climb-calculator/', label: 'Climb calculator'}, {to: '/tools/workout-builder/', label: 'Workout builder'}]}
   sources={[
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'origin of the FTP concept and the power-level system these zones follow'},
   ]}
   methodology={<p>Zone boundaries on this page are the ones SurgeIQ Lab uses in the app and in the power zone calculator, so the numbers match what you see after signing in.</p>}
  >
   <h2 id="what">What FTP is</h2>
   <p>
    FTP is usually described as the highest power a rider can sustain in a quasi-steady state for about an hour. It is a practical
    anchor rather than a precise physiological boundary: it gives every rider a personal reference so that a target like
    “95% of FTP” means a comparable effort for different people.
   </p>

   <h2 id="estimate">Estimating FTP</h2>
   <p>Riders rarely ride all-out for an hour to find it. Common estimates include:</p>
   <ul>
    <li><strong>20-minute test</strong> — ride a well-paced, maximal 20 minutes after a thorough warmup; FTP is commonly estimated as about 95% of that average power.</li>
    <li><strong>Race or hard-effort data</strong> — sustained power from recent hard efforts of a similar length.</li>
    <li><strong>Ramp tests</strong> — short, step-increasing tests used by many training apps; the conversion to FTP varies by protocol.</li>
   </ul>
   <p>
    Whichever method you use, use it consistently, and re-estimate when training clearly feels easier or harder than intended.
    <Link to="/guides/ftp-test/"> How to test your FTP</Link> compares the 20-minute, ramp and 8-minute tests step by step.
   </p>

   <h2 id="zones">From FTP to zones</h2>
   <p>Zones divide the range of power into bands with different training purposes. SurgeIQ Lab uses six levels as a percentage of FTP:</p>
   <figure>
    <ZoneScale/>
    <figcaption>Six power zones as a percentage of FTP. Boundaries at 55, 75, 90, 105 and 120% of FTP; the app’s top zone runs to 150%.</figcaption>
   </figure>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Zone</th><th>% of FTP</th><th>Typical use</th></tr></thead>
     <tbody>
      {POWER_ZONES.map(z => (
       <tr key={z.zone}><td><strong>{z.zone} {z.name}</strong></td><td className="num">{z.low === 0 ? `< ${z.high}%` : `${z.low}–${z.high}%`}</td><td>{z.use}</td></tr>
      ))}
     </tbody>
    </table>
   </div>

   <h2 id="using">Using zones in workouts</h2>
   <p>
    Workouts written in percentages scale automatically. With an FTP of 250 W, “5 min at 105–110% FTP” is 263–275 W; with an FTP
    of 200 W it is 210–220 W. SurgeIQ Lab keeps targets as percentages and only converts to watts for display or for formats that
    require absolute watts. FIT workout files store percentages directly, so a Garmin Edge applies the FTP set on the device —
    keep that in step with the FTP you train with (<Link to="/guides/fit-workout-files/">more on FIT</Link>).
   </p>

   <h2 id="wkg">Watts per kilogram</h2>
   <p>
    Dividing FTP by body weight gives watts per kilogram (W/kg), which matters most when climbing. It is useful for comparing your
    own fitness over time; it says little on its own about flat-road or time-trial speed, where aerodynamics dominate. The
    <Link to="/tools/climb-calculator/" data-track="guide_to_tool"> climb calculator</Link> shows how W/kg turns into time on a real climb, and
    <Link to="/guides/watts-per-kilogram/"> watts per kilogram explained</Link> covers when W/kg matters and when it doesn’t.
   </p>

   <h2 id="limits">Limitations</h2>
   <ul>
    <li>FTP estimates carry error; a few percent either way changes every zone.</li>
    <li>Zone edges are conventions. 74% and 76% of FTP are not meaningfully different efforts.</li>
    <li>Short efforts depend on more than FTP; two riders with the same FTP can differ a lot over 30 seconds.</li>
    <li>Fatigue, heat and altitude change how a given power feels. Heart rate and perceived effort add useful context.</li>
   </ul>

   <NextSteps items={[
    {to: '/tools/power-zones/', label: 'Calculate your zones', why: 'Enter your FTP to get each zone in watts.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Workout types by zone', why: 'What endurance, threshold and VO2max sessions look like.'},
    {to: '/guides/read-a-structured-workout/', label: 'Read a structured workout', why: 'Put the zones into a real session.'},
   ]}/>
  </Article>
 );
}
