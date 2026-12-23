import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {EFFORTS, TREND, TREND_RIDES, WORKED_RIDES, rpeLoad, sessionRpe, trend} from '../../rpe';

const meta = pageMeta('/guides/rpe-cycling/');
const range = ([low, high]: [number, number]) => `${low}–${high}`;
const hoursLabel = (minutes: number) => `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;
const list = (values: number[]) => `${values.slice(0, -1).join(', ')} and ${values[values.length - 1]}`;

function ScaleChart() {
 const W = 420, left = 150, right = 10, rowH = 34, top = 8;
 const cell = (W - left - right) / 10;
 const bottom = top + EFFORTS.length * rowH;
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${bottom + 30}`} width="100%" role="img"
    aria-label={`RPE scale from 1 to 10 with training zones: ${EFFORTS.map(e => `${e.name.toLowerCase()} ${range(e.rpe)}`).join('; ')}.`}>
    {EFFORTS.map((effort, i) => (
     <g key={effort.name}>
      <text x={0} y={top + i * rowH + 21} fontSize={17} fill="#c7cedb">{effort.name}</text>
      <rect x={left} y={top + i * rowH + 4} width={cell * 10} height={rowH - 10} rx={4} fill="#ffffff" opacity={0.05}/>
      <rect x={left + (effort.rpe[0] - 1) * cell} y={top + i * rowH + 4} width={cell * (effort.rpe[1] - effort.rpe[0] + 1)}
       height={rowH - 10} rx={4} fill={effort.color}/>
     </g>
    ))}
    {Array.from({length: 10}, (_, i) => (
     <text key={i} x={left + (i + 0.5) * cell} y={bottom + 20} fontSize={17} textAnchor="middle" fill="#c7cedb">{i + 1}</text>
    ))}
   </svg>
   <figcaption>
    Endurance riding sits at {range(EFFORTS[1].rpe)} out of 10. If you can’t speak in full sentences, you’ve left it.
   </figcaption>
  </figure>
 );
}

function TrendChart() {
 const t = trend();
 const weeks = TREND.baselineWeeks + TREND.recentWeeks;
 const W = 420, H = 230, left = 34, right = 10, top = 14, bottom = 184;
 const x = (week: number) => left + (week / weeks) * (W - left - right);
 const y = (rpe: number) => bottom - ((rpe - 2) / 6) * (bottom - top);
 const split = x(TREND.baselineWeeks);
 return (
  <figure>
   <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
    aria-label={`Eight steady rides at the same intensity. RPE averages ${t.beforeAverage.toFixed(1)} over ${TREND.baselineWeeks} weeks, then ${t.recentAverage.toFixed(1)} over the next ${TREND.recentWeeks}.`}>
    {[2, 4, 6, 8].map(rpe => (
     <g key={rpe}>
      <line x1={left} x2={W - right} y1={y(rpe)} y2={y(rpe)} stroke="#ffffff" opacity={0.1}/>
      <text x={left - 10} y={y(rpe) + 6} fontSize={17} textAnchor="end" fill="#c7cedb">{rpe}</text>
     </g>
    ))}
    <line x1={split} x2={split} y1={top} y2={bottom} stroke="#c7cedb" strokeDasharray="4 4" opacity={0.5}/>
    <line x1={left} x2={split} y1={y(t.beforeAverage)} y2={y(t.beforeAverage)} stroke="#8ecbff" strokeWidth={3}/>
    <line x1={split} x2={W - right} y1={y(t.recentAverage)} y2={y(t.recentAverage)} stroke="#ffb84d" strokeWidth={3}/>
    {TREND_RIDES.map(ride => (
     <circle key={ride.week} cx={x(ride.week)} cy={y(ride.rpe)} r={6} fill={ride.week < TREND.baselineWeeks ? '#8ecbff' : '#ffb84d'}/>
    ))}
    <text x={(left + split) / 2} y={bottom + 28} fontSize={17} textAnchor="middle" fill="#c7cedb">Previous {TREND.baselineWeeks} weeks</text>
    <text x={(split + W - right) / 2} y={bottom + 28} fontSize={17} textAnchor="middle" fill="#c7cedb">Last {TREND.recentWeeks} weeks</text>
   </svg>
   <figcaption>
    Same intensity, harder rating: average RPE rises from {t.beforeAverage.toFixed(1)} to {t.recentAverage.toFixed(1)}.
   </figcaption>
   <details className="chart-table">
    <summary>Chart data</summary>
    <table>
     <thead><tr><th scope="col">Ride</th><th scope="col">Period</th><th scope="col">RPE</th></tr></thead>
     <tbody>
      {TREND_RIDES.map((ride, i) => (
       <tr key={ride.week}><td>{i + 1}</td><td>{ride.week < TREND.baselineWeeks ? `Previous ${TREND.baselineWeeks} weeks` : `Last ${TREND.recentWeeks} weeks`}</td><td>{ride.rpe}</td></tr>
      ))}
     </tbody>
    </table>
   </details>
  </figure>
 );
}

export default function RpeCycling() {
 const t = trend();
 return (
  <Article
   meta={meta}
   lede={<>RPE, or rating of perceived exertion, is your own score from 1 to 10 for how hard an effort feels. Use it to pace when you have no
    power or heart rate to go by, and rate every ride once it’s over. Then watch the trend: when the same ride starts to feel harder, you
    may need rest.</>}
   outline={[
    {id: 'zones', label: 'What each number means'},
    {id: 'session', label: 'How to rate a ride'},
    {id: 'trend', label: 'When the same ride feels harder'},
    {id: 'limits', label: 'When RPE misleads'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/power-zones/', label: 'Work out your power zones'},
   ]}
   sources={[
    {label: 'Borg GA. Psychophysical bases of perceived exertion. Med Sci Sports Exerc. 1982;14(5):377–381',
     href: 'https://doi.org/10.1249/00005768-198205000-00012', note: 'the Borg scale and the method behind the 0–10 version'},
    {label: 'Scherr J, Wolfarth B, Christle JW, et al. Associations between Borg’s rating of perceived exertion and physiological measures of exercise intensity. Eur J Appl Physiol. 2013;113(1):147–155',
     href: 'https://doi.org/10.1007/s00421-012-2421-x', note: 'RPE against heart rate in 2,560 people'},
    {label: 'Foster C, Florhaug JA, Franklin J, et al. A new approach to monitoring exercise training. J Strength Cond Res. 2001;15(1):109–115',
     href: 'https://doi.org/10.1519/1533-4287(2001)015%3C0109:ANATME%3E2.0.CO;2', note: 'session RPE against a heart-rate method'},
    {label: 'Haddad M, Stylianides G, Djaoui L, Dellal A, Chamari K. Session-RPE method for training load monitoring. Front Neurosci. 2017;11:612',
     href: 'https://doi.org/10.3389/fnins.2017.00612', note: 'review of session RPE’s validity and reliability'},
    {label: 'Castagna C, Bizzini M, Póvoas SCA, D’Ottavio S. Timing effect on training-session rating of perceived exertion in top-class soccer referees. Int J Sports Physiol Perform. 2017;12(9):1157–1162',
     href: 'https://doi.org/10.1123/ijspp.2016-0626', note: 'when to give the rating'},
    {label: 'Saw AE, Main LC, Gastin PB. Monitoring the athlete training response: subjective self-reported measures trump commonly used objective measures. Br J Sports Med. 2016;50(5):281–291',
     href: 'https://doi.org/10.1136/bjsports-2015-094758', note: 'self-reports and training load, 56 studies'},
    {label: 'Marcora SM, Staiano W, Manning V. Mental fatigue impairs physical performance in humans. J Appl Physiol. 2009;106(3):857–864',
     href: 'https://doi.org/10.1152/japplphysiol.91324.2008', note: 'the cycling example'},
    {label: 'Van Cutsem J, Marcora S, De Pauw K, et al. The effects of mental fatigue on physical performance: a systematic review. Sports Med. 2017;47(8):1569–1588',
     href: 'https://doi.org/10.1007/s40279-016-0672-0', note: 'review of 11 studies'},
   ]}
   methodology={<p>
    The match between RPE, zones and the talk test is the set of targets SurgeIQ Lab uses in its own planned sessions. It’s a coaching
    convention, not a measurement, and riders differ. Borg (1982) is the source for the scales, and Scherr et al. (2013) for the link with
    heart rate, which that study measured on the 6–20 scale. Session RPE comes from Foster et al. (2001), with Haddad et al. (2017) as the
    review. Castagna et al. (2017) studied football referees, not cyclists. The mental-fatigue example is one small study, backed by the
    review of 11. Loads are worked from the formula in the text and rounded, and the eight-ride example is made up to show the arithmetic.
    Comparing three weeks with the previous six, and the one-point threshold, are SurgeIQ Lab’s working rules, not research findings.
    General coaching practice is the basis for the table of disagreements.
   </p>}
  >
   <h2 id="zones">During a ride, each number matches a training zone</h2>
   <p>
    Gunnar Borg developed the best-known effort scales. His original runs from 6 to 20, and a later one runs from 0 to 10 (Borg, 1982). Most
    cyclists and coaches use a simple 1 to 10. This is how SurgeIQ Lab matches it
    to <Link to="/guides/ftp-and-power-zones/">power zones</Link>:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">RPE</th><th scope="col">Session</th><th scope="col">Power</th><th scope="col">Talk test</th></tr></thead>
     <tbody>
      {EFFORTS.map(e => (
       <tr key={e.name}><td className="nowrap">{range(e.rpe)}</td><td>{e.name} ({e.zone})</td><td>{e.power}</td><td>{e.talk}</td></tr>
      ))}
     </tbody>
    </table>
   </div>
   <ScaleChart/>
   <p>
    The numbers describe how the effort feels once you’ve settled into it. The first minute of a threshold interval may feel like a 5 and
    the last like a 9 at the same power. If the first of four intervals already feels like a 9, you started too hard.
   </p>
   <p>
    Feel follows the body fairly well. In exercise tests on 2,560 people, RPE rose with heart rate, with a strong correlation of 0.74
    (Scherr et al., 2013). That is close enough to pace by, though not to replace
    a <Link to="/guides/heart-rate-zones/">heart rate zone</Link> or an <Link to="/guides/ftp-test/">FTP test</Link>.
   </p>
   <p>
    RPE is most useful where other numbers are weakest: in short intervals, which end before heart rate catches up, and on days when the
    power meter’s battery is flat.
   </p>

   <h2 id="session">After a ride, one rating records what it cost you</h2>
   <p>Session RPE is a single score for the whole ride. Ask yourself “How hard was that ride overall?” and give one number.</p>
   <ul>
    <li>Rate the ride as a whole. Two hours of easy riding with one sprint at the end is still a 3 or 4.</li>
    <li>Pick a routine time. Around 30 minutes after you finish is common. In one study of athletes used to the scale, ratings given straight
     away, 30 minutes later and 7 hours later were about the same (Castagna et al., 2017).</li>
    <li>Score it before you look at the numbers, so average power doesn’t talk you into a different answer.</li>
    <li>Add a few words when something was off, such as “slept badly” or “headwind all the way home”.</li>
   </ul>
   <p>
    Researchers turn that score into a training load by multiplying it by the minutes ridden. Foster and colleagues (2001) found it tracked a
    heart-rate method consistently for steady and interval cycling, and a later review found 36 studies that tested its validity and
    reliability across sports (Haddad et al., 2017).
   </p>
   <p>
    SurgeIQ Lab uses a different formula, so that the result sits on the same scale as load from power: hours × (RPE ÷ 10)² × 100.
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Ride</th><th scope="col">Minutes × RPE</th><th scope="col">SurgeIQ Lab load</th></tr></thead>
     <tbody>
      {WORKED_RIDES.map(({minutes, rpe}) => (
       <tr key={minutes}><td>{hoursLabel(minutes)} at RPE {rpe}</td><td>{sessionRpe(minutes, rpe)}</td><td>{rpeLoad(minutes, rpe)}</td></tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    The two methods rank these rides in opposite orders. Minutes × RPE gives more credit to time, and squaring the score gives more credit to
    intensity. Neither is the true cost of a ride, so choose one and compare it only with itself.
    The <Link to="/guides/training-load-fitness-fatigue/">training load guide</Link> explains what the number feeds into.
   </p>

   <h2 id="trend">Over weeks, a rising RPE at the same power is worth acting on</h2>
   <p>
    Compare rides of similar intensity. <Link to="/guides/normalized-power/">Intensity Factor</Link>, which is normalized power divided by
    FTP, is a good way to match them. Here is a rider’s steady rides, all at about {TREND.intensityFactor.toFixed(2)}:
   </p>
   <ul>
    <li>Previous six weeks: rated {list(t.before)}, an average of {t.beforeAverage.toFixed(1)}.</li>
    <li>Last three weeks: rated {list(t.recent)}, an average of {t.recentAverage.toFixed(1)}.</li>
   </ul>
   <TrendChart/>
   <p>
    The power hasn’t changed, but the rides feel about one point harder. That can mean fatigue is building up, or that something outside
    training is, such as poor sleep, work stress or the start of an illness.
   </p>
   <p>
    Self-reports deserve this attention. A review of 56 studies found that what athletes said about their well-being tracked their training
    load with better sensitivity and consistency than common objective measures did (Saw, Main and Gastin, 2016). That review covered mood
    and stress more broadly, so it supports asking how you feel in general, with RPE as one way to do it.
   </p>
   <p>When you see a rise:</p>
   <ol>
    <li>Check the easy explanations first: heat, wind, a different bike or trainer, too little food.</li>
    <li>Check whether your FTP setting changed partway through. If it did, rides with the same Intensity Factor weren’t ridden at the same power.</li>
    <li>If neither explains it, make the next few days easier. The <Link to="/guides/recovery-in-training-plans/">recovery guide</Link> covers how.</li>
    <li>See whether the ratings come back down. If they don’t after a proper rest, look beyond training.</li>
   </ol>
   <p>
    A falling RPE at the same power is the good version. It often means you’re getting fitter, and it may be time to test your FTP again. RPE is
    also a useful guide when you’re <Link to="/guides/time-off-cycling/">coming back from time off</Link>.
   </p>

   <h2 id="limits">RPE can mislead you, so read it beside power and heart rate</h2>
   <p>
    RPE takes in everything, including things that have nothing to do with your legs. In one cycling study, 16 people rode to exhaustion at a
    fixed power after either 90 minutes of demanding mental work or 90 minutes of documentaries. After the mental work they rated the effort
    higher and stopped about 15% sooner, at 640 seconds against 754, though their physical responses to the exercise were largely the same
    (Marcora, Staiano and Manning, 2009). A review of 11 studies found the same general pattern (Van Cutsem et al., 2017).
   </p>
   <p>So a high rating after a hard day at work is real, but it doesn’t mean you’ve lost fitness. Put the three measures side by side:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">What you see</th><th scope="col">What it may mean</th><th scope="col">What to do</th></tr></thead>
     <tbody>
      <tr><td>Power normal, heart rate normal, RPE high</td><td>Mental fatigue, stress or poor sleep</td><td>Finish if it’s an easy ride; shorten hard intervals</td></tr>
      <tr><td>Power normal, heart rate high, RPE high</td><td>Heat, dehydration, fatigue or illness</td><td>Ease off, drink, and stop if you feel unwell</td></tr>
      <tr><td>Power low, heart rate low, RPE high</td><td>Tired legs from recent training</td><td>Swap the hard session for an easy one</td></tr>
      <tr><td>Power high, RPE low</td><td>A good day, or a power meter that needs calibrating</td><td>Calibrate, then enjoy it</td></tr>
     </tbody>
    </table>
   </div>
   <p>These are common readings, not a diagnosis, and one odd ride rarely means much.</p>
   <p>
    RPE also takes practice. Beginners often call everything a 7, and riders who love to suffer may score a hard ride too low. Your numbers
    are for comparing with your own earlier numbers. A 6 from you and a 6 from a teammate may be different efforts.
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Each ride page asks how the session felt, from 1 to 10, with room for a comment that your coach can read.
    A ride with no power or heart rate gets its training load from that rating. Training Analysis plots your ratings by Intensity Factor and
    compares the last three weeks with the six before. It says so when the same intensity is rated a point or more harder. Those thresholds
    are working estimates. This is part of SurgeIQ Lab <Link to="/accounts/">accounts</Link>; that page says what’s available.
   </p>
   <p className="small">
    This is general training guidance. Chest pain, faintness, an irregular heartbeat or unusual breathlessness are reasons to stop riding and
    get medical help, whatever number you’d give the effort. If rides keep feeling harder than they should after you’ve rested, see a
    doctor. If you take medicine that affects heart rate, such as a beta blocker, ask your doctor how to judge effort.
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
    {to: '/guides/heart-rate-zones/', label: 'Heart rate zones', why: 'The other way to pace without a power meter.'},
    {to: '/guides/recovery-in-training-plans/', label: 'Recovery in training plans', why: 'What to do when easy rides stop feeling easy.'},
    {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Put watts next to each effort level.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
