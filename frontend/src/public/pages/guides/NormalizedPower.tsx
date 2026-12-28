import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {STRAVA_ENABLED} from '../../../features';
import {pageMeta} from '../../site';
import {NormalizedPowerChart} from '../../NormalizedPowerChart';
import {FTP, TABLE_KEYS, workoutPower} from '../../normalizedPower';

const meta = pageMeta('/guides/normalized-power/');
const rows = TABLE_KEYS.map(workoutPower);
const vo2 = workoutPower('vo2');
const endurance = workoutPower('endurance');
const W = (watts: number) => `${Math.round(watts)} W`;

export default function NormalizedPower() {
 const vo2Avg = Math.round(vo2.avg), vo2Np = Math.round(vo2.np), vo2If = vo2.intensity.toFixed(2);
 return (
  <Article
   meta={meta}
   lede={`Normalized power estimates the steady power that would have been about as hard on your body as the ride you actually did. Hard efforts cost far more than easy riding, so normalized power counts them for more and sits above average power whenever your power goes up and down. Intensity factor is normalized power divided by FTP: it says how hard a ride was relative to your threshold. On a ${Math.round(vo2.minutes)}-minute VO2max session for a rider with a ${FTP} W FTP, average power is ${vo2Avg} W, normalized power is ${vo2Np} W, and intensity factor is ${vo2If}.`}
   outline={[
    {id: 'how', label: 'How it works'},
    {id: 'gap', label: 'The gap'},
    {id: 'if', label: 'Intensity factor'},
    {id: 'limits', label: 'Limits'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Intensity and load of a session'},
    {to: '/tools/power-zones/', label: 'Your power zones'},
   ]}
   sources={[
    {label: 'Allen, H., Coggan, A. R. & McGregor, S. (2019). Training and Racing with a Power Meter (3rd ed.). VeloPress'},
    {label: 'Coggan, A. R. Normalized Power, Intensity Factor and Training Stress Score. TrainingPeaks',
     href: 'https://www.trainingpeaks.com/learn/articles/normalized-power-intensity-factor-training-stress/'},
    {label: 'Jobson, S. A., Passfield, L., Atkinson, G., Barton, G. & Scarf, P. (2009). The analysis and utilization of cycling training data. Sports Med 39(10), 833–844',
     href: 'https://doi.org/10.2165/11317840-000000000-00000'},
    {label: 'Passfield, L., Hopker, J. G., Jobson, S., Friel, D. & Zabala, M. (2017). Knowledge is power: Issues of measuring training and performance in cycling. J Sports Sci 35(14), 1426–1434',
     href: 'https://doi.org/10.1080/02640414.2016.1215504'},
    {label: 'Strava API reference: weighted_average_watts on the activity model', href: 'https://developers.strava.com/docs/reference/'},
   ]}
   methodology={<p>
    The normalized power method follows Allen, Coggan and McGregor’s book; the intensity factor definition and ranges come from Coggan’s
    TrainingPeaks article; the point that average power understates effort comes from a peer-reviewed review of cycling training data. The
    worked numbers apply the standard calculation (30-second rolling average, fourth power, average, fourth root) to SurgeIQ Lab’s own example
    workouts at a {FTP} W FTP, ridden exactly at target, so real rides of the same workouts will vary more. Strava’s description of weighted
    average power is from its API reference. Normalized Power, Intensity Factor and Training Stress Score are names TrainingPeaks marks as
    registered; this guide uses the plain terms. This guide is general information, not individual training advice.
   </p>}
  >
   <h2 id="how">Normalized power counts hard efforts for more than easy riding</h2>
   <p>
    Average power treats every second the same: a minute at 400 W and a minute coasting average out to 200 W. Your body doesn’t experience it
    that way. The cost of riding (breathing, lactate, the fuel your muscles burn) rises much faster than power does, so the minute at 400 W is
    far harder than two minutes at 200 W. Researchers reviewing cycling training data concluded that, because power varies so much, average
    power is “incommensurate with the cyclist’s physiological strain” (Jobson et al., 2009).
   </p>
   <p>Normalized power, devised by Andrew Coggan, corrects for this in four steps (Allen, Coggan &amp; McGregor, 2019):</p>
   <ol>
    <li>Smooth the power data with a 30-second rolling average, roughly how long your body takes to respond to a change in effort.</li>
    <li>Raise each smoothed value to the fourth power, which makes hard efforts count for much more than easy ones.</li>
    <li>Average those values.</li>
    <li>Take the fourth root, to get back to watts.</li>
   </ol>
   <p>
    The result is one number in watts that you can compare with a steady ride. Most bike computers, ride apps and analysis sites calculate it
    for you; the steps are here to show what the number means.
   </p>

   <h2 id="gap">The gap between normalized and average power shows how variable the ride was</h2>
   <p>
    On a steady ride, normalized and average power are almost the same. The more your power surges and drops, the further apart they get.
    Here are four of SurgeIQ Lab’s example workouts, ridden exactly at target by a rider with a {FTP} W FTP:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Workout</th><th scope="col">Length</th><th scope="col">Average power</th><th scope="col">Normalized power</th><th scope="col">NP ÷ average</th></tr></thead>
     <tbody>
      {rows.map(r => (
       <tr key={r.key}>
        <th scope="row">{r.name}</th>
        <td className="num">{Math.round(r.minutes)} min</td>
        <td className="num">{W(r.avg)}</td>
        <td className="num">{W(r.np)}</td>
        <td className="num">{r.variability.toFixed(2)}</td>
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <NormalizedPowerChart/>
   <p>
    The VO2max session has a lower average than the threshold session, yet a higher normalized power, because its short, hard intervals cost
    more than their share of the time suggests. Normalized power divided by average power is sometimes called the variability index. Real rides
    usually vary more than these idealised workouts, because coasting, traffic, climbs and group surges all widen the gap.
   </p>

   <h2 id="if">Intensity factor puts every ride on one scale: normalized power divided by FTP</h2>
   <p>
    Intensity factor (IF) is normalized power divided by your FTP. For the VO2max session, {vo2Np} W ÷ {FTP} W = {vo2If}. An IF of 1.0 means the
    ride was, by this measure, as hard as riding at threshold for the whole time; an hour-long all-out time trial comes out close to that.
   </p>
   <p>
    Because IF is relative to FTP, it lets you compare rides with each other and with other riders. Coggan’s published guide gives rough
    ranges: below 0.75 for recovery rides, 0.75–0.85 for endurance-paced rides, 0.95–1.05 for threshold intervals (counting only the work) and
    shorter road races. Treat these as rough: a steady zone 2 ride ridden exactly at target, like the {endurance.name} example, comes out at
    {' '}{endurance.intensity.toFixed(2)}, lower than that table suggests for an endurance ride.
   </p>
   <p>
    IF is also what turns a ride into a training load. Load is hours × IF² × 100, so an hour at FTP scores 100, and the
    {' '}{Math.round(vo2.minutes)}-minute VO2max session scores about {Math.round(vo2.load)}. The <Link to="/guides/training-load-fitness-fatigue/">training
    load guide</Link> explains how those daily scores add up to fitness and fatigue. Divide normalized power by average heart rate instead
    of FTP and you get <Link to="/guides/efficiency-factor/">Efficiency Factor</Link>, a check on aerobic fitness.
   </p>
   <p>
    <strong>In SurgeIQ Lab:</strong> {STRAVA_ENABLED
     ? 'for rides imported from Strava, the normalized power shown is the weighted average power Strava calculates, which Strava describes as similar to normalized power,'
     : 'for rides you upload as FIT files, the normalized power shown is the figure your bike computer saved in the file,'} and training load is calculated from it and your FTP. The <Link
    to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> estimates a planned session differently: its average
    intensity is the time-weighted average of the %FTP targets, and its load adds up hours × intensity² × 100 step by step. For steady sessions
    the two methods agree; for interval sessions the builder’s estimate is lower ({vo2.builderLoad} rather than {Math.round(vo2.load)} for the
    VO2max 5 × 3), because it doesn’t apply the fourth-power weighting.
   </p>

   <h2 id="limits">Normalized power is a model, with limits worth knowing</h2>
   <p>Normalized power is useful, but it’s an estimate built on assumptions:</p>
   <ul>
    <li>
     <strong>It depends on your FTP.</strong> IF and training load are only as good as the FTP behind them. If your FTP is set too low, every
     ride looks harder than it was. The <Link to="/guides/ftp-test/">FTP test guide</Link> covers getting a fair number.
    </li>
    <li>
     <strong>It hides the shape of a ride.</strong> One number can’t tell you whether a session was three long intervals or thirty short
     sprints. A review of power-meter data in cycling found that simple summary numbers “cannot reflect a session’s variable distribution of
     power output” (Passfield et al., 2017). Look at time in each <Link to="/tools/power-zones/">power zone</Link> or at the power trace as well. A <Link to="/guides/critical-power-w-prime/">W′ balance</Link> line is another way to see how hard efforts added up.
    </li>
    <li>
     <strong>It’s for looking back, not for pacing.</strong> Pace intervals by their target power. Chasing a normalized power number during a
     ride tends to encourage surging, which raises NP without making the training any better.
    </li>
    <li>
     <strong>Apps calculate it slightly differently.</strong> Strava’s weighted average power, and similar figures from other platforms,
     follow the same idea with their own details, so the same ride can show a few watts’ difference between apps. Compare rides within one app.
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
    {to: '/guides/training-load-fitness-fatigue/', label: 'Training load, fitness and fatigue', why: 'How each ride’s load adds up.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'A planned session’s intensity and load.', event: 'guide_to_tool'},
    {to: '/guides/ftp-test/', label: 'How to test your FTP', why: 'The number intensity factor depends on.'},
   ]}/>
  </Article>
 );
}
