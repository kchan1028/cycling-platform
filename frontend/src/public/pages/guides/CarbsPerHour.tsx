import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {
 EATEN_PER_HOUR, EFFORTS, RIDE, TARGETS, WORKED_TARGETS, bottleGrams, burned, carbTarget, eaten,
} from '../../carbsPerHour';

const meta = pageMeta('/guides/carbs-per-hour-cycling/');
const g = (n: number) => n.toLocaleString('en-US');
const hoursLabel = (minutes: number) => `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;

function BurnChart() {
 const b = burned();
 const bars = [
  {label: `Burned on the ride (estimate)`, grams: b.grams, color: '#ffb84d'},
  ...EATEN_PER_HOUR.map(perHour => ({label: `Eaten at ${perHour} g an hour`, grams: eaten(perHour), color: '#9cff78'})),
 ];
 const W = 420, left = 12, right = 80, barH = 24, rowH = 70, top = 18;
 const H = top + bars.length * rowH + 4;
 const x = (grams: number) => left + (grams / b.grams) * (W - left - right);
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`On a ${RIDE.hours}-hour ride you burn about ${b.grams} g of carbohydrate. Eating ${EATEN_PER_HOUR.join(' to ')} g an hour covers ${eaten(EATEN_PER_HOUR[0])} to ${eaten(EATEN_PER_HOUR[1])} g; stored glycogen covers the rest.`}>
    {bars.map((bar, i) => {
     const y = top + i * rowH;
     return (
      <g key={bar.label}>
       <text x={left} y={y + 14} fontSize={18} fill="#c7cedb">{bar.label}</text>
       <rect x={left} y={y + 24} width={x(bar.grams) - left} height={barH} rx={4} fill={bar.color}/>
       {i > 0 && <rect x={x(bar.grams)} y={y + 24} width={x(b.grams) - x(bar.grams)} height={barH} rx={4}
        fill="none" stroke="#8ecbff" strokeDasharray="4 3"/>}
       <text x={x(b.grams) + 8} y={y + 42} fontSize={18} fontWeight={700} fill="#c7cedb">{g(bar.grams)} g</text>
      </g>
     );
    })}
   </svg>
   <figcaption>
    A {RIDE.hours}-hour ride at {RIDE.avgPower} W average power: about {b.grams} g of carbohydrate burned. Eating
    {' '}{EATEN_PER_HOUR.join('–')} g an hour covers {eaten(EATEN_PER_HOUR[0])}–{eaten(EATEN_PER_HOUR[1])} g; the dashed gap comes
    from glycogen stored in your muscles and liver.
   </figcaption>
   <details className="chart-table">
    <summary>Chart data</summary>
    <table>
     <thead><tr><th scope="col">Bar</th><th scope="col">Carbohydrate (g)</th><th scope="col">From stored glycogen (g)</th></tr></thead>
     <tbody>
      {bars.map((bar, i) => <tr key={bar.label}><td>{bar.label}</td><td>{bar.grams}</td><td>{i ? b.grams - bar.grams : '—'}</td></tr>)}
     </tbody>
    </table>
   </details>
  </figure>
 );
}

export default function CarbsPerHour() {
 const b = burned();
 return (
  <Article
   meta={meta}
   lede={<>For rides under about an hour, you need little or no carbohydrate. For rides of one to two and a half hours, aim for 30 to 60
    grams an hour, and for longer or harder rides, 60 to 90 grams an hour. Start in the first half hour and eat little and often. Above
    about 60 grams an hour you need a mix of glucose and fructose and a gut you’ve trained to take it.</>}
   outline={[
    {id: 'how-much', label: 'How much you need'},
    {id: 'ceiling', label: 'Why 60 and 90 g are the limits'},
    {id: 'burn', label: 'Why you still fall short'},
    {id: 'practice', label: 'How to make it work'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build a long ride'},
   ]}
   sources={[
    {label: 'Thomas DT, Erdman KA, Burke LM. American College of Sports Medicine Joint Position Statement. Nutrition and Athletic Performance. Med Sci Sports Exerc. 2016;48(3):543–568',
     href: 'https://doi.org/10.1249/MSS.0000000000000852', note: 'carbohydrate during exercise by duration; a dietitian for a personal plan'},
    {label: 'Jeukendrup A. A step towards personalized sports nutrition: carbohydrate intake during exercise. Sports Med. 2014;44(Suppl 1):S25–S33',
     href: 'https://doi.org/10.1007/s40279-014-0148-z', note: 'the 60 g and 90 g an hour ceilings, and glucose plus fructose above 60 g'},
    {label: 'Jeukendrup AE. Training the gut for athletes. Sports Med. 2017;47(Suppl 1):101–110',
     href: 'https://doi.org/10.1007/s40279-017-0690-6', note: 'the gut adapts to regular carbohydrate'},
    {label: 'Ettema G, Lorås HW. Efficiency in cycling: a review. Eur J Appl Physiol. 2009;106(1):1–14',
     href: 'https://doi.org/10.1007/s00421-009-1008-7', note: 'how cycling efficiency is measured'},
   ]}
   methodology={<p>
    The amounts come from the ACSM, Academy of Nutrition and Dietetics and Dietitians of Canada joint position statement and Jeukendrup’s
    2014 review of carbohydrate during exercise, which sets out the 60 g and 90 g ceilings and the need for more than one kind of sugar
    above 60 g. Jeukendrup’s 2017 review is the source for the gut-training section. For the worked burn, the guide uses SurgeIQ Lab’s own
    estimate: work in kJ divided by a gross efficiency of 23.5% gives energy spent, and the carbohydrate share rises with normalized power
    against FTP, from about 45% at 50% of FTP to about 95% at FTP. That share curve is a working estimate built from typical fuel-use
    curves, not a measurement, and riders differ; Ettema and Lorås review how cycling efficiency is measured. The targets are shown as the
    app sets them. Food amounts are examples, and labels differ. Higher intakes, such as 120 g an hour, have been studied in elite athletes
    but aren’t consensus advice, so the guide stops at 90 g.
   </p>}
  >
   <h2 id="how-much">How much you need depends on how long and how hard you ride</h2>
   <p>The sports-nutrition consensus sets carbohydrate during exercise by duration (Thomas, Erdman and Burke, 2016; Jeukendrup, 2014):</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Ride</th><th scope="col">Carbohydrate</th></tr></thead>
     <tbody>
      <tr><td>Under about 1 hour</td><td>None needed. On a hard hour, a small amount or a sports-drink mouth rinse may help.</td></tr>
      <tr><td>1 to 2.5 hours</td><td className="nowrap">30–60 g an hour</td></tr>
      <tr><td>Over 2.5 hours, or long and hard</td><td className="nowrap">60–90 g an hour</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    Effort matters as well as time. On an easy ride your muscles burn less carbohydrate, so the lower end of each range is enough. A hard
    group ride or a race pushes you toward the top.
   </p>
   <p>SurgeIQ Lab turns this into a target for each planned ride of an hour or more, in grams an hour and in total (rounded to 5 g):</p>
   <div className="table-scroll">
    <table>
     <caption>Carbohydrate targets in grams an hour</caption>
     <thead><tr><th scope="col">Planned ride</th>{EFFORTS.map(e => <th scope="col" key={e}>{e[0].toUpperCase() + e.slice(1)}</th>)}</tr></thead>
     <tbody>
      <tr><td>Under 1 hour</td>{EFFORTS.map(e => <td key={e}>none</td>)}</tr>
      {TARGETS.map((t, i) => (
       <tr key={t.fromMinutes}>
        <td className="nowrap">{TARGETS[i + 1] ? `${t.fromMinutes / 60} to ${TARGETS[i + 1].fromMinutes / 60} hours` : `${t.fromMinutes / 60} hours or more`}</td>
        {EFFORTS.map(e => <td key={e} className="nowrap">{t.perHour[e]} g</td>)}
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <ul>
    {WORKED_TARGETS.map(({minutes, effort}) => {
     const target = carbTarget(minutes, effort)!;
     return <li key={minutes}>{hoursLabel(minutes)} {effort}: {target.perHour} g an hour, {target.total} g in all</li>;
    })}
   </ul>
   <p>
    The guidance doesn’t scale with body weight or fitness (Jeukendrup, 2014). A lighter rider and a heavier one take in about the same
    grams an hour, because the limit is how fast the gut can absorb sugar, not body size.
   </p>

   <h2 id="ceiling">Your gut sets the ceiling: about 60 g an hour from one sugar, 90 g with glucose and fructose</h2>
   <p>
    Glucose, and the glucose chains in maltodextrin, cross the gut wall through one transporter, and that route tops out at about 60 g an
    hour. Eat more glucose than that and the extra sits in your gut instead of reaching your muscles, which is where bloating and cramps
    come from.
   </p>
   <p>
    Fructose uses a different transporter. Mixing the two lets you absorb about 90 g an hour (Jeukendrup, 2014). Many drink mixes and gels
    list both on the label, often in a ratio of about 2 parts glucose or maltodextrin to 1 part fructose. Plain sugar (sucrose) is half
    glucose and half fructose, so ordinary food can get there too.
   </p>
   <p>So 60 g an hour is easy to reach with almost anything. Above that, what you eat matters as much as how much.</p>

   <h2 id="burn">On a hard ride you burn more than you can eat, so fuel slows the drain</h2>
   <p>Take a {RIDE.hours}-hour ride at {RIDE.avgPower} W average power and {RIDE.normalizedPower} W <Link to="/guides/normalized-power/">normalized
    power</Link>, for a rider with an FTP of {RIDE.ftp} W:</p>
   <ul>
    <li>Work done: {RIDE.avgPower} W × {g(RIDE.hours * 3600)} s = {g(b.workKj)} kJ.</li>
    <li>Energy spent: the body turns only about a quarter of its energy into work at the pedals, so about {g(b.kcal)} kcal.</li>
    <li>At this effort (normalized power {Math.round(b.intensity * 100)}% of FTP), about two-thirds of that comes from carbohydrate:
     roughly {b.grams} g, or about {b.perHour} g an hour.</li>
   </ul>
   <p>
    Even at {EATEN_PER_HOUR[1]} g an hour, you would eat {eaten(EATEN_PER_HOUR[1])} g. At {EATEN_PER_HOUR[0]} g an hour,
    {' '}{eaten(EATEN_PER_HOUR[0])} g. The rest comes from the glycogen stored in your muscles and liver, which is why the last hour of a
    long ride feels different from the first. Fueling during the ride slows that drain and keeps more in reserve for the end. It doesn’t
    replace everything you burn.
   </p>
   <BurnChart/>
   <p>
    This is also why the same ride can look different depending on what you ate. A falling power-to-heart-rate ratio
    (see <Link to="/guides/aerobic-decoupling/">aerobic decoupling</Link>) and lower power after a lot of work
    (see <Link to="/guides/cycling-durability/">durability</Link>) both have several causes, and under-fueling is one of them.
   </p>

   <h2 id="practice">Start early, eat little and often, and practise in training</h2>
   <p>
    The gut adapts to what you give it. A high-carbohydrate diet increases the transporters that absorb sugar, and regular practice makes a
    full stomach easier to ride with and stomach trouble less likely (Jeukendrup, 2017). So the time to find out whether you can take 80 g
    an hour is on a long training ride, not on race day.
   </p>
   <ol>
    <li>Start within the first 30 minutes, before you feel hungry.</li>
    <li>Split the hour into two or three feeds, for example every 20 minutes.</li>
    <li>Work out grams from the label. A 500 ml bottle mixed at 6% carbohydrate holds {bottleGrams()} g. Gels and bars vary; check each one.</li>
    <li>Build up over several weeks: if 40 g an hour is comfortable, try 60, then 75, then 90 on your longest rides.</li>
    <li>Drink with it. Very concentrated carbohydrate on its own can sit heavily.</li>
   </ol>
   <p>
    A worked hour at 75 g: one 500 ml bottle at 6% ({bottleGrams()} g), plus a gel (check the label; say 25 g), plus half a bar (say 20 g).
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Planned rides of an hour or more show a carbohydrate target in grams an hour and in total, and the
    target also appears in the calendar feed. After the ride you can log what you ate; the ride page compares it with the planned target, when the
    ride completed a planned workout, and with an estimate of what you burned, made only from measured power. The Fueling card looks for a pattern between carbohydrate an hour and
    late-ride fade across your rides of 90 minutes or more, and says plainly that a pattern isn’t cause and effect. That is part of
    SurgeIQ Lab <Link to="/accounts/">accounts</Link>; that page says what’s available.
   </p>
   <p className="small">
    This is general sports-nutrition guidance, not a personal plan. If you have diabetes, a digestive condition, or a history of disordered
    eating, or you get regular stomach trouble on rides, see a doctor or a registered sports dietitian before changing how you fuel.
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
    {to: '/guides/cycling-durability/', label: 'Durability', why: 'How much power you keep after hours of riding.'},
    {to: '/guides/aerobic-decoupling/', label: 'Aerobic decoupling', why: 'How much your power per heartbeat fades over a long ride.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Plan a long ride and download it as a FIT file.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
