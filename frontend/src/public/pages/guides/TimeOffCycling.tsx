import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {
 CHART_WEEKS, HEART_RATE, RETURN_PLANS, STEADY_LOAD, VO2MAX_MEASURED, afterBreak, breakDays, heartRateAfterBreak, returnFitness,
} from '../../timeOff';

const meta = pageMeta('/guides/time-off-cycling/');
const TABLE_WEEKS = [1, 2, 4, 8];
const whole = (n: number) => n.toFixed(0);
const weeksLabel = (n: number) => `${n} week${n === 1 ? '' : 's'}`;

function BreakChart() {
 const W = 420, H = 270, left = 48, right = 14, top = 14, bottom = 214;
 const x = (weeks: number) => left + (weeks / CHART_WEEKS) * (W - left - right);
 const y = (pct: number) => bottom - (pct / 100) * (bottom - top);
 const points = [{weeks: 0, pct: 100}, ...breakDays(CHART_WEEKS).map((d, i) => ({weeks: (i + 1) / 7, pct: d.fitness / STEADY_LOAD * 100}))];
 const line = (values: {weeks: number; pct: number}[]) => values.map(p => `${x(p.weeks).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ');
 const end = VO2MAX_MEASURED[VO2MAX_MEASURED.length - 1].pct;
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`Over eight weeks off, a modeled fitness number falls to ${whole(afterBreak(CHART_WEEKS).sharePct)}% of its starting value while VO2max measured in a study falls to ${end}%.`}>
    {[0, 50, 100].map(pct => (
     <g key={pct}>
      <line x1={left} x2={W - right} y1={y(pct)} y2={y(pct)} stroke="#ffffff" opacity={0.1}/>
      <text x={left - 6} y={y(pct) + 6} fontSize={17} textAnchor="end" fill="#c7cedb">{pct}%</text>
     </g>
    ))}
    <polyline points={line(points)} fill="none" stroke="#ffb84d" strokeWidth={3}/>
    <polyline points={line(VO2MAX_MEASURED)} fill="none" stroke="#9cff78" strokeWidth={3} strokeDasharray="7 5"/>
    {VO2MAX_MEASURED.map(p => <circle key={p.weeks} cx={x(p.weeks)} cy={y(p.pct)} r={5} fill="#9cff78"/>)}
    <text x={W - right} y={y(end) + 28} fontSize={17} textAnchor="end" fill="#9cff78">VO2max (measured)</text>
    <text x={x(2.7)} y={y(38)} fontSize={17} textAnchor="end" fill="#ffb84d">Fitness number</text>
    {[0, 2, 4, 6, 8].map(w => (
     <text key={w} x={x(w)} y={bottom + 24} fontSize={17} textAnchor="middle" fill="#c7cedb">{w}</text>
    ))}
    <text x={(left + W - right) / 2} y={bottom + 48} fontSize={17} textAnchor="middle" fill="#c7cedb">Weeks off</text>
   </svg>
   <figcaption>
    After eight weeks off, the fitness number has lost about three quarters. Measured VO2max had lost {100 - end}%.
   </figcaption>
  </figure>
 );
}

function ReturnChart() {
 const colors = ['#9cff78', '#8ecbff'];
 const W = 420, H = 250, left = 48, right = 8, top = 40, bottom = 200;
 const count = RETURN_PLANS[0].shares.length;
 const group = (W - left - right) / count, bar = 26;
 const y = (pct: number) => bottom - (pct / 100) * (bottom - top);
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`Weekly load on return as a share of usual: ${RETURN_PLANS.map(p => `after ${weeksLabel(p.weeksOff)} off ${p.shares.join(', ')}%`).join('; ')}.`}>
    {RETURN_PLANS.map((plan, i) => (
     <g key={plan.weeksOff}>
      <rect x={left + i * 180} y={8} width={14} height={14} rx={3} fill={colors[i]}/>
      <text x={left + i * 180 + 20} y={21} fontSize={17} fill="#c7cedb">{weeksLabel(plan.weeksOff)} off</text>
     </g>
    ))}
    {[0, 50, 100].map(pct => (
     <g key={pct}>
      <line x1={left} x2={W - right} y1={y(pct)} y2={y(pct)} stroke="#ffffff" opacity={0.1}/>
      <text x={left - 6} y={y(pct) + 6} fontSize={17} textAnchor="end" fill="#c7cedb">{pct}%</text>
     </g>
    ))}
    {Array.from({length: count}, (_, w) => {
     const middle = left + (w + 0.5) * group;
     return (
      <g key={w}>
       {RETURN_PLANS.map((plan, i) => (
        <rect key={plan.weeksOff} x={middle + (i ? 2 : -bar - 2)} y={y(plan.shares[w])} width={bar} height={bottom - y(plan.shares[w])} rx={3} fill={colors[i]}/>
       ))}
       <text x={middle} y={bottom + 22} fontSize={17} textAnchor="middle" fill="#c7cedb">{w + 1}</text>
      </g>
     );
    })}
    <text x={(left + W - right) / 2} y={bottom + 44} fontSize={17} textAnchor="middle" fill="#c7cedb">Week back</text>
   </svg>
   <figcaption>After two weeks off, usual load by week three. After four, by week five.</figcaption>
  </figure>
 );
}

export default function TimeOffCycling() {
 const two = afterBreak(2);
 const back = returnFitness(2, 6);
 return (
  <Article
   meta={meta}
   lede={<>Less than your fitness chart suggests. In studies of trained people, VO2max was about 6 to 7% lower after two to four weeks with no
    training, and about 16% lower after eight. A little hard riding during the break slows the loss. When you come back, start at about half
    your usual load and build up over two to four weeks.</>}
   outline={[
    {id: 'stages', label: 'What your body loses'},
    {id: 'chart', label: 'Why your chart looks worse'},
    {id: 'keep', label: 'What to do during a break'},
    {id: 'return', label: 'How to come back'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/training-load-planner/', label: 'Plan your return'},
   ]}
   sources={[
    {label: 'Coyle EF, Martin WH, Sinacore DR, et al. Time course of loss of adaptations after stopping prolonged intense endurance training. J Appl Physiol. 1984;57(6):1857–1864',
     href: 'https://doi.org/10.1152/jappl.1984.57.6.1857', note: 'VO2max and muscle over 12 weeks off'},
    {label: 'Coyle EF, Hemmert MK, Coggan AR. Effects of detraining on cardiovascular responses to exercise: role of blood volume. J Appl Physiol. 1986;60(1):95–99',
     href: 'https://doi.org/10.1152/jappl.1986.60.1.95', note: 'blood volume and heart rate after 2–4 weeks off'},
    {label: 'Mujika I, Padilla S. Detraining: loss of training-induced physiological and performance adaptations. Part I. Sports Med. 2000;30(2):79–87',
     href: 'https://doi.org/10.2165/00007256-200030020-00002', note: 'review of breaks under four weeks'},
    {label: 'Mujika I, Padilla S. Detraining: loss of training-induced physiological and performance adaptations. Part II. Sports Med. 2000;30(3):145–154',
     href: 'https://doi.org/10.2165/00007256-200030030-00001', note: 'review of longer breaks, and why to keep the intensity'},
    {label: 'Zheng J, Pan T, Jiang Y, Shen Y. Effects of short- and long-term detraining on maximal oxygen uptake in athletes. Biomed Res Int. 2022;2022:2130993',
     href: 'https://doi.org/10.1155/2022/2130993', note: 'meta-analysis of 21 studies'},
    {label: 'Rietjens GJ, Keizer HA, Kuipers H, Saris WH. A reduction in training volume and intensity for 21 days does not impair performance in cyclists. Br J Sports Med. 2001;35(6):431–434',
     href: 'https://doi.org/10.1136/bjsm.35.6.431', note: 'three rides a week for three weeks'},
    {label: 'Madsen K, Pedersen PK, Djurhuus MS, Klitgaard NA. Effects of detraining on endurance capacity and metabolic changes during prolonged exhaustive exercise. J Appl Physiol. 1993;75(4):1444–1451',
     href: 'https://doi.org/10.1152/jappl.1993.75.4.1444', note: 'one hard session a week for four weeks'},
    {label: 'Spiering BA, Mujika I, Sharp MA, Foulis SA. Maintaining physical performance: the minimal dose of exercise needed to preserve endurance and strength over time. J Strength Cond Res. 2021;35(5):1449–1458',
     href: 'https://doi.org/10.1519/jsc.0000000000003964', note: 'review of the minimum dose'},
   ]}
   methodology={<p>
    Losses with time off come from two studies by Edward Coyle and colleagues, checked against Mujika and Padilla’s two-part review and a 2022
    meta-analysis of 21 studies. Both Coyle studies were small, and their participants were endurance-trained people, not all cyclists. The
    17% figure compares the study’s averages after 84 days, 50.8 against 43.3 ml/kg/min. The fitness numbers use SurgeIQ Lab’s own model, a
    42-day average for fitness and 7-day for fatigue, starting from a steady daily load of {STEADY_LOAD} and dropping to zero. Other platforms
    may use different constants. No study sets the exact shares in the return table: they are a cautious coaching convention, and riders
    differ. The papers were read as abstracts.
   </p>}
  >
   <h2 id="stages">Your body loses fitness in stages, and blood volume goes first</h2>
   <p>
    VO2max, the most oxygen your body can use, is the measure researchers have followed most closely. This is what they found when trained
    people stopped completely:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Time off</th><th scope="col">What was measured</th></tr></thead>
     <tbody>
      <tr><td>2 to 4 weeks</td><td>Blood volume down 9%, VO2max down 6%, heart rate {HEART_RATE.risePct}% higher in moderate riding (Coyle, Hemmert and Coggan, 1986)</td></tr>
      <tr><td>3 weeks</td><td>VO2max down 7% (Coyle et al., 1984)</td></tr>
      <tr><td>8 weeks</td><td>VO2max down 16%, then level (Coyle et al., 1984)</td></tr>
      <tr><td>12 weeks</td><td>VO2max still about 17% higher than in people who had never trained (Coyle et al., 1984)</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    The early loss is mostly fluid. With less blood, the heart pumps less with each beat. When researchers restored the blood volume of
    people who had taken two to four weeks off, VO2max came back to within 2 to 4% of its trained level.
   </p>
   <p>
    Muscle changes add to the loss as the weeks go on. The enzymes that help muscle use oxygen fell with a half-time of 12 days, while the
    small blood vessels around the muscle fibers were still there after 12 weeks.
   </p>
   <p>
    These were small studies, with seven people in one and eight in the other. Larger reviews agree on the direction: VO2max falls after both
    short and long breaks, and falls further after long ones (Mujika and Padilla, 2000; Zheng et al., 2022). Gains from a few months of
    training go sooner than those built over years.
   </p>
   <p>
    Neither study measured a break of a few days. Their first results come at 12 days or later, so a long weekend off isn’t something this
    research says to worry about.
   </p>

   <h2 id="chart">Your fitness chart falls much faster than your body does</h2>
   <p>
    The fitness line on a training chart is a <Link to="/guides/training-load-fitness-fatigue/">42-day average of your training load</Link>.
    It counts what you did, so when you stop, it can only fall. For a rider whose fitness number was a steady {STEADY_LOAD}:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Time off</th><th scope="col">Fitness number</th><th scope="col">Share left</th></tr></thead>
     <tbody>
      {TABLE_WEEKS.map(weeks => {
       const after = afterBreak(weeks);
       return <tr key={weeks}><td>{weeksLabel(weeks)}</td><td>{whole(after.fitness)}</td><td>{whole(after.sharePct)}%</td></tr>;
      })}
     </tbody>
    </table>
   </div>
   <p>After three weeks the number has lost about {whole(100 - afterBreak(3).sharePct)}%. VO2max in the study above had lost 7%.</p>
   <BreakChart/>
   <p>
    The two aren’t measuring the same thing, and VO2max isn’t the whole of performance either. Long-ride endurance can fade sooner, as the
    next section shows. But a falling line is no reason to train through an illness or cram in load before a holiday.
   </p>
   <p>
    Form will look excellent during a break, because fatigue clears faster than fitness. After two weeks off, this rider’s form is about
    +{whole(two.form)}. That means rested. It doesn’t mean ready to race.
   </p>

   <h2 id="keep">During a break, a little riding with some intensity keeps most of what you have</h2>
   <p>If you’re healthy and only short of time, you don’t need your usual hours. Three findings show how far a little goes:</p>
   <ul>
    <li>Twelve well-trained cyclists cut back to three 2-hour rides a week for 21 days. Their maximal power and VO2max didn’t change (Rietjens
     et al., 2001).</li>
    <li>Nine endurance athletes went from 6 to 10 hours a week down to a single hard 35-minute session a week for four weeks. VO2max held, but
     the time they could last at a fixed hard effort fell by 21% (Madsen et al., 1993).</li>
    <li>A review of the minimum dose found that people in general can hold endurance for up to 15 weeks on as few as two sessions a week,
     provided the intensity stays up. The authors say there isn’t enough data to give athletes a specific number (Spiering et al., 2021).</li>
   </ul>
   <p>
    The pattern is to cut the hours and keep some of the hard riding. For a busy month, two or three rides a week, one of them with intervals,
    is a sensible target. Expect your long rides to feel harder afterwards.
   </p>
   <p>If you’re ill or injured, this section isn’t for you. Rest, and pick up at the next one.</p>

   <h2 id="return">After a break, start at about half your load and pace by effort</h2>
   <p>These are cautious starting points, as shares of the weekly load you did before the break:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Week back</th>{RETURN_PLANS.map(p => <th scope="col" key={p.weeksOff}>After {weeksLabel(p.weeksOff)} off</th>)}</tr></thead>
     <tbody>
      {RETURN_PLANS[0].shares.map((_, i) => (
       <tr key={i}><td>{i + 1}</td>{RETURN_PLANS.map(p => <td key={p.weeksOff}>{p.shares[i]}%</td>)}</tr>
      ))}
     </tbody>
    </table>
   </div>
   <ReturnChart/>
   <p>
    After less than a week off, most healthy riders can go back to their plan. Skip the missed sessions; adding them on top is how a short
    break turns into a tired month.
   </p>
   <ol>
    <li>Ride easy first. Keep the first week to endurance riding, and add one short interval session in the second week if the easy rides feel
     easy.</li>
    <li>Pace by feel. Your heart rate will probably run high at first: {HEART_RATE.risePct}% higher means {heartRateAfterBreak()} bpm on a ride
     that used to sit at {HEART_RATE.usual}. Use <Link to="/guides/rpe-cycling/">RPE</Link> for the first week or two, and don’t chase your old
     watts.</li>
    <li>Wait to retest. After two weeks or more off, do a couple of weeks of regular riding before an <Link to="/guides/ftp-test/">FTP
     test</Link>. If your old zones feel too hard until then, lower them.</li>
    <li>Expect the chart to lag. In the two-week example, the fitness number keeps slipping in the first week back,
     from {whole(two.fitness)} to {whole(back[0])}, and is still only about {whole(back[5])} after six weeks. You’ll probably feel better before
     it does.</li>
   </ol>
   <p>
    The <Link to="/tools/training-load-planner/" data-track="guide_to_tool">training load planner</Link> can sketch the return. It assumes your
    recent weeks were steady, so enter lower recent hours than usual: about 70% after two weeks off, or half after four.
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Marking yourself sick or injured in the daily check-in pauses hard training until you check in as well. The
    following two weeks ease you back in with easy sessions. That is part of SurgeIQ Lab <Link to="/accounts/">accounts</Link>; that page says
    what’s available.
   </p>
   <p className="small">
    This is general training guidance. After an illness with fever, chest pain, a racing or irregular heartbeat or breathlessness, after
    surgery, or with an injury that still hurts, see a doctor before you ride hard again. If easy riding still feels unusually hard two weeks
    after an illness, get it checked.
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
    {to: '/guides/training-load-fitness-fatigue/', label: 'Training load, fitness and fatigue', why: 'What the falling line is made of.'},
    {to: '/guides/rpe-cycling/', label: 'RPE', why: 'Pace your first weeks back by feel.'},
    {to: '/tools/training-load-planner/', label: 'Training load planner', why: 'Sketch the weeks after a break.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
