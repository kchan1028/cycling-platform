import React, {useMemo} from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {pageMeta} from '../../site';
import {ClimbGearingChart} from '../../ClimbGearingChart';
import {CIRC_MM, GEARS, RIDER, climbTable, ratioFor, speedKmh, stepRange} from '../../climbGearing';
import {cadenceFor} from '../../gear';

const meta = pageMeta('/guides/gearing-for-climbs/');
const one = (v: number) => v.toFixed(1);

export default function GearingForClimbs() {
 const rows = useMemo(climbTable, []);
 const strong8 = Math.round(cadenceFor(speedKmh(3, 8), 34, 28, CIRC_MM));
 const easy8 = Math.round(cadenceFor(speedKmh(2, 8), 34, 28, CIRC_MM));
 const slowKmh = speedKmh(2, 8);
 const mPerMin = Math.round(slowKmh * 1000 / 60);
 const circM = (CIRC_MM / 1000).toFixed(2);
 const ratio = ratioFor(slowKmh, 70);
 const s28 = stepRange('11-speed 11–28'), s34 = stepRange('11-speed 11–34');

 return (
  <Article
   meta={meta}
   lede={`Work out how fast you’ll be going on the steepest climb you ride, decide what cadence you can hold for that long, and choose an easiest gear that gives that cadence at that speed. Speed on a climb depends mostly on watts per kilogram, so riders at different fitness levels need very different gearing: on an 8% climb in a 34 × 28 gear, a rider at 3 W/kg pedals at about ${strong8} rpm, while a rider at 2 W/kg is down to about ${easy8}.`}
   outline={[
    {id: 'speed', label: 'Speed sets the gear'},
    {id: 'cadence', label: 'Choose a cadence'},
    {id: 'options', label: 'Easier gears'},
    {id: 'tradeoff', label: 'The trade-off'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/climb-calculator/', label: 'Your speed on a climb'},
    {to: '/tools/gear-calculator/', label: 'Cadence in each gear'},
   ]}
   sources={[
    {label: 'Lucía, A., Hoyos, J. & Chicharro, J. L. (2001). Preferred pedalling cadence in professional cycling. Med Sci Sports Exerc 33(8), 1361–1366',
     href: 'https://doi.org/10.1097/00005768-200108000-00018', note: 'cadence on mountain climbs vs flat stages in Grand Tours'},
    {label: 'Ansley, L. & Cangley, P. (2009). Determinants of “optimal” cadence during cycling. European Journal of Sport Science 9(2), 61–85',
     href: 'https://doi.org/10.1080/17461390802684325', note: 'why the most economical cadence depends on power and on what is measured'},
    {label: 'Martin, J. C., et al. (1998). Validation of a mathematical model for road cycling power. Journal of Applied Biomechanics 14, 276–291',
     note: 'the model behind the climb speeds'},
   ]}
   methodology={<p>
    Climb speeds come from SurgeIQ Lab’s climb model (Martin et al., 1998), the same model as the <Link to="/tools/climb-calculator/">climb
    calculator</Link>, with its default drag, rolling resistance and drivetrain efficiency, no wind and steady power. Cadences and cog steps
    come from the <Link to="/tools/gear-calculator/">gear calculator</Link>’s geometry and example cassettes, with a 700 × {RIDER.tireMm} mm
    tyre estimated at {circM} m circumference. Real climbs vary in gradient, and real speeds vary with wind and surface. The cadence research
    covers professional riders and laboratory studies, so it describes what riders choose, not a target for any one rider. Drivetrain
    compatibility differs by manufacturer and model; check the published specifications for your parts. This guide is general information.
   </p>}
  >
   <h2 id="speed">Your speed on the climb sets the gear, and W/kg sets your speed</h2>
   <p>
    On a climb, most of your power goes into lifting you and the bike, so speed follows mainly from power divided by total weight.
    The <Link to="/guides/watts-per-kilogram/">watts per kilogram guide</Link> explains why. Gradient then decides how slow that is.
   </p>
   <p>
    For a {RIDER.riderKg} kg rider on a {RIDER.bikeKg} kg bike with 700 × {RIDER.tireMm} mm tyres, SurgeIQ Lab’s climb model gives these
    speeds, and the cadence they mean in three common easiest gears:
   </p>
   <div className="table-scroll">
    <table>
     <thead>
      <tr><th scope="col">Climb</th><th scope="col">Power</th><th scope="col">Speed</th>{GEARS.map(([r, c]) => <th key={c} scope="col" className="num">{r} × {c}</th>)}</tr>
     </thead>
     <tbody>
      {rows.map(r => (
       <tr key={`${r.wkg}-${r.gradient}`}>
        <th scope="row">{r.gradient}%</th>
        <td>{r.wkg} W/kg ({r.watts} W)</td>
        <td className="num">{one(r.kmh)} km/h</td>
        {r.cadences.map((c, i) => <td key={i} className="num">{Math.round(c)} rpm</td>)}
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <ClimbGearingChart/>
   <p>
    The same 34 × 28 gear is comfortable for one rider and a grind for the other. That’s why gearing advice that ignores your speed often
    misses. The <Link to="/tools/climb-calculator/" data-track="guide_to_tool">climb calculator</Link> gives your own speed on any gradient;
    use the steepest climb you ride for more than a few minutes, not the average of your rides.
   </p>

   <h2 id="cadence">Choose the cadence you want to hold, then find the gear that gives it</h2>
   <p>
    There is no single correct climbing cadence. When researchers measured seven professional riders in Grand Tours, they averaged about
    71 rpm on long mountain climbs against about 90 rpm on flat stages (Lucía et al., 2001). The most economical cadence also depends on power
    output and on what’s being measured (Ansley & Cangley, 2009). For most riders, a cadence you can hold steadily for the whole climb without
    grinding is a sensible target; the <Link to="/guides/cycling-cadence/">cadence guide</Link> explains the trade between force and leg speed.
   </p>
   <p>Once you have a speed and a cadence, the gear follows:</p>
   <p><strong>gear ratio needed = speed (metres per minute) ÷ (cadence × wheel circumference in metres)</strong></p>
   <p>
    The 2 W/kg rider on the 8% climb rides at {one(slowKmh)} km/h, which is {mPerMin} metres a minute. To hold 70 rpm on a {circM} m wheel,
    they need a ratio of about {mPerMin} ÷ (70 × {circM}) ≈ {ratio.toFixed(2)}: for example 34 × 41 or 30 × 36. That’s lower than a road
    double chainset with a typical road cassette reaches, which is why riders who climb steep roads at lower power often choose wider-range
    cassettes or the smaller chainrings found on gravel bikes.
   </p>
   <p>
    The <Link to="/tools/gear-calculator/" data-track="guide_to_tool">gear calculator</Link> does this for any setup: enter your chainrings,
    cassette and tyre size, set the cadence, and read off the speed in each gear.
   </p>

   <h2 id="options">Easier gears come from a smaller chainring or a bigger cog</h2>
   <p>Gear ratio is chainring teeth divided by cog teeth, so there are two ways to make the easiest gear easier:</p>
   <ul>
    <li>
     <strong>A smaller inner chainring.</strong> Going from 36 to 34 teeth makes every gear on that ring about {Math.round((36 / 34 - 1) * 100)}%
     easier. Chainsets have a minimum inner ring size set by their bolt pattern or design.
    </li>
    <li>
     <strong>A bigger largest cog.</strong> Going from 28 to 34 teeth lowers the easiest gear by about {Math.round((1 - 28 / 34) * 100)}%. The
     rear derailleur limits how big a cog it can handle and how much total range (capacity) it can take up.
    </li>
   </ul>
   <p>
    Before buying, check your rear derailleur’s specified maximum cog and capacity, and whether a longer chain is needed. Manufacturers
    publish these limits, and going beyond them usually means a different derailleur.
   </p>

   <h2 id="tradeoff">A wider range costs bigger jumps between cogs</h2>
   <p>
    A cassette has a fixed number of cogs, so spreading them over a wider range means bigger steps between them. On the gear calculator’s
    example 11-speed 11–28 cassette, each shift changes the gear by {s28.min}% to {s28.max}%; on the example 11–34, by {s34.min}% to
    {' '}{s34.max}%, with the biggest jumps among the smallest cogs. Bigger steps make your cadence jump more on each shift, which matters most in
    fast group riding on flatter roads.
   </p>
   <p>
    The gear calculator shows the step between each cog, so you can compare cassettes on both counts: how low the easiest gear goes, and how
    even the steps are where you ride most.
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
    {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'Your speed on the steepest climb you ride.', event: 'guide_to_tool'},
    {to: '/tools/gear-calculator/', label: 'Gear calculator', why: 'The cadence each gear needs at that speed.', event: 'guide_to_tool'},
    {to: '/guides/pacing-a-climb/', label: 'Pacing a climb', why: 'How hard to ride it once you’re geared for it.'},
   ]}/>
  </Article>
 );
}
