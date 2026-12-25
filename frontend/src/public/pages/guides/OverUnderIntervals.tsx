import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {
 BLOCKS, BLOCK_MINUTES, EXAMPLE_FTP, OVER, RECOVERY_MINUTES, STEP_MINUTES, TABLE_FTPS, UNDER, WIDE_OVER, WIDE_UNDER,
 blockLoads, normalizedExtraPct, overUnderSession, sessionMinutes, watts,
} from '../../overUnders';

const meta = pageMeta('/guides/over-under-intervals/');

export default function OverUnderIntervals() {
 const loads = blockLoads();
 const minutes = sessionMinutes();

 return (
  <Article
   meta={meta}
   lede={<>An over-under interval alternates short blocks just below and just above your FTP with no rest between them. The common
    version is {STEP_MINUTES} minutes at {UNDER}% of FTP, then {STEP_MINUTES} minutes at {OVER}%, repeated for 8 to 12 minutes, so the whole
    block averages about FTP. Coaches use over-unders to practise holding threshold power while the pace keeps changing, as it does in a race.</>}
   outline={[
    {id: 'what', label: 'What an over-under is'},
    {id: 'targets', label: 'How hard to go'},
    {id: 'why', label: 'Why coaches use them'},
    {id: 'progress', label: 'How to build and progress them'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build an over-under workout'},
    {to: '/tools/power-zones/', label: 'Your threshold zone in watts'},
   ]}
   sources={[
    {label: 'TrainerRoad: Over-Under Intervals & Workouts: The Science Behind Them and Tips for Success',
     href: 'https://www.trainerroad.com/blog/over-under-intervals-the-science-behind-them-and-tips-for-success/',
     note: 'the common 2 min 95% / 2 min 105% format and the lactate rationale coaches give'},
    {label: 'Palmer GS, Borghouts LB, Noakes TD, Hawley JA. Metabolic and performance responses to constant-load vs. variable-intensity exercise in trained cyclists. J Appl Physiol. 1999;87(3):1186–1196',
     href: 'https://doi.org/10.1152/jappl.1999.87.3.1186', note: 'same average power, higher blood lactate when the power varied'},
    {label: 'Bossi AH, Mesquida C, Passfield L, Rønnestad BR, Hopker JG. Optimizing interval training through power-output variation within the work intervals. Int J Sports Physiol Perform. 2020;15(7):982–989',
     href: 'https://doi.org/10.1123/ijspp.2019-0260', note: 'varied power inside VO2max intervals kept cyclists near VO2max for longer'},
    {label: 'Brooks GA. The science and translation of lactate shuttle theory. Cell Metab. 2018;27(4):757–785',
     href: 'https://doi.org/10.1016/j.cmet.2018.03.008', note: 'lactate as a fuel the body makes and uses all the time'},
   ]}
   methodology={<p>
    Built from the common coaching format (TrainerRoad’s over-under article, read to confirm the structure and the rationale) and three
    studies checked on Europe PMC. Palmer et al. and Bossi et al. compared varied and steady power at the same average; neither used the
    threshold over-under format, and the guide says so. Brooks is a review of lactate as a fuel. No study directly compares over-unders with
    steady threshold intervals for long-term gains, so this guide promises no outcome. Targets are FTP × percentage, rounded to whole watts.
    Loads use the same estimate as the <Link to="/tools/workout-builder/">workout builder</Link> (hours × intensity² × 100 per step), and the
    normalized power figure is the fourth-power mean of the two targets.
   </p>}
  >
   <h2 id="what">An over-under swaps between just below and just above FTP without a break</h2>
   <p>A classic session looks like this:</p>
   <p><code>{BLOCKS} × {BLOCK_MINUTES} min ({BLOCK_MINUTES / (2 * STEP_MINUTES)} × [{STEP_MINUTES} min @ {UNDER}% FTP / {STEP_MINUTES} min
    @ {OVER}% FTP]) / {RECOVERY_MINUTES} min easy</code></p>
   <p>
    Each {BLOCK_MINUTES}-minute block has three “unders” and three “overs” back to back. You recover only between the blocks. With a warmup
    and cooldown it takes about {minutes} minutes.
   </p>
   <WorkoutFigure structure={overUnderSession()}
    caption={<>{BLOCKS} × {BLOCK_MINUTES} min over-unders: six {STEP_MINUTES}-minute steps alternating {UNDER}% and {OVER}% of FTP, then
     {' '}{RECOVERY_MINUTES} minutes easy. The block averages FTP but never sits there.</>}/>
   <p>
    The difference from a steady threshold interval is the swing. A steady {BLOCK_MINUTES} minutes at FTP asks you to hold one number. An
    over-under asks you to go over, settle back without stopping, and go over again, while you are already near your limit.
   </p>

   <h2 id="targets">Set the unders at {WIDE_UNDER}–{UNDER}% and the overs at {OVER}–{WIDE_OVER}% of FTP</h2>
   <p>
    Most plans use {UNDER}% and {OVER}%. Some coaches widen the gap to about {WIDE_UNDER}% and {WIDE_OVER}% to make each change bigger.
    Either way, the overs and unders average out near 100%, which keeps the block at threshold. With an FTP of {EXAMPLE_FTP} W, the unders
    are {watts(UNDER)} W and the overs {watts(OVER)} W; the wider version is {watts(WIDE_UNDER)} W and {watts(WIDE_OVER)} W.
   </p>
   <div className="table-scroll">
    <table>
     <caption>Over-under targets for three FTPs</caption>
     <thead><tr><th>FTP</th><th>Under {WIDE_UNDER}%</th><th>Under {UNDER}%</th><th>Over {OVER}%</th><th>Over {WIDE_OVER}%</th></tr></thead>
     <tbody>
      {TABLE_FTPS.map(f => (
       <tr key={f}>
        <td className="nowrap">{f} W</td>
        {[WIDE_UNDER, UNDER, OVER, WIDE_OVER].map(p => <td key={p} className="nowrap">{watts(p, f)} W</td>)}
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    For any other FTP, the <Link to="/tools/power-zones/" data-track="guide_to_tool">power zone calculator</Link> shows your threshold zone in
    watts. The targets are only 5 to 10% either side of FTP, so the session depends on your FTP being right. If it’s set too high, the overs
    are really VO2max efforts and the unders are threshold work with no relief, and the third block usually falls apart. If it’s set too low,
    the session turns into <Link to="/guides/sweet-spot-training/">sweet spot</Link> with a few surges. A
    recent <Link to="/guides/ftp-test/">FTP test</Link>, or a result you have matched in steady threshold intervals, is the starting point.
   </p>

   <h2 id="why">Coaches use them for changes of pace at threshold; the lactate explanation is less certain</h2>
   <p>
    The common explanation is that the overs make lactate faster than you can use it, and the unders, still hard, teach your body to clear it
    without resting. Lactate isn’t a waste product: muscles and other tissues use it as fuel all the time (Brooks, 2018). So the idea is
    reasonable. No study has tested over-unders in this threshold format against steady intervals, though, so treat the clearance claim as
    coaching reasoning rather than a measured result.
   </p>
   <p>What the research does show is that changing the power changes the ride, even when the average stays the same:</p>
   <ul>
    <li>
     <strong>Same average power, different response.</strong> In Palmer and colleagues’ study, trained cyclists rode 140 minutes either
     steady or at varying power with the same average. Blood lactate was higher in the varied ride, and the muscles used their fuel
     differently, while oxygen uptake, heart rate and perceived effort were about the same.
    </li>
    <li>
     <strong>Varying power inside hard intervals.</strong> Bossi and colleagues had well-trained cyclists do VO2max intervals with the same
     average power, either steady or varied within each interval. The varied version kept them above 90% of VO2max for longer, without
     higher lactate or perceived effort.
    </li>
   </ul>
   <p>
    Neither study used the {UNDER}/{OVER} format, so neither shows that over-unders make you faster than steady threshold work. They do show
    that a ride with surges isn’t the same as a steady ride at its average.
   </p>
   <p>
    The summary numbers miss this. The estimated load for {BLOCKS} × {BLOCK_MINUTES} minutes of {UNDER}/{OVER} over-unders is
    about {loads.overUnder}, the same as {BLOCKS} × {BLOCK_MINUTES} minutes steady at FTP ({loads.steady}).
    {' '}<Link to="/guides/normalized-power/">Normalized power</Link> is only about {normalizedExtraPct()}% higher. What the swings add is
    practice: going over threshold and coming back without stopping, which is what attacks, short climbs and pulls in a group ask of you.
   </p>

   <h2 id="progress">Progress by making the blocks or the overs longer, not the overs harder</h2>
   <p>
    Start where steady threshold intervals already feel controlled. If you can’t yet hold 2 × 15 minutes at 95–100% of FTP, sweet spot work
    is the better step first.
   </p>
   <ol>
    <li>Start short: 3 × 8 minutes (two rounds of 2 min under / 2 min over) with 5 minutes easy between.</li>
    <li>Lengthen the blocks: move to 3 × 12, then 2 × 16 or 3 × 16.</li>
    <li>Give the overs a bigger share: go from 2 min under / 2 min over to 1 min under / 2 min over. That raises the share of time above
     FTP from half to two-thirds without raising any target.</li>
    <li>Then, if you need it, widen the gap to {WIDE_UNDER}% and {WIDE_OVER}%.</li>
   </ol>
   <p>
    Change one thing at a time, and stop the session if your power on the overs drops more than a few percent. A failed over-under is
    usually a sign that FTP is set too high, or that you’re tired, not that you need to try harder. Over-unders are hard sessions: most
    plans use one a week at most and put easy days around them (see <Link to="/guides/recovery-in-training-plans/">recovery in training
    plans</Link>).
   </p>
   <p>
    In the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link>, add one repeat block with six alternating
    work steps and a recovery step, and set it to {BLOCKS}. Enter your FTP to see the targets in watts, then download the FIT file for your
    bike computer. Indoors, <Link to="/guides/erg-vs-slope-mode/">ERG mode</Link> handles the {STEP_MINUTES}-minute changes well; outdoors,
    choose a road where you can hold power without stopping.
   </p>
   <p>
    <strong>In SurgeIQ Lab.</strong> Ride review overlays the planned targets on your power trace for each interval, so you can see whether
    the overs held or faded in the last block. That is part of SurgeIQ Lab <Link to="/accounts/">accounts</Link>; that page says what’s
    available.
   </p>
   <p className="small">
    Over-unders are near-maximal work. This guide is general training information, not a plan for you. If you have a heart condition, are
    returning from illness or injury, or get chest pain, dizziness or unusual breathlessness, stop and see a doctor before doing hard intervals.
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
    {to: '/guides/sweet-spot-training/', label: 'Sweet spot training', why: 'The steady step before over-unders.'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'Where threshold work fits among the session types.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build the session and download it as a FIT file.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
