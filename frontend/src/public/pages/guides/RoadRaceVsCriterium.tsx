import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps, WorkoutFigure} from '../../components';
import {pageMeta} from '../../site';
import {EXAMPLES} from '../../training-data';

const meta = pageMeta('/guides/road-race-vs-criterium/');

export default function RoadRaceVsCriterium() {
 return (
  <Article
   meta={meta}
   lede="A road race is a long day over open roads, and hills break the field apart. A criterium is many fast laps of a short circuit, where the bunch stays together and every corner means another surge. They reward different riders, and they call for different training."
   outline={[
    {id: 'glance', label: 'At a glance'},
    {id: 'road', label: 'What a road race is like'},
    {id: 'crit', label: 'What a criterium is like'},
    {id: 'train-road', label: 'Training for road races'},
    {id: 'train-crit', label: 'Training for criteriums'},
    {id: 'both', label: 'Racing both: the omnium'},
    {id: 'first', label: 'Choosing a first race'},
   ]}
   tools={[
    {to: '/tools/workout-builder/', label: 'Build crit surges and threshold sessions'},
    {to: '/tools/climb-calculator/', label: 'Pace a climb'},
    {to: '/tools/power-zones/', label: 'Your zones in watts'},
   ]}
   sources={[
    {label: 'Allen, H. & Coggan, A. — Training and Racing with a Power Meter (VeloPress)', note: 'power levels referenced for intensity ranges'},
    {label: 'Berkeley Omnium: official race site', href: 'https://berkeleyomnium.com', note: 'the Berkeley Hills Road Race and Berkeley Streets Criterium examples'},
   ]}
   methodology={<p>
    Intensities use SurgeIQ Lab’s zone boundaries (see <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link>). The workouts are
    typical examples, not prescriptions; the right mix depends on your goal, history and available time.
   </p>}
  >
   <h2 id="glance">At a glance</h2>
   <div className="table-scroll">
    <table>
     <thead><tr><th></th><th>Road race</th><th>Criterium</th></tr></thead>
     <tbody>
      <tr><td><strong>Course</strong></td><td>Long loop or point to point on open roads</td><td>Short closed circuit, often a mile or less, raced many times</td></tr>
      <tr><td><strong>Length</strong></td><td>A set distance, often hours of racing</td><td>Usually a set time, then a countdown of laps</td></tr>
      <tr><td><strong>Race shape</strong></td><td>The field splits apart on climbs and through attrition</td><td>The bunch stays together; breakaways are hard to hold</td></tr>
      <tr><td><strong>Power demand</strong></td><td>Sustained efforts near and above FTP, repeated on each climb</td><td>Repeated short surges well above FTP, then a sprint</td></tr>
      <tr><td><strong>Key skills</strong></td><td>Climbing, pacing, descending, fuelling</td><td>Cornering, positioning, pack skills, a fast finish</td></tr>
      <tr><td><strong>Example</strong></td><td>The <a href="https://berkeleyomnium.com/berkeley-hills-road-race" rel="noopener">Berkeley Hills Road Race</a></td><td>The <a href="https://berkeleyomnium.com/berkeley-streets-criterium" rel="noopener">Berkeley Streets Criterium</a></td></tr>
     </tbody>
    </table>
   </div>

   <h2 id="road">What a road race is like</h2>
   <p>
    Road racing is the oldest form of bike racing. Everyone starts together and races a set distance over public roads, often a large loop
    ridden several times, and the first rider across the line wins. Races are long enough that nobody can go flat out the whole way, so the
    day is about spending energy carefully.
   </p>
   <p>
    Riding in someone’s draft saves a lot of energy, which is why the field travels as a group and why a solo attack on flat roads rarely
    survives. Climbs change that: speed drops, drafting matters far less, and the strongest climbers can ride away. A hilly road race loses
    riders on every climb until only a small group is left to fight for the finish. The Berkeley Hills Road Race, raced since 1957 over the
    Three Bears near Orinda, is a classic example: it is typically decided on the last trip up Papa Bear.
   </p>

   <h2 id="crit">What a criterium is like</h2>
   <p>
    A criterium, or crit, compresses racing into a short circuit of city streets. Riders pass the start-finish line every couple of minutes,
    and most crits are raced for a set time, with officials counting down the final laps. Primes (prizes for winning a particular lap) and
    attacks keep the pace high throughout.
   </p>
   <p>
    The defining feature is the corners. The bunch brakes into every turn and sprints out of it to close the gaps, so a crit is dozens of
    short, hard efforts rather than one long one. Riders near the front spend far less energy than riders stuck at the back, and in the
    final laps teams line up lead-outs to deliver their sprinter to the last corner in position.
   </p>

   <h2 id="train-road">Training for road races</h2>
   <p>
    Road racing fitness is built on endurance: long steady rides in zone 2 make up most of the training, so the late part of a long race
    doesn’t empty the tank; how much power you still have after hours of riding is called <Link
    to="/guides/cycling-durability/">durability</Link>. On top of that base, threshold intervals build the ability to hold a hard pace up a long climb, and VO2max
    intervals prepare you for the moments when the pace lifts on a climb and the group splits.
   </p>
   <WorkoutFigure structure={EXAMPLES.threshold.structure} caption="Threshold 3 × 10: sustained, evenly paced efforts like a long climb."/>
   <WorkoutFigure structure={EXAMPLES.vo2.structure} caption="VO2max 5 × 3: harder efforts for when the pace lifts on a climb."/>
   <p>
    Pacing matters as much as fitness on climbs. The <Link to="/tools/climb-calculator/" data-track="guide_to_tool">climb calculator</Link> shows
    how long a climb takes at a given power, which helps you decide whether you can follow a move or should ride your own tempo. Long
    training rides are also the place to practise eating and drinking on the bike.
   </p>

   <h2 id="train-crit">Training for criteriums</h2>
   <p>
    Crit fitness is about repeatability: going well above FTP for a few seconds out of each corner, recovering while the pace is still high,
    then doing it again. Each surge spends part of a limited reserve of work above threshold, which <Link
    to="/guides/critical-power-w-prime/">critical power and W′</Link> describe, and the float between surges decides how much comes back.
    Sessions of short surges with a “float” at tempo between them rehearse that pattern, and sprint work sharpens the
    finish. Endurance still matters, because a crit gets harder as the efforts pile up.
   </p>
   <WorkoutFigure structure={EXAMPLES.critSurges.structure} caption="Crit surges 2 × 10: 20 s at 130–150% FTP out of each “corner”, floating at 80–90% FTP between."/>
   <p>
    Skills count as much as watts. Practise cornering at speed, holding your line and riding close to other riders on group rides before
    your first crit. Load “Crit surges” or “30/30s” in the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> to
    adjust the efforts and download them as a FIT file.
   </p>

   <h2 id="both">Racing both: the omnium</h2>
   <p>
    An omnium combines several races into one overall result, and the <a href="https://berkeleyomnium.com" rel="noopener">Berkeley Omnium</a> puts
    the two formats on back-to-back days: the Berkeley Hills Road Race first, then the Berkeley Streets Criterium. The overall goes to the rider
    who can climb well enough to stay in contention on Day 1 and still has the snap for the crit on tired legs. Training for it means keeping
    both kinds of work in the plan and practising recovery between hard days.
    <Link to="/guides/berkeley-omnium/"> Racing the Berkeley Omnium</Link> covers both races and how to prepare.
   </p>

   <h2 id="first">Choosing a first race</h2>
   <p>
    Either can be a good start. A crit is short and on closed roads, and beginner fields such as Cat 5 are made for new racers, but it
    demands confident cornering in a tight pack. A road race asks for more fitness and pacing, with less time elbow to elbow. Most new
    racers find group rides are the best preparation for both.
   </p>

   <NextSteps items={[
    {to: '/guides/berkeley-omnium/', label: 'Racing the Berkeley Omnium', why: 'A road race and a crit on back-to-back days.'},
    {to: '/guides/endurance-threshold-vo2/', label: 'Endurance, threshold and VO2max', why: 'The workouts behind each kind of racing.'},
    {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Adjust crit surges and download a FIT file.', event: 'guide_to_tool'},
   ]}/>
  </Article>
 );
}
