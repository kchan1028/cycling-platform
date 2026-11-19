import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';
import {CRANK_M, EXAMPLE_WATTS, cadenceSession, forceTable} from '../../cadence';

const meta = pageMeta('/guides/cycling-cadence/');
const range = (c: {low: number; high: number} | null) => c ? `${c.low}–${c.high} rpm` : '';
const firstCadence = (key: string) => {
 for (const item of EXAMPLES[key].structure.steps) {
  for (const s of item.kind === 'repeat' ? item.steps : [item]) if (s.cadence) return s.cadence;
 }
 return null;
};

// Average pedal force for the same power at four cadences. HTML bars so
// labels stay readable on phones.
function ForceChart() {
 const rows = forceTable();
 const max = Math.max(...rows.map(r => r.force));
 return (
  <figure>
   <div role="img" aria-label={`Average pedal force at ${EXAMPLE_WATTS} W: ${rows.map(r => `${r.rpm} rpm, ${Math.round(r.force)} N`).join('; ')}.`}>
    {rows.map(r => (
     <div key={r.rpm} style={{display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', gap: 10, marginBottom: 10}}>
      <span className="num" style={{color: '#c7cedb', fontWeight: 700, fontSize: '.9rem'}}>{r.rpm} rpm</span>
      <div style={{position: 'relative', height: 26}}>
       <div style={{width: `${r.force / max * 100}%`, height: '100%', borderRadius: 6, background: '#ff9f5a'}}/>
       <span className="num" style={{position: 'absolute', left: 8, top: 4, color: '#0c1017', fontWeight: 800, fontSize: '.82rem'}}>{Math.round(r.force)} N</span>
      </div>
     </div>
    ))}
   </div>
   <figcaption>
    Average force on the pedals to hold {EXAMPLE_WATTS} W with {CRANK_M * 1000} mm cranks. The same power at 60 rpm needs half as much force
    again as at 90 rpm. Calculated from power = torque × pedalling speed.
   </figcaption>
  </figure>
 );
}

export default function Cadence() {
 const rows = forceTable();
 const at = (rpm: number) => rows.find(r => r.rpm === rpm)!;
 return (
  <Article
   meta={meta}
   lede={<>Cadence is how many times your pedals go round each minute (rpm). Power is force times pedalling speed, so the same watts can come
    from pushing hard at a low cadence or lightly at a high one. There is no single best cadence: research finds the most efficient one
    depends on what you measure and rises as you ride harder, and most trained riders settle near the cadence they choose naturally. In
    structured workouts, cadence is a secondary target for drills; power or effort still sets how hard the session is.</>}
   outline={[
    {id: 'force', label: 'Cadence and force'},
    {id: 'best', label: 'Is there a best cadence?'},
    {id: 'targets', label: 'Cadence targets in workouts'},
    {id: 'change', label: 'Changing your cadence'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[{to: '/tools/workout-builder/', label: 'Build a cadence workout'}, {to: '/tools/gear-calculator/', label: 'Gear and cadence speeds'}]}
   sources={[
    {label: 'Ansley, L. & Cangley, P. (2009). Determinants of “optimal” cadence during cycling. European Journal of Sport Science, 9(2), 61–85',
     href: 'https://doi.org/10.1080/17461390802684325', note: 'why “optimal” cadence depends on what is measured and on power output'},
   ]}
   methodology={<p>
    The force figures are physics, not measurements: average crank torque is power divided by angular velocity, and average pedal force is
    torque divided by crank length. Real pedal force varies around each revolution and peaks well above the average. The example workouts are
    general examples, not a plan for any individual rider. If you have knee or joint pain, check with a doctor or physiotherapist before doing
    low-cadence work.
   </p>}
  >
   <h2 id="force">Cadence and force are two ways of making the same power</h2>
   <p>
    Power is torque on the cranks times how fast they turn. Hold {EXAMPLE_WATTS} W at {at(90).rpm} rpm and the average torque is
    {' '}{at(90).torque.toFixed(1)} N·m; at {at(60).rpm} rpm it is {at(60).torque.toFixed(1)} N·m. With {CRANK_M * 1000} mm cranks that is an
    average pedal force of about {Math.round(at(90).force)} N against {Math.round(at(60).force)} N for the same watts.
   </p>
   <ForceChart/>
   <p>
    That is the trade every rider makes, usually without thinking about it. A lower cadence asks more of your muscles on each stroke; a higher
    cadence asks your heart, lungs and coordination to keep the legs turning faster. Gears let you choose where on that trade you ride. On a smart trainer in ERG mode the power is fixed, so cadence changes only the force;
    see <Link to="/guides/erg-vs-slope-mode/">ERG vs slope mode</Link>.
   </p>

   <h2 id="best">There is no single best cadence; it depends on what you measure and how hard you ride</h2>
   <p>
    Ansley and Cangley’s review of the research explains why studies disagree. “Optimal” has been defined in different ways: lowest energy
    cost, lowest muscle stress, or lowest perceived effort, and each gives a different answer. In many studies the cadence with the lowest
    energy cost is lower than the one riders choose for themselves, while the cadence that feels easiest or spares the muscles is higher.
    The optimum rises with power output, which is part of why riders spin faster in hard efforts and sprints than on easy rides.
   </p>
   <p>
    In practice, terrain decides a lot. Steep climbs pull cadence down because the gears run out (see <Link to="/guides/gearing-for-climbs/">gearing for climbs</Link>); fast group riding and sprints push it up.
    A cadence you choose freely, for the power you are riding at, is a reasonable place to start. Trying to hold one fixed number for every
    ride works against how the body actually behaves.
   </p>

   <h2 id="targets">In a workout, cadence is a secondary target; power or effort sets the intensity</h2>
   <p>
    A cadence target on its own says nothing about how hard to ride. It earns its place when the pedalling is the point of the step: a
    high-cadence drill to practise smooth pedalling, a low-cadence effort to ride against more force, or a sprint where you want the gear
    chosen so the legs can spin up. SurgeIQ Lab steps can carry a cadence range alongside a power target, so the drill stays at the
    intended effort. The site’s own examples do this:
   </p>
   <ul>
    <li>Recovery spin: {range(firstCadence('recovery'))}, keeping the legs turning without effort.</li>
    <li>30/30s: {range(firstCadence('sprints'))} on the hard efforts.</li>
    <li>Crit surges: {range(firstCadence('critSurges'))} on each corner exit.</li>
   </ul>
   <p>Here is a session built around cadence, with power held in check on every step:</p>
   <WorkoutFigure structure={cadenceSession()} caption="Cadence session: 4 × 1 min at 105–115 rpm at an easy 60–70% FTP, then 3 × 5 min at 60–70 rpm at 80–88% FTP. Power stays moderate so cadence, not effort, is what changes."/>
   <p>
    <Link to="/guides/read-a-structured-workout/">Reading a structured workout</Link> shows how cadence appears in workout notation,
    and <Link to="/guides/garmin-workout-targets/">targets in Garmin workouts</Link> shows how a cadence range behaves on a bike computer.
   </p>

   <h2 id="change">If you want to change your cadence, do it gradually and in drills</h2>
   <p>
    Your natural cadence reflects your fitness, muscles and riding history, and it shifts as those change. If you want to ride at a
    different cadence, practise it in short drills like the ones above rather than forcing it on every ride, and judge the result by how
    the ride feels and what your power does over weeks. Low-cadence work puts more load on the knees with each stroke: keep it seated,
    smooth and moderate, and stop if anything hurts. You will need a cadence sensor, or a power meter or smart trainer that reports cadence,
    to see the number at all.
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
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Add a cadence range to any step and export it as a FIT file.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'The sessions cadence drills sit inside.'},
    {to: '/guides/read-a-structured-workout/', label: 'Reading a structured workout', why: 'Cadence in workout notation.'},
   ]}/>
  </Article>
 );
}
