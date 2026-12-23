import React, {useMemo} from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import LoadChart from '../../LoadChart';
import {SEASON, seasonDays, seasonWeeks} from '../../trainingLoad';

const meta = pageMeta('/guides/season-periodization/');
const h = (hours: number) => Math.round(hours * 10) / 10;
const signed = (v: number) => { const r = Math.round(v); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r); };

export default function SeasonPeriodization() {
 const weeks = useMemo(seasonWeeks, []);
 const days = useMemo(seasonDays, []);
 const build = weeks.filter(w => w.phase === 'Build');
 const buildHours = Math.max(...build.map(w => w.hours));
 const [taper1, taper2] = weeks.filter(w => w.phase === 'Taper');
 const endOf = (week: number) => days[week * 7 - 1];
 const end = endOf(16), beforeTaper = endOf(14);

 return (
  <Article
   meta={meta}
   lede="Plan backwards from your event. Start with a long base of mostly easy riding, then a build phase that shifts the hard work towards what the event demands, then a taper of about two weeks that cuts training volume by roughly half while keeping some intensity. Put an easier week every three or four weeks throughout. This structure, called periodization, is a framework for arranging training, not a fixed formula, so adjust it as you see how you respond."
   outline={[
    {id: 'backwards', label: 'Work backwards'},
    {id: 'base', label: 'Base'},
    {id: 'build', label: 'Build'},
    {id: 'taper', label: 'Taper'},
    {id: 'adjust', label: 'Easier weeks'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/training-load-planner/', label: 'Plan a block'},
    {to: '/tools/workout-builder/', label: 'Build the sessions'},
   ]}
   sources={[
    {label: 'Bosquet, L., Montpetit, J., Arvisais, D. & Mujika, I. (2007). Effects of tapering on performance: a meta-analysis. Med Sci Sports Exerc 39(8), 1358–1365',
     href: 'https://doi.org/10.1249/mss.0b013e31806010e0', note: 'a two-week taper cutting volume 41–60% with intensity and frequency kept'},
    {label: 'Mujika, I. & Padilla, S. (2003). Scientific bases for precompetition tapering strategies. Med Sci Sports Exerc 35(7), 1182–1187',
     href: 'https://doi.org/10.1249/01.MSS.0000074448.73931.11', note: 'keep intensity, cut volume, and taper progressively rather than in one step'},
    {label: 'Rønnestad, B. R., Hansen, J. & Ellefsen, S. (2014). Block periodization of high-intensity aerobic intervals provides superior training effects in trained cyclists. Scand J Med Sci Sports 24(1), 34–42',
     href: 'https://doi.org/10.1111/j.1600-0838.2012.01485.x'},
    {label: 'Issurin, V. B. (2010). New horizons for the methodology and physiology of training periodization. Sports Med 40(3), 189–206',
     href: 'https://doi.org/10.2165/11319770-000000000-00000'},
    {label: 'Kiely, J. (2018). Periodization theory: confronting an inconvenient truth. Sports Med 48(4), 753–764',
     href: 'https://doi.org/10.1007/s40279-017-0823-y'},
   ]}
   methodology={<p>
    The phases follow the traditional periodization model as described in the sport-science literature, with its limits noted. The taper
    guidance comes from a meta-analysis and a review of tapering studies in competitive athletes; individual responses vary. The 16-week season
    is a worked example run through SurgeIQ Lab’s load model (daily load = hours × intensity² × 100, with 42- and 7-day averages for fitness
    and fatigue), not a prescription. Easier-week patterns and race priorities are common coaching practice rather than findings from a single
    study. The 12-week plan limit describes SurgeIQ Lab as of November 2026; recheck it if plan lengths change. This is general information,
    not an individual training plan or medical advice.
   </p>}
  >
   <p>
    <strong>Health note:</strong> this is general training information, not a plan for you. If you’re new to structured training or have a
    health condition, check with a doctor before increasing your training.
   </p>

   <h2 id="backwards">Start from the event date and count backwards</h2>
   <p>
    Each phase sets up the next, so the plan is easiest to build from the end. Take a rider with a road race 16 weeks away, riding about
    {' '}{SEASON.hours} hours a week:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Weeks</th><th scope="col">Phase</th><th scope="col">Main aim</th></tr></thead>
     <tbody>
      <tr><td className="num">1–8</td><th scope="row">Base</th><td>Aerobic volume: mostly easy riding, some tempo or sweet spot</td></tr>
      <tr><td className="num">9–14</td><th scope="row">Build</th><td>Event-specific intervals: threshold, VO2max and race-like surges</td></tr>
      <tr><td className="num">15–16</td><th scope="row">Taper</th><td>Less volume, short sharp efforts, arrive fresh</td></tr>
     </tbody>
    </table>
   </div>
   <LoadChart days={days} phases={SEASON.phases}
    label={`A 16-week season: fitness climbs through base and build to ${Math.round(beforeTaper.fitness)} by week 14. In the two-week taper, fatigue falls faster than fitness and form goes from ${signed(beforeTaper.form)} to ${signed(end.form)} for race day. Use the left and right arrow keys to read each day; the table below lists the weekly values.`}
    caption={`An example season run through SurgeIQ Lab’s load model, not real data. Base grows from ${SEASON.hours} to ${h(buildHours)} hours with an easy week every fourth week; build holds that level at a higher intensity; the taper cuts it by 40% and then 60%. Form goes from ${signed(beforeTaper.form)} at the end of the build to ${signed(end.form)} on race week.`}/>
   <p>
    Phase lengths stretch or shrink with the time you have. With fewer weeks, the base shortens first; the taper stays about the same. With a
    longer runway, the base gets longer or the season holds two cycles, each ending in its own event.
   </p>
   <p>
    SurgeIQ Lab’s training plans, part of the <Link to="/accounts/">free accounts</Link> (invite-only for now), run up to 12 weeks, so a
    16-week season would be two plans back to back: one for base, one for build and taper.
   </p>

   <h2 id="base">Base builds aerobic fitness with mostly easy volume</h2>
   <p>
    Base is usually the longest phase, because aerobic fitness takes weeks to build and supports everything that follows. Most of the riding
    is easy and steady, with long rides on the weekend. Moderate work, such as tempo or <Link to="/guides/sweet-spot-training/">sweet
    spot</Link>, adds training load without the recovery cost of hard intervals, which is why many base phases lean pyramidal. A few short
    efforts above threshold keep the top end from going stale.
   </p>
   <p>
    Volume rises gradually through the base, with an easier week after every two or three harder ones.
    The <Link to="/tools/training-load-planner/" data-track="guide_to_tool">training load planner</Link> shows how fitness, fatigue and form
    respond to a base block before you ride it.
   </p>

   <h2 id="build">Build shifts the hard work towards what your event demands</h2>
   <p>In the build phase, the total hours usually level off and the hard sessions change to match the event:</p>
   <ul>
    <li><strong>Criteriums and short road races:</strong> repeated short surges above threshold, such as 30-second to 2-minute efforts with little recovery. See <Link to="/guides/road-race-vs-criterium/">road race vs criterium</Link>.</li>
    <li><strong>Hilly road races and gran fondos:</strong> threshold and VO2max intervals of 3 to 20 minutes, plus long rides with climbs paced as in the event. See <Link to="/guides/pacing-a-climb/">pacing a climb</Link>.</li>
    <li><strong>Time trials:</strong> long threshold efforts in the position you’ll race in.</li>
   </ul>
   <p>
    Two or three hard sessions a week is common, with easy days between them. Some coaches concentrate the hard work instead. In one study,
    trained cyclists who did five high-intensity sessions in a single week, then one a week for three weeks, improved VO2max more than a group
    spreading the same sessions at two a week (Rønnestad et al., 2014). That was one small 4-week study, so treat block periodization as an
    option to try, not a rule.
   </p>

   <h2 id="taper">The taper cuts volume, not intensity, for about two weeks</h2>
   <p>
    A taper reduces training before an event so fatigue falls while fitness holds. The research is consistent on how. A meta-analysis of 27
    studies of competitive athletes found the largest performance gains from a taper of about two weeks in which training volume drops by
    41–60%, with intensity and frequency left unchanged (Bosquet et al., 2007). An earlier review found the same pattern and that a gradual
    reduction works better than a single sharp cut (Mujika & Padilla, 2003).
   </p>
   <p>For the example rider, whose build weeks reach {h(buildHours)} hours, that could look like this:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th scope="col">Week</th><th scope="col">Hours</th><th scope="col">What changes</th></tr></thead>
     <tbody>
      <tr><th scope="row">2 weeks out</th><td className="num">about {h(taper1.hours)} (−{Math.round(SEASON.taperCuts[0] * 100)}%)</td><td>Shorter rides; keep one or two interval sessions, with fewer and shorter reps</td></tr>
      <tr><th scope="row">Race week</th><td className="num">about {h(taper2.hours)} (−{Math.round(SEASON.taperCuts[1] * 100)}%)</td><td>Short rides, a few race-pace openers early in the week, an easy day before the race</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    Cutting intensity as well as volume is the common mistake: the legs feel flat on race day. Keep a few short, hard efforts so the body stays
    used to race pace. The <Link to="/guides/training-load-fitness-fatigue/">training load guide</Link> explains why a taper lifts form:
    fatigue falls within days, while fitness takes weeks to fade.
   </p>

   <h2 id="adjust">Easier weeks run through every phase, and the plan should bend</h2>
   <p>
    Every phase needs lighter weeks. A common pattern is two or three harder weeks followed by one easier week, with volume cut by roughly a
    third to a half. The <Link to="/guides/recovery-in-training-plans/">recovery guide</Link> covers how to use them. Plan an easier few days
    after a hard race, too. For a longer break, such as the off-season, see <Link to="/guides/time-off-cycling/">how much fitness you lose</Link>.
   </p>
   <p>
    A season plan is a hypothesis about how you’ll respond. Sport scientists have questioned how rigidly traditional periodization should be
    applied, because the theory was built on assumptions about stress and adaptation that research has since moved past (Issurin, 2010;
    Kiely, 2018). In practice, keep the phases and the event date fixed, and adjust the weeks inside them. Move or shorten sessions when life
    adds stress, and add an easier week early if you’re struggling to recover.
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
    {to: '/tools/training-load-planner/', label: 'Training load planner', why: 'See how a base or build block affects fitness and form.', event: 'guide_to_tool'},
    {to: '/guides/polarized-vs-pyramidal-training/', label: 'Polarized vs pyramidal training', why: 'How to split intensity within a week.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Build the sessions for each phase.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
