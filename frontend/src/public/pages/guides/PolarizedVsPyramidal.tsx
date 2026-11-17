import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {ExampleWeeks, ModelBars} from '../../IntensityCharts';
import {POLARIZED_WEEK, PYRAMIDAL_WEEK, minutesByZone, weekMinutes} from '../../intensityDistribution';

const meta = pageMeta('/guides/polarized-vs-pyramidal-training/');
const hours = (min: number) => Math.round(min / 6) / 10;

export default function PolarizedVsPyramidal() {
 const pol = minutesByZone(POLARIZED_WEEK), pyr = minutesByZone(PYRAMIDAL_WEEK);
 const polTotal = weekMinutes(POLARIZED_WEEK);
 const polHardPct = Math.round(pol.hard / polTotal * 100);

 return (
  <Article
   meta={meta}
   lede="Polarized and pyramidal training agree on the most important thing: most of your riding should be easy. They differ in where the rest goes. Polarized puts nearly all of the harder work above threshold and very little in between; pyramidal puts more of it between tempo and threshold, with less above. Studies give polarized a small edge for VO2max over short blocks in well-trained athletes, but neither model is clearly better for race performance, and recreational riders do at least as well with pyramidal."
   outline={[
    {id: 'base', label: 'The shared base'},
    {id: 'split', label: 'Where the rest goes'},
    {id: 'evidence', label: 'What the research shows'},
    {id: 'counting', label: 'How you count'},
    {id: 'choose', label: 'Choosing for your week'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build your interval days'},
    {to: '/tools/training-load-planner/', label: 'Plan a block'},
    {to: '/tools/heart-rate-zones/', label: 'Heart rate zones'},
   ]}
   sources={[
    {label: 'Seiler, K. S. & Kjerland, G. Ø. (2006). Quantifying training intensity distribution in elite endurance athletes: is there evidence for an “optimal” distribution? Scand J Med Sci Sports 16(1), 49–56',
     href: 'https://doi.org/10.1111/j.1600-0838.2004.00418.x', note: 'the observed distribution that started the polarized model'},
    {label: 'Neal, C. M., et al. (2013). Six weeks of a polarized training-intensity distribution leads to greater physiological and performance adaptations than a threshold model in trained cyclists. J Appl Physiol 114(4), 461–471',
     href: 'https://doi.org/10.1152/japplphysiol.00652.2012'},
    {label: 'Stöggl, T. & Sperlich, B. (2014). Polarized training has greater impact on key endurance variables than threshold, high intensity, or high volume training. Front Physiol 5, 33',
     href: 'https://doi.org/10.3389/fphys.2014.00033'},
    {label: 'Rosenblat, M. A., Perrotta, A. S. & Vicenzino, B. (2019). Polarized vs. threshold training intensity distribution on endurance sport performance: a systematic review and meta-analysis of randomized controlled trials. J Strength Cond Res 33(12), 3491–3500',
     href: 'https://pubmed.ncbi.nlm.nih.gov/29863593/'},
    {label: 'Filipas, L., Bonato, M., Gallo, G. & Codella, R. (2022). Effects of 16 weeks of pyramidal and polarized training intensity distributions in well-trained endurance runners. Scand J Med Sci Sports 32(3), 498–511',
     href: 'https://doi.org/10.1111/sms.14101'},
    {label: 'Foster, C., Casado, A., Esteve-Lanao, J., Haugen, T. & Seiler, S. (2022). Polarized training is optimal for endurance athletes. Med Sci Sports Exerc 54(6), 1028–1031',
     href: 'https://doi.org/10.1249/MSS.0000000000002871'},
    {label: 'Burnley, M., Bearden, S. E. & Jones, A. M. (2022). Polarized training is not optimal for endurance athletes. Med Sci Sports Exerc 54(6), 1032–1034',
     href: 'https://pubmed.ncbi.nlm.nih.gov/35135998/'},
    {label: 'Oliveira, P. S., Boppre, G. & Fonseca, H. (2024). Comparison of polarized versus other types of endurance training intensity distribution on athletes’ endurance performance: a systematic review with meta-analysis. Sports Med 54(8), 2071–2095',
     href: 'https://doi.org/10.1007/s40279-024-02034-z'},
    {label: 'Rosenblat, M. A., et al. (2025). Which training intensity distribution intervention will produce the greatest improvements in maximal oxygen uptake and time-trial performance in endurance athletes? Sports Med 55(3), 655–673',
     href: 'https://doi.org/10.1007/s40279-024-02149-3'},
   ]}
   methodology={<p>
    The models and the three-zone definitions follow the sport-science literature listed below. The mapping to SurgeIQ Lab’s six power zones is
    approximate, because the first threshold falls at a different %FTP for each rider. The example weeks are built from the site’s example
    workouts; their minutes count work at each step’s %FTP target. We left out block periodization and the varying ways studies define
    “pyramidal”. Research on intensity distribution keeps being published, so check the newest systematic reviews before revising this guide.
    This is general information, not an individual training plan or medical advice.
   </p>}
  >
   <p>
    <strong>Health note:</strong> this is general training information, not a plan for you. If you’re new to hard efforts or have a health
    condition, check with a doctor before adding intervals.
   </p>

   <h2 id="base">Both models keep most of your training easy</h2>
   <p>
    Training intensity distribution is how your training time splits across easy, moderate and hard. Sport scientists usually describe it with
    three zones set by two physiological thresholds:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Three-zone model</th><th scope="col">Where it sits</th><th scope="col">Roughly, in SurgeIQ Lab’s power zones</th></tr></thead>
     <tbody>
      <tr><th scope="row">Zone 1, easy</th><td>Below the first lactate or ventilatory threshold</td><td>Z1–Z2, below about 75% of FTP</td></tr>
      <tr><th scope="row">Zone 2, moderate</th><td>Between the two thresholds</td><td>Z3–Z4: tempo, sweet spot and threshold</td></tr>
      <tr><th scope="row">Zone 3, hard</th><td>Above the second threshold</td><td>Z5 and up, above about 105% of FTP</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    The mapping is approximate. The first threshold sits at a different %FTP for different riders, so treat the boundaries as a guide.
    Your <Link to="/tools/heart-rate-zones/">heart rate zones</Link> or a talk test (could you hold a conversation?) are a reasonable check
    on whether a ride is truly easy.
   </p>
   <p>
    The pattern that started the debate came from watching what successful endurance athletes actually do. When Stephen Seiler and Øystein
    Kjerland logged a month of training by nationally competitive junior cross-country skiers, about three quarters of the time by heart rate
    was in zone 1, under a tenth in zone 2, and the rest in zone 3. Later studies in other sports found the same broad shape: lots of easy work
    and a smaller amount of hard work. Whether athletes then lean polarized or pyramidal, the easy base is common to both.
   </p>
   <p>
    For most self-coached riders, that base is the change that matters. Riding the easy days too hard leaves you too tired to do the hard days
    well, whatever you call your plan.
   </p>

   <h2 id="split">The models differ only in where the remaining time goes</h2>
   <p>Take a rider with six rides a week. Both versions keep four of them easy:</p>
   <ul>
    <li>
     <strong>Polarized:</strong> two hard interval days, 5 × 3 min at 110–120% FTP and 4 × 5 min at 105–110% FTP. That’s {pol.hard} minutes of
     work above threshold and almost nothing between tempo and threshold.
    </li>
    <li>
     <strong>Pyramidal:</strong> one threshold day (3 × 10 min at 95–100% FTP) and one sweet spot day (3 × 15 min at 88–94% FTP). That’s
     {' '}{pyr.moderate} minutes of work between tempo and threshold, with none above.
    </li>
   </ul>
   <ExampleWeeks/>
   <p>
    The pyramidal week has more minutes of harder riding, at a lower intensity; the polarized week has fewer, harder minutes. Researchers also
    test a <strong>threshold</strong> model, in which moderate work takes the largest share. Polarized training was designed to avoid that
    distribution, and in several head-to-head trials the threshold model has come out behind polarized.
   </p>
   <ModelBars/>

   <h2 id="evidence">The research favours polarized for VO2max, not for performance in general</h2>
   <p>
    The early trials were striking. Twelve trained cyclists improved peak power by 8% after six weeks of polarized training, against 3% after
    six weeks of threshold training (Neal et al., 2013). In a nine-week study of 48 well-trained endurance athletes, the polarized group
    improved VO2peak by about 12%, more than threshold, high-intensity-only or high-volume groups (Stöggl & Sperlich, 2014). A meta-analysis of
    the few randomized trials then available found a moderate advantage for polarized over threshold training in time trials (Rosenblat et
    al., 2019).
   </p>
   <p>Later and larger reviews are more cautious:</p>
   <ul>
    <li>Across 17 studies and 437 participants, polarized training improved VO2peak more than other distributions, mainly in interventions shorter than 12 weeks and in highly trained athletes. For the other endurance measures there was no clear difference (Oliveira et al., 2024).</li>
    <li>Pooling individual data from 13 studies and 348 athletes, the effect on VO2max depended on level: competitive athletes did better with polarized training and recreational athletes with pyramidal (Rosenblat et al., 2025).</li>
    <li>In well-trained runners over 16 weeks, every distribution improved performance. The biggest gain came from starting pyramidal and switching to polarized (Filipas et al., 2022).</li>
   </ul>
   <p>
    Researchers in the field still disagree in print about whether polarized is optimal (Foster et al., 2022; Burnley et al., 2022). Most
    studies are small and short, and most compare polarized with a threshold model rather than a pyramidal one. A fair reading: polarized is a
    sound choice for trained riders building VO2max, and the large easy base matters in either model.
   </p>

   <h2 id="counting">The percentages depend on how you count</h2>
   <p>
    “80/20” can mean two different things. Counted by <strong>sessions</strong>, it means about four easy rides for every hard one. Counted
    by <strong>minutes in each zone</strong>, a polarized week usually shows far less than 20% above threshold, because an interval session
    also includes a warmup, recoveries and a cooldown. In the example polarized week, {pol.hard} minutes is about {polHardPct}% of
    {' '}{hours(polTotal)} hours, even though two of the six rides are hard.
   </p>
   <p>
    Heart rate and power also disagree. Heart rate lags during short intervals, so it undercounts hard minutes and overcounts moderate ones;
    power shows every surge. Compare weeks using the same measure each time, and judge each session by what it was meant to be.
   </p>

   <h2 id="choose">Choose by your hours and your point in the season</h2>
   <p>There isn’t one right split. Coaches commonly decide like this:</p>
   <ul>
    <li>
     With about 5 hours a week or fewer, easy riding fills a short week quickly. Many riders get more from one or two moderate sessions, such
     as sweet spot, than from a strict polarized split. The <Link to="/guides/sweet-spot-training/">sweet spot guide</Link> explains why it suits
     limited time.
    </li>
    <li>With more hours, the extra time goes into easy volume, and two hard interval days a week becomes a sound polarized structure for a trained rider.</li>
    <li>
     Through a season, many plans run pyramidal in base and build phases, then shift towards polarized in the weeks before a target event,
     the sequence that did best in the Filipas study. See <Link to="/guides/season-periodization/">planning a season</Link> for the phases.
    </li>
   </ul>
   <p>
    Whichever you pick, keep the easy days easy and give the hard days enough recovery around them. Build the sessions in
    the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link>, and use
    the <Link to="/tools/training-load-planner/" data-track="guide_to_tool">training load planner</Link> to check that a block includes
    easier weeks.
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
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build the interval or sweet spot sessions for your week.', event: 'guide_to_tool'},
    {to: '/tools/training-load-planner/', label: 'Training load planner', why: 'Check a block has easier weeks.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'What each session type is for.'},
   ]}/>
  </Article>
 );
}
