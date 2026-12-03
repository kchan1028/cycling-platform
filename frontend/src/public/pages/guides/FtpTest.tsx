import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLE_FTP, eightMinuteTest, rampTest, twentyMinuteTest, watts} from '../../ftpTest';
import {TestPowerBars} from '../../FtpTestCharts';

const meta = pageMeta('/guides/ftp-test/');

export default function FtpTest() {
 return (
  <Article
   meta={meta}
   lede="To test your FTP, ride one short maximal effort and scale it down. Take 95% of your average power from a 20-minute test, 75% of your best one-minute power from a ramp test, or 90% of your power from an 8-minute test. All three are estimates that land within a few percent of each other for most riders. The test you pick matters less than running the same one, under the same conditions, every time."
   outline={[
    {id: 'what', label: 'What a test measures'},
    {id: 'tests', label: 'The three tests'},
    {id: 'prepare', label: 'Before you test'},
    {id: 'pacing', label: 'Pacing'},
    {id: 'after', label: 'After the test'},
    {id: 'build', label: 'Build the test'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build an FTP test'},
    {to: '/tools/power-zones/', label: 'Zones from your new FTP'},
   ]}
   sources={[
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'origin of FTP and the 20-minute test protocol'},
    {label: 'Valenzuela, P. L., et al. (2018). Is the functional threshold power a valid surrogate of the lactate threshold? Int J Sports Physiol Perform 13(10), 1293–1298',
     href: 'https://doi.org/10.1123/ijspp.2018-0008', note: '20-minute FTP against lactate threshold in trained and recreational cyclists'},
    {label: 'Borszcz, F. K., Tramontin, A. F., Bossi, A. H., Carminatti, L. J. & Costa, V. P. (2018). Functional threshold power in cyclists: validity of the concept and physiological responses. Int J Sports Med 39(10), 737–742',
     href: 'https://doi.org/10.1055/s-0044-101546', note: 'time to exhaustion at 20-minute FTP'},
    {label: 'Borszcz, F. K., Tramontin, A. F. & Costa, V. P. (2019). Is the functional threshold power interchangeable with the maximal lactate steady state in trained cyclists? Int J Sports Physiol Perform 14(8), 1029–1035',
     href: 'https://pubmed.ncbi.nlm.nih.gov/30676826/', note: 'typical error against maximal lactate steady state'},
    {label: 'Inglis, E. C., Iannetta, D., Passfield, L. & Murias, J. M. (2020). Maximal lactate steady state versus the 20-minute functional threshold power test in well-trained individuals: “watts” the big deal? Int J Sports Physiol Perform 15(4), 541–547',
     href: 'https://doi.org/10.1123/ijspp.2019-0214', note: 'a more critical result'},
    {label: 'TrainerRoad: Ramp Test FAQs', href: 'https://support.trainerroad.com/hc/en-us/articles/360006903031-Ramp-Test-FAQs',
     note: 'FTP as 75% of best one-minute power'},
    {label: 'Carmichael Training Systems: FTP tests, how to perform 20-minute, 8-minute and ramp tests',
     href: 'https://trainright.com/ftp-tests-how-to-perform-20-minute-8-minute-and-ramp-tests/', note: 'the 8-minute test protocol and its 90% factor'},
   ]}
   methodology={<p>
    The protocols follow their published sources: Allen and Coggan for the 20-minute test, TrainerRoad’s ramp test documentation and
    Carmichael Training Systems for the 8-minute test. The evidence on accuracy comes from peer-reviewed studies of the 20-minute test; we
    found no comparable validation studies of the ramp or 8-minute conversions. Worked examples use an FTP of {EXAMPLE_FTP} W, rounded to the
    nearest watt, and zone boundaries match SurgeIQ Lab’s power zone calculator. The ramp and 8-minute conversion factors come from each
    provider’s own pages, checked in November 2026, and the workout-builder steps describe the builder at the same date; recheck both, since
    they can change. This guide is general information, not an individual training plan or medical advice.
   </p>}
  >
   <p>
    <strong>Health note:</strong> FTP tests are maximal efforts. If you have a heart or other medical condition, are new to hard exercise, or are
    coming back from illness, check with a doctor before testing. Stop at once if you feel chest pain, dizziness or unusual breathlessness.
   </p>

   <h2 id="what">Every FTP test estimates an hour’s power from a shorter effort</h2>
   <p>
    Functional threshold power (FTP) is the highest power you can hold in a roughly steady state for about an hour. Riding all-out for 60
    minutes would measure it directly, but few riders do. It’s hard to pace, hard to fit into a training week, and takes days to recover from.
   </p>
   <p>
    So field tests use a shorter maximal effort and multiply it by a factor below 1. You can hold more power for 20 minutes than for 60, so the
    20-minute test takes 95%. A shorter effort draws more on anaerobic energy, so the factor drops: 90% for 8 minutes and 75% for the best
    minute of a ramp.
   </p>
   <p>The 20-minute version has been studied most. In trained cyclists, 95% of 20-minute power comes out close to lab threshold markers on average:</p>
   <ul>
    <li>Against lactate threshold, in 20 cyclists, the two were strongly correlated. FTP tracked the threshold well in trained riders but tended to underestimate it in recreational riders (Valenzuela et al., 2018).</li>
    <li>Against maximal lactate steady state, in 15 cyclists, the typical error was about 5% for an individual rider (Borszcz et al., 2019).</li>
    <li>23 trained cyclists held their 20-minute FTP for about 51 minutes on average, but individual times varied widely, with a standard deviation of about 16 minutes (Borszcz et al., 2018).</li>
   </ul>
   <p>
    Not every study is that positive. Inglis et al. (2020) found that 95% of 20-minute power differed from maximal lactate steady state and
    didn’t track its changes after training. Read any FTP result as a working number that may be a few percent off for you.
   </p>

   <h2 id="tests">The three common tests trade length against how much they lean on the conversion</h2>
   <p>
    In the worked examples below, all three protocols give the same rider an FTP of {EXAMPLE_FTP} W. In practice, they often give the same
    rider slightly different numbers.
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><td></td><th scope="col">20-minute test</th><th scope="col">Ramp test</th><th scope="col">8-minute test</th></tr></thead>
     <tbody>
      <tr><th scope="row">The effort</th><td>20 min all-out, evenly paced</td><td>Target rises every minute until you can’t hold it</td><td>2 × 8 min all-out, 10 min easy between</td></tr>
      <tr><th scope="row">FTP =</th><td>95% of 20-min average</td><td>75% of best 1-min power</td><td>90% of the higher 8-min average</td></tr>
      <tr><th scope="row">Worked example</th><td className="num">263 W → 250 W</td><td className="num">333 W → 250 W</td><td className="num">278 W and 271 W → 250 W</td></tr>
      <tr><th scope="row">Hardest part</th><td>Pacing and staying focused</td><td>Only the last few minutes are hard</td><td>Two efforts, both paced</td></tr>
      <tr><th scope="row">Best suited to</th><td>Riders who can pace a long effort; the most-studied option</td><td>Smart trainers in ERG mode; first-timers</td><td>Riders who struggle with 20 minutes</td></tr>
     </tbody>
    </table>
   </div>

   <h3>20-minute test</h3>
   <p>This is the protocol from Hunter Allen and Andrew Coggan’s <em>Training and Racing with a Power Meter</em>:</p>
   <ol>
    <li>Warm up for about 20 minutes, including a few short, fast efforts.</li>
    <li>Ride 5 minutes all-out, then 10 minutes easy.</li>
    <li>Ride 20 minutes as hard as you can sustain evenly.</li>
    <li>Cool down.</li>
   </ol>
   <WorkoutFigure structure={twentyMinuteTest()} ftp={EXAMPLE_FTP} caption={`The 20-minute test for a ${EXAMPLE_FTP} W FTP: 20 minutes at 263 W after a 5-minute effort and 10 minutes of recovery. 263 × 0.95 = 250 W.`}/>
   <p>
    The 5-minute effort uses up some of your short-term anaerobic capacity, so the 20 minutes that follow lean more on aerobic power. Skip it
    and the 20-minute number can come out higher than your sustainable power. (Carmichael Training Systems’ version of the test skips it, so
    whichever version you use, keep using it.)
   </p>

   <h3>Ramp test</h3>
   <p>
    After a short warmup, the target rises in one-minute steps until you can’t hold it. TrainerRoad’s protocol, for example, sets FTP at 75% of
    the best one-minute power. A ramp test needs no pacing, which makes it easy to repeat. But it ends after a few minutes near your maximum,
    so it depends more on short, high-end power than the longer tests do. Riders with a strong anaerobic kick tend to get a higher ramp FTP
    than their 20-minute result, and steady diesel types a lower one. Ramp and 20-minute results aren’t interchangeable, so don’t mix them in
    one trend.
   </p>
   <WorkoutFigure structure={rampTest()} ftp={EXAMPLE_FTP} caption="A ramp test rising 20 W a minute from 100 W. This rider completes the 320 W step and fails 40 seconds into 340 W, so the best minute is about 333 W. 333 × 0.75 = 250 W."/>

   <h3>8-minute test</h3>
   <p>
    Carmichael Training Systems (CTS) designed this one. After a warmup, ride two all-out 8-minute efforts with 10 minutes of easy riding
    between them. CTS coaches take 90% of the higher of the two averages; some apps average the two efforts instead, which gives a slightly
    lower number. The shorter efforts are easier to pace and less daunting, but the 90% factor has had less independent testing than the
    20-minute test’s 95%. Riders with high anaerobic capacity may get a slightly high result.
   </p>
   <WorkoutFigure structure={eightMinuteTest()} ftp={EXAMPLE_FTP} caption="The 8-minute test: 278 W, then 271 W after 10 minutes easy. 90% of the higher effort, 278 W, gives 250 W."/>
   <TestPowerBars/>

   <h2 id="prepare">Test rested, fuelled and on the same setup</h2>
   <p>
    A test measures your fitness on that day, under those conditions. Keep the conditions the same and the changes in your number will mostly
    be changes in fitness.
   </p>
   <ul>
    <li>Rest: no hard training for a day or two before. Testing at the end of a recovery week works well.</li>
    <li>Fuel and drink as you would before a hard training session.</li>
    <li>Use the same power meter, and run a zero offset (calibration) before you start. Two power meters can read a few percent apart, so compare results from the same one.</li>
    <li>
     Test in the same place. Many riders hold less power indoors than outdoors, mainly because of heat and a fixed position
     (<Link to="/guides/indoor-vs-outdoor-power/">why power is often lower indoors</Link>). If you do your
     structured work indoors, test indoors with a fan. Outdoors, use a road or climb with no stops, junctions or descents.
    </li>
    <li>Use the same protocol: a 20-minute result and a ramp result for the same rider can differ by more than a real change in fitness.</li>
   </ul>

   <h2 id="pacing">Pacing decides a 20- or 8-minute test</h2>
   <p>
    The most common way to spoil a test is to start too hard. Power above what you can sustain in the first minutes costs far more later than
    it gained. Riders who blow up halfway often record a lower average than a steady effort would have given.
   </p>
   <p>
    Start a little below the power you think you can hold. For a 20-minute test, aim for about 105% of your current FTP
    estimate: {watts(105)} W for an FTP of {EXAMPLE_FTP} W. Settle in for the first 5 minutes. If you still feel controlled at 10 minutes, raise
    the power a few watts. Empty yourself in the last 2 or 3 minutes. A negative split (a slightly stronger second half) usually means you
    paced it well.
   </p>
   <p>
    A ramp test doesn’t need pacing: you hold each step until you can’t. In ERG mode the trainer sets the power. Keep your cadence up as the
    steps get harder, because the test ends when you can no longer turn the pedals at the target.
   </p>

   <h2 id="after">Turn the result into zones, and retest every 4–8 weeks</h2>
   <p>
    Enter the new FTP into the <Link to="/tools/power-zones/" data-track="guide_to_tool">power zone calculator</Link>, your training app and
    your bike computer straight away. Every %FTP target depends on it. FIT workout files store targets as a percentage of FTP, so a Garmin Edge
    uses the FTP set on the device, not the one in your app (<Link to="/guides/fit-workout-files/">more on FIT</Link>).
   </p>
   <p>
    A few percent of error matters. Threshold intervals at 95–100% of FTP are {watts(95)}–{watts(100)} W for a {EXAMPLE_FTP} W FTP. If a test
    reads 5% high ({watts(105)} W), the same intervals become {watts(95, watts(105))}–{watts(100, watts(105))} W, and sessions you planned at
    threshold drift above it.
   </p>
   <p>
    Many coaches retest every 4–8 weeks, often at the start of a new training block. Retest sooner if workouts stop matching how they feel:
    you finish threshold blocks with plenty in reserve, or you keep failing intervals you should complete. A lower result after a break,
    illness or a hard block is normal, and your zones should follow it down.
   </p>

   <h2 id="build">Build the test as a workout</h2>
   <p>
    You can build the 20-minute or 8-minute test in the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> and
    download it as a FIT workout file for a bike computer. These steps describe the builder as of November 2026:
   </p>
   <ol>
    <li>Add a warmup step of about 20 minutes at 50–65% of FTP (the <Link to="/guides/cycling-warm-up/">warm-up guide</Link> covers adding short openers).</li>
    <li>Add a work step of 5 minutes with <strong>No target</strong>, and the instruction “All-out, evenly paced.”</li>
    <li>Add a recovery step of 10 minutes below 55% of FTP.</li>
    <li>Add a work step of 20 minutes with <strong>No target</strong>, and the instruction “Best even effort.”</li>
    <li>Add a cooldown step and download the FIT file.</li>
   </ol>
   <p>
    “No target” leaves the effort open, so your bike computer records it without alerting you to a range. For the 8-minute test, replace
    steps 2–4 with two 8-minute no-target work steps and a 10-minute recovery between them. A ramp test is easier to run in a trainer app that
    controls a smart trainer in <Link to="/guides/erg-vs-slope-mode/">ERG mode</Link>.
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
    {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Enter your test result to get FTP and zones in watts.', event: 'guide_to_tool'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build the test and download it as a FIT file.', event: 'guide_to_tool'},
    {to: '/guides/ftp-and-power-zones/', label: 'FTP and power zones', why: 'What FTP is and how zones follow from it.'},
   ]}/>
  </Article>
 );
}
