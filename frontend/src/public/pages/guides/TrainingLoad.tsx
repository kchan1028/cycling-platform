import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import LoadChart from '../../LoadChart';
import {LoadStepChart} from '../../LoadStepChart';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';
import {SESSION_KEYS, STEP, blockWeeks, gapClosed, sessionLoad, stepResponse} from '../../trainingLoad';

const meta = pageMeta('/guides/training-load-fitness-fatigue/');
const one = (v: number) => v.toFixed(0);
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`;

export default function TrainingLoad() {
 const step = stepResponse();
 const wk1 = step[6], wk6 = step[41];
 const weeks = blockWeeks();
 const [w1, , w3, w4] = weeks;
 const w11 = weeks[10], w12 = weeks[11];

 return (
  <Article
   meta={meta}
   lede={<>Training load scores each ride from its duration and intensity: an hour at FTP scores 100. Fitness is your average daily load over
    roughly the last 42 days, fatigue the same average over the last 7, and form is fitness minus fatigue. Because fatigue reacts within days and
    fitness over weeks, form goes negative while you build and turns positive after easier days. Read the trend to plan hard and easy weeks;
    these are estimates of training done, not measurements of your body.</>}
   outline={[
    {id: 'load', label: 'Training load'},
    {id: 'fitness', label: 'Fitness and fatigue'},
    {id: 'form', label: 'Form'},
    {id: 'use', label: 'Using the numbers'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/training-load-planner/', label: 'Training load planner'},
    {to: '/tools/workout-builder/', label: 'Estimate a workout’s load'},
    {to: '/tools/power-zones/', label: 'Power zone calculator'},
   ]}
   sources={[
    {label: 'TrainingPeaks: What is the Performance Management Chart?', href: 'https://www.trainingpeaks.com/learn/articles/what-is-the-performance-management-chart/',
     note: 'fitness as a 42-day and fatigue as a 7-day average of daily training stress, and form as their difference'},
    {label: 'Banister, E. W., Calvert, T. W., Savage, M. V. & Bach, T. (1975). A systems model of training for athletic performance. Australian Journal of Sports Medicine, 7, 57–61',
     note: 'the fitness–fatigue model these charts descend from'},
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'power-based training stress and the performance manager approach'},
   ]}
   methodology={<p>
    Every number on this page comes from SurgeIQ Lab’s own calculations: session load is hours × intensity² × 100 from each step’s %FTP
    target, the same estimate as the <Link to="/tools/workout-builder/">workout builder</Link>, and fitness and fatigue are 42- and 7-day
    exponentially weighted averages of daily load, as in the app. The 12-week block is an illustrative example, not a real athlete’s data.
    Other platforms may use different constants or count form from the previous day’s values, so their numbers won’t match exactly. This is
    general information, not individual training or medical advice.
   </p>}
  >
   <h2 id="load">Training load turns each session into one number from its duration and intensity</h2>
   <p>
    The load of a ride is its duration in hours, times its intensity squared, times 100, where intensity is power as a fraction of FTP. An
    hour at FTP scores 100. Squaring the intensity means harder riding counts for much more than easy riding of the same length: an hour at
    70% of FTP scores 49, not 70.
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Example session</th><th>What it is</th><th>Est. load</th></tr></thead>
     <tbody>
      {SESSION_KEYS.map(k => (
       <tr key={k}><td>{EXAMPLES[k].name}</td><td>{EXAMPLES[k].summary}</td><td className="num">{sessionLoad(k)}</td></tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    Training Stress Score (TSS), used by TrainingPeaks and others, is built the same way. For a ride you’ve done, intensity comes from
    {' '}<Link to="/guides/normalized-power/">normalized power</Link>, which counts hard efforts for more than average power does. Load depends on your FTP: if your FTP is set too low,
    every ride looks harder than it was. <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link> covers how to keep it current. Rides
    without power need another estimate, from heart rate or perceived effort, and those are less precise.
   </p>

   <h2 id="fitness">Fitness and fatigue are the same daily loads averaged over 42 days and 7 days</h2>
   <p>
    Fitness and fatigue aren’t separate measurements. Both are running averages of your daily load, weighted so that recent days count more.
    Fitness uses a 42-day window, so it changes slowly; fatigue uses a 7-day window, so it follows what you did this week. The idea goes back
    to Eric Banister’s fitness–fatigue model from the 1970s, which treats each workout as adding both a lasting fitness effect and a
    short-lived fatigue effect.
   </p>
   <p>
    The difference in speed is the whole point. Take a rider who has averaged a daily load of {STEP.from} and steps up to {STEP.to}. After
    one week, fatigue has covered {Math.round(gapClosed(wk1.fatigue) * 100)}% of the change ({one(wk1.fatigue)}) while fitness has covered
    only {Math.round(gapClosed(wk1.fitness) * 100)}% ({one(wk1.fitness)}). It takes about six weeks for fitness to cover
    {' '}{Math.round(gapClosed(wk6.fitness) * 100)}% ({one(wk6.fitness)}).
   </p>
   <LoadStepChart/>

   <h2 id="form">Form is fitness minus fatigue: negative while you build, positive when you rest</h2>
   <p>
    Form, sometimes called freshness or training stress balance, is fitness minus fatigue. Below zero, you are carrying more recent training
    than your fitness is used to. That is normal in a hard week. Above zero, you have backed off and fatigue has fallen faster than fitness.
   </p>
   <p>
    The chart below runs an example 12-week block through the same model: three building weeks, then an easy week, repeated three times. In
    week 1 the rider’s fitness ends at {one(w1.fitness)}; by week 11 it is {one(w11.fitness)}. Form drops to {signed(w3.form)} at the end of the
    third hard week and comes back to {signed(w4.form)} after the first easy week. In the final easy week it reaches {signed(w12.form)}, the
    pattern a taper before an event aims for.
   </p>
   <LoadChart/>
   <p>
    Notice that fitness dips a little in each easy week. That is expected: less training means a lower 42-day average. The easy week is where
    fatigue clears, not where fitness is lost. After a longer break the line falls much faster than your body does;{' '}
    <Link to="/guides/time-off-cycling/">time off the bike</Link> compares the two.
   </p>

   <h2 id="use">Use the trend to pace your training, not as a score to push up</h2>
   <ul>
    <li>
     Build gradually. Fitness rises because load rises, but fatigue rises faster, so steep jumps in weekly load drive form down quickly.
    </li>
    <li>
     Plan easier weeks. Regular lighter weeks let fatigue fall and form recover, as in the example block.
     See <Link to="/guides/recovery-in-training-plans/">recovery in training plans</Link>.
    </li>
    <li>
     Taper before events. Cutting volume for the last week or so while keeping some intensity lets fatigue fall faster than fitness, so form
     turns positive when it matters. <Link to="/guides/season-periodization/">Planning a season</Link> covers how long to taper and what to cut.
    </li>
    <li>
     Trust how you feel. The model only sees the training it is given. It doesn’t know about poor sleep, heat, illness or work stress. If
     the numbers say fresh and you feel flat, believe your body. <Link to="/guides/rpe-cycling/">Rating each ride from 1 to 10</Link> gives
     you a record of it.
    </li>
   </ul>
   <p>
    The <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> estimates the load of any structured session for
    free, so you can see what a planned week adds up to. Tracking your own fitness, fatigue and form over time is part
    of <Link to="/accounts/">SurgeIQ Lab accounts</Link>; that page says what’s available.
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
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'See the estimated load of any session.', event: 'guide_to_tool'},
    {to: '/guides/recovery-in-training-plans/', label: 'Recovery in training plans', why: 'How easy days and weeks fit around the load.'},
    {to: '/guides/sweet-spot-training/', label: 'Sweet spot training', why: 'A lot of load in a short session, and its limits.'},
   ]}/>
  </Article>
 );
}
