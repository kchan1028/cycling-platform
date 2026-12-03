import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {CP, W_PRIME} from '../../criticalPower';
import {FTP, RACE_WARMUP, secondsAboveThreshold, warmupMinutes, wPrimeCost, wPrimeShare} from '../../warmUp';

const meta = pageMeta('/guides/cycling-warm-up/');
const kj = (joules: number) => (joules / 1000).toLocaleString('en-US', {maximumFractionDigits: 2});
const OPENER_W = 375, OPENER_S = 15, OPENERS = 2;   // top of the 120–150% FTP opener range at 250 W
const BLOCK_W = 300, BLOCK_S = 180;                 // a 3-minute effort at 120% FTP, for contrast

export default function WarmUp() {
 const openersCost = wPrimeCost(OPENER_W, OPENER_S) * OPENERS;
 const blockCost = wPrimeCost(BLOCK_W, BLOCK_S);
 return (
  <Article
   meta={meta}
   lede="For most interval sessions and races, 10 to 20 minutes is enough. Build from easy riding to around threshold, add one or two short hard efforts, then ride easy for about 5 minutes before the first interval or the start line. The shorter and harder the effort that follows, the more complete the warm-up should be; a long endurance ride needs nothing more than an easy first 10 minutes."
   outline={[
    {id: 'why', label: 'Why it works'},
    {id: 'structure', label: 'What goes in'},
    {id: 'by-session', label: 'By session'},
    {id: 'too-much', label: 'Too much'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build your warm-up'},
    {to: '/tools/power-zones/', label: 'Your power zones'},
   ]}
   sources={[
    {label: 'Bishop, D. (2003). Warm up II: performance changes following active warm up and how to structure the warm up. Sports Med 33(7), 483–498',
     href: 'https://doi.org/10.2165/00007256-200333070-00002'},
    {label: 'Bishop, D. (2003). Warm up I: potential mechanisms and the effects of passive warm up on exercise performance. Sports Med 33(6), 439–454',
     href: 'https://doi.org/10.2165/00007256-200333060-00005'},
    {label: 'McGowan, C. J., Pyne, D. B., Thompson, K. G. & Rattray, B. (2015). Warm-up strategies for sport and exercise: mechanisms and applications. Sports Med 45(11), 1523–1546',
     href: 'https://doi.org/10.1007/s40279-015-0376-x'},
    {label: 'Fradkin, A. J., Zazryn, T. R. & Smoliga, J. M. (2010). Effects of warming-up on physical performance: a systematic review with meta-analysis. J Strength Cond Res 24(1), 140–148',
     href: 'https://doi.org/10.1519/JSC.0b013e3181c643a0'},
    {label: 'Burnley, M., Doust, J. H. & Jones, A. M. (2005). Effects of prior warm-up regime on severe-intensity cycling performance. Med Sci Sports Exerc 37(5), 838–845',
     href: 'https://research.brighton.ac.uk/en/publications/effects-of-prior-warm-up-regime-on-severe-intensity-cycling-perfo/'},
    {label: 'Tomaras, E. K. & MacIntosh, B. R. (2011). Less is more: standard warm-up causes fatigue and less warm-up permits greater cycling power output. J Appl Physiol 111(1), 228–235',
     href: 'https://doi.org/10.1152/japplphysiol.00253.2011'},
   ]}
   methodology={<p>
    This guide draws on two narrative reviews of warm-up research (Bishop, 2003; McGowan et al., 2015), a meta-analysis (Fradkin et al.,
    2010) and two cycling studies (Burnley et al., 2005; Tomaras &amp; MacIntosh, 2011). Both cycling studies were small, with 12 and 10
    riders, and measured lab performance rather than races, so the session table is a reasonable starting point rather than a tested
    prescription. The example warm-up and its watt figures are illustrative, for a rider with an FTP of {FTP} W; the W′ figures use the
    critical power guide’s rider. Stretching, passive heating and pre-cooling for hot races are left out. This guide is general
    information, not individual training advice.
   </p>}
  >
   <h2 id="why">A warm-up makes the first hard minutes cost less</h2>
   <p>
    Warming up changes several things at once. Muscle temperature rises, which speeds up the chemistry of contraction. Oxygen uptake rises
    and stays raised, so when the hard work starts your aerobic system is already running instead of starting from rest. Short hard efforts
    can also leave the muscles briefly more responsive, an effect called post-activation potentiation (McGowan et al., 2015; Bishop, 2003).
   </p>
   <p>
    The aerobic part matters most for cyclists. At the start of a hard effort, oxygen uptake takes a minute or two to catch up with demand.
    Until it does, the gap is covered by anaerobic energy you’d rather keep for later. A warm-up shortens that gap. In one study, 12
    well-trained cyclists did a 7-minute performance trial 10 minutes after different warm-ups. Oxygen uptake rose faster after every
    warm-up, and average power in the trial was 338 W after a moderate warm-up and 339 W after a heavy one, against 330 W with no warm-up:
    about 2 to 3% more (Burnley et al., 2005).
   </p>
   <p>
    A meta-analysis of 32 studies points the same way: warming up improved performance in 79% of the measures examined, though few of the
    studies were well-controlled trials (Fradkin et al., 2010).
   </p>

   <h2 id="structure">A good warm-up has three parts: build, open up, settle</h2>
   <ol>
    <li>
     <strong>A gradual build.</strong> Start easy and raise the power over 8 to 12 minutes until you reach tempo or the low end of
     threshold. This raises muscle temperature and gets oxygen uptake moving without tiring you.
    </li>
    <li>
     <strong>A few short efforts at or above target pace.</strong> One or two efforts of 10 to 30 seconds, or a minute or two at the pace of
     the first interval. These short efforts, often called openers, prime the muscles for hard work and tell you how the legs feel.
    </li>
    <li>
     <strong>A few easy minutes.</strong> Ride easy for about 3 to 5 minutes before the first interval or the start. Short hard efforts use
     up the muscles’ fastest energy stores, and those need a few minutes to come back (Bishop, 2003).
    </li>
   </ol>
   <p>For a rider with an FTP of {FTP} W, a {warmupMinutes()}-minute race warm-up could look like this:</p>
   <WorkoutFigure structure={RACE_WARMUP.structure} ftp={FTP}
    caption={`A ${warmupMinutes()}-minute race warm-up for an FTP of ${FTP} W: 14 minutes building to threshold, two 15-second openers, then 5 minutes easy before the start. Only ${secondsAboveThreshold()} seconds of it is above threshold.`}/>
   <p>
    In the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> these go in as warmup steps ahead of the
    main set, and they export with the rest of the session as a FIT workout. If you’d rather warm up by feel, use an open step that ends
    when you press the lap button; <Link to="/guides/read-a-structured-workout/">reading a structured workout</Link> shows how open steps
    work.
   </p>

   <h2 id="by-session">The shorter and harder the effort, the more complete the warm-up</h2>
   <p>
    A long ride at endurance pace warms you up as it goes, so the first 10 minutes easy is enough. A crit or a short time trial is hard from
    the gun, with no time for the aerobic system to catch up, so it needs the full routine. Bishop’s review makes the same distinction:
    short, intense efforts gain the most from a warm-up, while longer efforts only need you to start with oxygen uptake already raised and
    without fatigue (Bishop, 2003).
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Session or race</th><th scope="col">Warm-up</th><th scope="col">Openers</th></tr></thead>
     <tbody>
      <tr><th scope="row">Recovery or endurance ride</th><td>The first 5–10 min easy</td><td>None</td></tr>
      <tr><th scope="row">Tempo, sweet spot or threshold intervals</th><td>10–15 min, building to the low end of the first interval’s target</td><td>Optional: one 1–2 min effort at interval pace</td></tr>
      <tr><th scope="row">VO2max intervals, 30/30s, sprints</th><td>15–20 min, building to threshold</td><td>One or two 10–30 s efforts, then 3–5 min easy</td></tr>
      <tr><th scope="row">Criterium, short time trial, hill climb, track</th><td>15–25 min, building to threshold</td><td>Two or three short efforts near race pace; finish 5–10 min before the start</td></tr>
      <tr><th scope="row">Long road race or gran fondo</th><td>10 min easy, or use the first kilometres</td><td>None, or one short effort</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    Two practical points for races. Finish the hard part of the warm-up 5 to 10 minutes before the start, because muscle temperature starts
    to fall once you stop; extra layers or a jacket in the start pen help hold it if there’s a wait (Bishop, 2003). And warm up where you can
    control the effort. A trainer or rollers next to the car holds power steadily, while a loop on the road works if it’s safe and quiet.
    The <Link to="/guides/road-race-vs-criterium/">road race vs criterium guide</Link> covers how the two races differ.
   </p>

   <h2 id="too-much">More isn’t better: a long or very hard warm-up costs power</h2>
   <p>
    A warm-up that tires you defeats its purpose. In a study of 10 highly trained track sprinters, a traditional warm-up of 50 minutes or
    more (20 minutes building to 95% of maximum heart rate, then four sprints 8 minutes apart) was compared with a 15-minute warm-up that
    only reached 70% of maximum heart rate and included one sprint. After the shorter warm-up, peak power in a 30-second sprint test was
    1,390 W against 1,303 W, about 7% higher, and the riders showed less muscle fatigue (Tomaras &amp; MacIntosh, 2011). That was one small
    study of sprint performance, but it fits the wider advice that an overly hard or long warm-up, or too little rest after it, reduces
    short-term performance (Bishop, 2003).
   </p>
   <p>
    The warm-up efforts also need to match the race. In the 7-minute trial above, warm-ups at moderate and heavy intensity helped, but after
    a sprint warm-up average power was 324 W, no better than with no warm-up at all (the drop from 330 W wasn’t statistically significant)
    (Burnley et al., 2005).
   </p>
   <p>
    The <Link to="/guides/critical-power-w-prime/">critical power model</Link> shows why short openers are cheap and long hard blocks
    aren’t. For a rider with a critical power of {CP} W and a W′ of {kj(W_PRIME)} kJ, two {OPENER_S}-second openers at {OPENER_W} W spend
    about {kj(openersCost)} kJ, under a fifth of W′. Three minutes at {BLOCK_W} W spends {kj(blockCost)} kJ, nearly half
    ({Math.round(wPrimeShare(blockCost) * 100)}%), and W′ refills slowly. Efforts at or below critical power, like the 2 minutes at
    threshold above, spend almost none.
   </p>
   <p>
    Heat changes the sums. In hot weather the body is already working to shed heat, and a long warm-up adds to that strain, which can hurt
    a longer event (Bishop, 2003). On a hot day, keep the warm-up shorter and easier, stay in the shade and drink.
   </p>
   <p>
    This is general guidance, not a plan for any one rider. If you have a heart condition or other health concern, check with a doctor
    about hard efforts, including warm-up openers.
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
    {to: '/guides/read-a-structured-workout/', label: 'How to read a structured workout', why: 'Steps, targets and open, lap-controlled steps.'},
    {to: '/guides/erg-vs-slope-mode/', label: 'ERG vs slope mode', why: 'Why short openers are easier outside ERG.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Add your warm-up ahead of the main set and export it.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
