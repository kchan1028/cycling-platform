import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/berkeley-omnium/');

// The race's own site is the primary source; this guide adds the training angle.
const OMNIUM = 'https://berkeleyomnium.com';
const Omnium = ({path = '/', children}: {path?: string; children: React.ReactNode}) => (
 <a href={OMNIUM + path} rel="noopener">{children}</a>
);

export default function BerkeleyOmnium() {
 return (
  <Article
   meta={meta}
   lede={<>Every spring the <Omnium>Berkeley Omnium</Omnium> asks riders to do two very different things on back-to-back days: survive the
    climbs of the Berkeley Hills Road Race, then race elbow to elbow through the Berkeley Streets Criterium. Here is what each race is,
    where it came from, and how to train for the weekend.</>}
   outline={[
    {id: 'omnium', label: 'What the Omnium is'},
    {id: 'hills', label: 'Berkeley Hills Road Race'},
    {id: 'streets', label: 'Berkeley Streets Criterium'},
    {id: 'racing', label: 'What racers can expect'},
    {id: 'training', label: 'Training for the weekend'},
    {id: 'watching', label: 'Watching the races'},
    {id: 'community', label: 'Juniors, collegiate, women and volunteers'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/climb-calculator/', label: 'Climb calculator for the Three Bears'},
    {to: '/tools/workout-builder/', label: 'Build crit and climbing workouts'},
    {to: '/tools/power-zones/', label: 'Your zones in watts'},
   ]}
   sources={[
    {label: 'Berkeley Omnium: official race site', href: OMNIUM, note: 'races, course, categories, 2026 purse and community impact'},
    {label: 'Berkeley Omnium: History of the Berkeley Hills Road Race', href: `${OMNIUM}/berkeley-hills-road-race/history`},
    {label: 'Berkeley Bicycle Club: About', href: 'https://berkeleybikeclub.org/about'},
    {label: 'Cycling West: Obituary, Peter Rich 1940 to 2023', href: 'https://www.cyclingwest.com/community/obituary-peter-rich-1940-2023-founder-of-berkeleys-velo-sport-and-so-much-more/'},
    {label: 'Cycling West: East Bay’s Three Bears and Briones', href: 'https://www.cyclingwest.com/rides-and-trails/road-cycling-routes/east-bays-three-bears-and-briones/'},
   ]}
   methodology={<p>
    Race facts come from the organizer, the Berkeley Bicycle Club, and the sources above. We don’t state 2027 schedules, categories or
    fees until the organizer publishes them; check <Omnium>berkeleyomnium.com</Omnium> for the current details. Training suggestions are
    general examples built on SurgeIQ Lab’s <Link to="/guides/ftp-and-power-zones/">power zones</Link>, not a plan for any individual rider.
   </p>}
  >
   <h2 id="omnium">What the Berkeley Omnium is</h2>
   <p>
    In cycling, an omnium is a competition made of several races, with each rider’s results combined into one overall standing. The
    Berkeley Omnium, organized by the <a href="https://berkeleybikeclub.org/" rel="noopener">Berkeley Bicycle Club</a>, joins a historic road
    race and a downtown criterium into a single weekend. The 2027 edition is April 17–18, 2027.
   </p>
   <p>
    The pairing is what makes it interesting. A pure climber can win the road race and lose the overall in the crit; a sprinter who hangs on
    over the hills has a real chance on Day 2. <Link to="/guides/road-race-vs-criterium/">Road race vs criterium</Link> explains why the two
    formats reward such different riders.
   </p>

   <h2 id="hills">The Berkeley Hills Road Race</h2>
   <p>
    The Berkeley Hills Road Race, often shortened to BHRR, is Day 1 and the older of the two races by decades. Peter Rich, a Bay Area racer
    who went on to compete in Italy and Belgium, promoted the first edition in 1957, and Bob Best won it. In 1979 Velo Club Berkeley and
    the Berkeley Wheelmen merged to form the Berkeley Bicycle Club, which has organized the race ever since.
   </p>
   <p>
    Generations of Bay Area racers have measured themselves on these hills, and some went a long way. Jonathan Boyer won in 1979, two years
    before he became the first American to ride the Tour de France. Olympic speed skating champion Eric Heiden won in 1983. Luke Lamperti won
    in 2019 and turned pro in 2021. When COVID-19 cancelled the 2020 race, riders took on the climbs in two virtual rounds on Strava instead,
    and the race returned in 2022 as Day 1 of the first Berkeley Omnium. The 2026 race was the 70th edition.
   </p>
   <h3>The course: the Three Bears</h3>
   <p>
    The race loops over the Three Bears — Baby Bear, Mama Bear and Papa Bear — on Bear Creek Road near Orinda, climbs that many East Bay
    riders know from weekend rides. The organizer lists each lap at 18.76 miles with 759 feet of climbing, and the climbs come around again
    every lap. Cycling West puts the back side of Papa Bear at 2.1 miles, and that’s where the race is typically decided: riders who have
    been hanging on finally come off, and whoever can still attack there usually wins.
   </p>
   <p>
    <Omnium path="/berkeley-hills-road-race">The Berkeley Hills Road Race page</Omnium> has the course map and Strava route, and the full
    story, with every winner since 1957, is in the <Omnium path="/berkeley-hills-road-race/history">Berkeley Hills Road Race history</Omnium>.
   </p>

   <h2 id="streets">The Berkeley Streets Criterium</h2>
   <p>
    Day 2 moves the racing into the city. The Berkeley Streets Criterium, often just called Berkeley Streets, is raced on a closed circuit
    along Berkeley Way and McGee Avenue beside Ohlone Park. Laps are short, the corners come quickly, and the bunch stays together lap after
    lap until someone gets away or the whole field sprints for the line.
   </p>
   <p>
    It is also the most social day of the weekend. In 2026 a kids clinic and a kids race ran alongside the adult fields. See the
    <Omnium path="/berkeley-streets-criterium"> Berkeley Streets Criterium course and race-day details</Omnium>.
   </p>

   <h2 id="racing">What racers can expect</h2>
   <p>
    Both races are USA Cycling sanctioned and run under the Northern California Nevada Cycling Association (NCNCA), with registration on
    BikeReg. In 2026 the fields were Elite (Cat 1/2/3/4), Novice (Cat 5, new racers welcome), Collegiate, Women (combined and categorized)
    and Junior (age-appropriate distances). The 2026 Pro/1/2 races paid a $10,000 cash purse, split equally between the men’s and women’s
    fields. 2027 categories and fees will be posted with registration.
   </p>
   <p>
    The weekend rewards all-rounders. You need the endurance and climbing to stay in contention on the Three Bears, then enough snap on
    tired legs to hold position through a crit the next day. To see where the weekend falls among the region’s other races, check the
    <Link to="/guides/norcal-race-calendar/"> Northern California road race calendar</Link>.
   </p>

   <h2 id="training">Training for the weekend</h2>
   <h3>Day 1: repeated climbs</h3>
   <p>
    A hilly road race is decided by how much you have left on the last climb, not the first. That makes sustained power the priority:
    threshold intervals for the long efforts, VO2max intervals for the harder moments when the pace lifts on a climb, and plenty of
    endurance riding so that the late laps don’t empty the tank. Practise eating and drinking on the bike during long rides; a road race
    is long enough that fuelling matters.
   </p>
   <WorkoutFigure structure={EXAMPLES.threshold.structure} caption="Threshold 3 × 10: the kind of sustained, evenly paced effort a long climb asks for."/>
   <p>
    Pacing the climbs matters as much as fitness. Look up the Papa Bear segment on Strava, enter its length and average gradient in the
    <Link to="/tools/climb-calculator/" data-track="guide_to_tool"> climb calculator</Link>, and see what your threshold power means in
    minutes and W/kg. Knowing how long an effort lasts makes it easier to judge whether you can follow a move or should ride your own pace.
   </p>
   <h3>Day 2: surges and the sprint</h3>
   <p>
    A criterium repeats short, very hard efforts out of every corner, then finishes with a sprint. Short repeated surges and sprint work
    prepare you for that, and group rides are the best place to get comfortable riding close to other riders. The
    <Link to="/tools/workout-builder/" data-track="guide_to_tool"> workout builder</Link> includes a “Crit surges” example you can adjust and
    download as a FIT file.
   </p>
   <h3>Back to back</h3>
   <p>
    The hardest part of an omnium is the second day. Recovery between the two races — eating, rehydrating, an easy spin and sleep — does as
    much for your crit as any interval. In the weeks before, a harder ride followed by a shorter, sharper one the next day is a useful
    rehearsal. <Link to="/guides/recovery-in-training-plans/">How recovery fits into a training plan</Link> covers the principle.
   </p>
   <p>
    Preparing for your first race or a first Omnium? Coaches in the race’s community are listed on the
    <Omnium path="/community/coaching"> Berkeley Omnium coaching and racer development page</Omnium>.
   </p>

   <h2 id="watching">Watching the races</h2>
   <p>
    Both days are free to watch. The criterium is the easy one: stand at a corner to see the field brake, lean and sprint away, then
    move to the finish line for the last laps. The road race is spread over a long loop in the hills, so you see the riders once a lap and
    read the race from who is still together.
   </p>

   <h2 id="community">Juniors, collegiate, women and volunteers</h2>
   <p>
    <strong>Juniors.</strong> A portion of every entry fee goes to six East Bay NICA high school cycling teams: $21,000 in 2025 and $28,610
    in 2026. The Berkeley Bicycle Club also runs a junior program. See
    <Omnium path="/community/juniors"> junior cycling at the Berkeley Omnium</Omnium> and the Omnium’s
    <Omnium path="/impact"> community impact</Omnium>.
   </p>
   <p>
    <strong>Collegiate racers.</strong> Collegiate racing joined the Omnium in 2026, giving Cal Cycling and other university programs a field
    at both races. See <Omnium path="/collegiate">collegiate racing at the Berkeley Omnium</Omnium>.
   </p>
   <p>
    <strong>Women.</strong> Women race both days, and in 2026 the Pro/1/2 purse was split equally between the women’s and men’s races.
    Proceeds also supported Women’s On Track, hosted by Eclipse Racing. See
    <Omnium path="/#womens-racing"> how the Omnium invests in women’s racing</Omnium>.
   </p>
   <p>
    <strong>Clubs, teams and volunteers.</strong> Clubs fill the start lines and staff the course. Course marshals, registration, results and
    timing, follow cars and setup crews are volunteers, and most roles need no racing experience. Meet the
    <Omnium path="/community/teams"> teams of the Berkeley Omnium</Omnium> or
    <Omnium path="/volunteer"> volunteer at the Berkeley Omnium</Omnium>.
   </p>

   <section aria-labelledby="faq">
    <h2 id="faq">Berkeley Omnium questions</h2>
    {meta.faq!.map(item => (
     <React.Fragment key={item.q}>
      <h3>{item.q}</h3>
      <p>{item.a}</p>
     </React.Fragment>
    ))}
   </section>

   <NextSteps items={[
    {to: '/guides/road-race-vs-criterium/', label: 'Road race vs criterium', why: 'How the two days differ, and how to train for each.'},
    {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'What your watts mean on the Three Bears.', event: 'guide_to_tool'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'The workouts behind climbing fitness.'},
   ]}/>
  </Article>
 );
}
