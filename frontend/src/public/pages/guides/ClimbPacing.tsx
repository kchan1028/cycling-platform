import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {formatClock} from '../../climb';
import {pageMeta} from '../../site';
import {AVERAGE_W, MIXED, RIDER, fastStart, mixedClimb, pctFtp} from '../../climbPacing';

const meta = pageMeta('/guides/pacing-a-climb/');
const STEPS = [5, 10, 15];

// Time saved on the mixed climb by pushing harder on the steep half. HTML bars.
function SavingChart() {
 const rows = STEPS.map(p => ({pct: p, ...mixedClimb(p)}));
 const max = Math.max(...rows.map(r => r.saved));
 return (
  <figure>
   <div role="img" aria-label={`Time saved versus even pacing: ${rows.map(r => `${r.pct}% harder on the steep half saves ${Math.round(r.saved)} seconds`).join('; ')}.`}>
    {rows.map(r => (
     <div key={r.pct} style={{display: 'grid', gridTemplateColumns: '48px 1fr', alignItems: 'center', gap: 10, marginBottom: 10}}>
      <span style={{color: '#c7cedb', fontSize: '.86rem', fontWeight: 700}}>+{r.pct}%</span>
      <div style={{position: 'relative', height: 26}}>
       <div style={{width: `${r.saved / max * 100}%`, minWidth: 64, height: '100%', borderRadius: 6, background: '#9cff78'}}/>
       <span className="num" style={{position: 'absolute', left: 8, top: 4, color: '#0c1017', fontWeight: 800, fontSize: '.82rem'}}>−{Math.round(r.saved)} s</span>
      </div>
     </div>
    ))}
   </div>
   <figcaption>
    Time saved by riding 5%, 10% or 15% harder on the steep half, against even pacing, on {MIXED[0].km} km at {MIXED[0].gradient}% then {MIXED[1].km} km at {MIXED[1].gradient}%, with the same
    {' '}{AVERAGE_W} W average in every case ({RIDER.kg} kg rider, {RIDER.bikeKg} kg bike). Calculated with the climb calculator’s model.
   </figcaption>
  </figure>
 );
}

export default function ClimbPacing() {
 const m10 = mixedClimb(10), m15 = mixedClimb(15);
 const f20 = fastStart(20);
 const [shallow10, steep10] = m10.varied.watts;
 return (
  <Article
   meta={meta}
   lede={<>Pace a long climb by power, not speed: pick a power you can hold for the whole climb, hold it steadily from the bottom, and save
    anything extra for the last few minutes. On a climb with changing gradient, push slightly harder on the steep sections and ease a
    little on the flatter ones; the climb calculator’s model shows that saves time at the same average power. The most common mistake is
    starting too hard, and its real cost is the fatigue it causes, not the seconds.</>}
   outline={[
    {id: 'target', label: 'Choosing a target power'},
    {id: 'steady', label: 'Even power on steady climbs'},
    {id: 'varied', label: 'Varying with the gradient'},
    {id: 'start', label: 'Starting too hard'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/climb-calculator/', label: 'Climb calculator'},
    {to: '/tools/power-zones/', label: 'Your zones in watts'},
   ]}
   sources={[
    {label: 'Swain, D. P. (1997). A model for optimizing cycling performance by varying power on hills and in wind. Medicine & Science in Sports & Exercise, 29(8), 1104–1108',
     note: 'time saved by raising power where the rider is slowest'},
    {label: 'Atkinson, G., Peacock, O., St Clair Gibson, A. & Tucker, R. (2007). Distribution of power output during cycling: impact and mechanisms. Sports Medicine, 37(8), 647–667',
     note: 'even pacing in stable conditions, and varying power with gradient and wind'},
    {label: 'Martin, J. C., et al. (1998). Validation of a mathematical model for road cycling power. Journal of Applied Biomechanics, 14, 276–291',
     note: 'the power model behind the climb calculator and the numbers on this page'},
   ]}
   methodology={<p>
    All times come from the same model as the <Link to="/tools/climb-calculator/">climb calculator</Link>, for a {RIDER.kg} kg rider on an
    {' '}{RIDER.bikeKg} kg bike, with no wind and steady power within each section. Every comparison uses the same time-weighted average
    power, so only the distribution of effort changes. The model does not include fatigue, so it shows the physics of pacing but not the cost of
    going too hard early. This is general information, not a plan for any individual rider; hard climbing efforts are demanding, so check with a
    doctor if you have a heart condition or other health concern.
   </p>}
  >
   <h2 id="target">Choose a target power you can hold for the whole climb</h2>
   <p>
    The longer the climb, the lower the share of FTP you can hold. FTP is roughly what you can sustain for about an hour, so a 15-minute
    climb can go above it and a 90-minute climb has to stay well below. As a starting point:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Climb length</th><th>Common target</th><th>At a {RIDER.ftp} W FTP</th></tr></thead>
     <tbody>
      <tr><td>Up to about 20 min</td><td>Around threshold (90–105% FTP)</td><td className="num">{Math.round(RIDER.ftp * .9)}–{Math.round(RIDER.ftp * 1.05)} W</td></tr>
      <tr><td>30–60 min</td><td>High tempo to low threshold (85–95%)</td><td className="num">{Math.round(RIDER.ftp * .85)}–{Math.round(RIDER.ftp * .95)} W</td></tr>
      <tr><td>Longer, or several in a ride</td><td>Tempo or endurance (65–85%)</td><td className="num">{Math.round(RIDER.ftp * .65)}–{Math.round(RIDER.ftp * .85)} W</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    These are starting points that depend on an accurate FTP; see <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link>. The
    <Link to="/tools/climb-calculator/" data-track="guide_to_tool"> climb calculator</Link> tells you how long a climb will take at a given
    power, which tells you which row you are in. Without a power meter, use perceived effort or
    <Link to="/guides/heart-rate-zones/"> heart rate</Link>, remembering that heart rate lags for the first few minutes.
   </p>

   <h2 id="steady">On a steady gradient, even power is the fastest way up</h2>
   <p>
    When the gradient and wind don’t change, the research consensus is that an even distribution of power is close to optimal for efforts
    longer than a few minutes (Atkinson and colleagues’ review). The physics agrees: on a uniform climb, speeding up and slowing down at the same
    average power always costs a little time. Pace by power rather than speed, because speed swings with every small change in gradient, while
    power tells you what your legs are actually doing.
   </p>

   <h2 id="varied">When the gradient changes, push slightly harder on the steep parts</h2>
   <p>
    You lose the most time where you are slowest, so extra power buys more on the steep sections than on the shallow ones. David Swain’s model
    showed the same for hills and wind on time trials. On a climb of {MIXED[0].km} km at {MIXED[0].gradient}% followed by {MIXED[1].km} km at
    {' '}{MIXED[1].gradient}%, even pacing at {AVERAGE_W} W takes {formatClock(m10.even.seconds)}. Riding {Math.round(steep10)} W on the steep half
    and {Math.round(shallow10)} W on the shallow half, the same {AVERAGE_W} W average, takes {formatClock(m10.varied.seconds)}: about
    {' '}{Math.round(m10.saved)} seconds faster.
   </p>
   <SavingChart/>
   <p>
    The gains grow with the variation, but so does the cost. At +15% the steep half is {Math.round(m15.varied.watts[1])} W,
    {' '}{pctFtp(m15.varied.watts[1])}% of this rider’s FTP for more than 20 minutes. That may not be sustainable, and the model can’t tell you
    when it stops being. Small adjustments, a few percent either way, capture much of the benefit with little risk.
   </p>

   <h2 id="start">Starting too hard costs more in fatigue than in seconds</h2>
   <p>
    The first minutes of a climb feel easy, which is exactly why riders overdo them. On an 8 km climb at 7%, riding the first third
    20% harder, at {Math.round(f20.fast.watts[0])} W ({pctFtp(f20.fast.watts[0])}% of FTP), and then easing to {Math.round(f20.fast.watts[1])} W to
    keep the same average costs only about {Math.round(f20.lost)} seconds in the model. The real cost isn’t in the physics: riding well above
    threshold early builds fatigue that often forces a much bigger slowdown later, which the model doesn’t capture. Above <Link
    to="/guides/critical-power-w-prime/">critical power</Link>, close to FTP, every second draws on a limited reserve that refills only slowly.
   </p>
   <p>
    So start at or slightly below your target, settle in for the first few minutes, and only lift the pace once the top is close enough that
    you know you can hold it. On a long climb in a group, let others go if their pace is above your target; you will often see them again.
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
    {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'How long a climb takes at your power.', event: 'guide_to_tool'},
    {to: '/guides/watts-per-kilogram/', label: 'Watts per kilogram', why: 'Why power-to-weight decides climbs.'},
    {to: '/guides/sweet-spot-training/', label: 'Sweet spot training', why: 'Long steady efforts that build climbing fitness.'},
    {to: '/guides/gearing-for-climbs/', label: 'Gearing for climbs', why: 'Gears low enough to hold your cadence on the steepest climb.'},
   ]}/>
  </Article>
 );
}
