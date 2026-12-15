import React from 'react';
import {Link} from 'react-router-dom';
import Article from '../../Article';
import {NextSteps} from '../../components';
import {formatClock} from '../../climb';
import {pageMeta} from '../../site';
import {BIKE_KG, DISTANCE_KM, RATINGS, RIDER_A, RIDER_B, crossover, gapAt, powerSplit, ride, tradeoffs} from '../../wkg';
import {PowerSplitChart, RatingBands, TimeGapChart} from '../../WkgCharts';

const meta = pageMeta('/guides/watts-per-kilogram/');

const wkg = (watts: number, kg: number) => (watts / kg).toFixed(2);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const minSec = (s: number) => {
 const m = Math.floor(Math.round(s) / 60), r = Math.round(s) % 60;
 return m ? `${m} minute${m > 1 ? 's' : ''}${r ? ` ${r} seconds` : ''}` : `${r} seconds`;
};

export default function WattsPerKilogram() {
 const split = powerSplit();
 const cross = crossover();
 const flatGap = -gapAt(0), climbGap = gapAt(7);
 const steep = {a: ride(RIDER_A, 10).seconds, b: ride(RIDER_B, 10).seconds};
 const bodyRatio = (RIDER_A.watts / RIDER_A.kg) / (RIDER_B.watts / RIDER_B.kg) - 1;
 const systemRatio = (RIDER_A.watts / (RIDER_A.kg + BIKE_KG)) / (RIDER_B.watts / (RIDER_B.kg + BIKE_KG)) - 1;
 const t = tradeoffs();
 const wattsForOneKg = 3.5 / t.watts35 * t.bodyKg;

 return (
  <Article
   meta={meta}
   lede={<>Watts per kilogram (W/kg) is the power you can sustain divided by your body weight. It is the best single predictor of how fast
    you climb, because on a steep road most of your power goes into lifting you and the bike. On flat roads it predicts much less: there,
    absolute watts and aerodynamics decide. Use it to track your own climbing fitness and to plan climbs, not to rank yourself against
    everyone else.</>}
   outline={[
    {id: 'which', label: 'Which power, which weight'},
    {id: 'climbs', label: 'Why it decides climbs'},
    {id: 'flat', label: 'Where it stops mattering'},
    {id: 'ratings', label: 'Reading W/kg ratings'},
    {id: 'raise', label: 'Raising your W/kg'},
    {id: 'faq', label: 'Questions'},
   ]}
   tools={[
    {to: '/tools/climb-calculator/', label: 'Climb calculator'},
    {to: '/tools/power-zones/', label: 'Your W/kg at FTP'},
    {to: '/tools/workout-builder/', label: 'Workout builder'},
   ]}
   sources={[
    {label: 'Martin, J. C., et al. (1998). Validation of a mathematical model for road cycling power. Journal of Applied Biomechanics, 14, 276–291',
     note: 'the power model behind every time and power split on this page'},
    {label: 'Garmin: FTP Ratings (owner’s manual appendix)', href: 'https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-1F58FA8E-09FF-4E51-B9B4-C4B83ED1D6CE.html',
     note: 'the rating bands, based on Allen & Coggan, Training and Racing with a Power Meter (VeloPress, 2010)'},
    {label: 'Mountjoy, M., et al. (2023). 2023 International Olympic Committee’s (IOC) consensus statement on Relative Energy Deficiency in Sport (REDs). British Journal of Sports Medicine',
     note: 'health and performance effects of under-fuelling'},
   ]}
   methodology={<p>
    Times and power splits come from the same model as the <Link to="/tools/climb-calculator/">climb calculator</Link> (Martin et al., 1998):
    drag area 0.4 m², rolling resistance 0.005, air density 1.2 kg/m³, drivetrain efficiency 97.5%, no wind, steady power and the same drag
    area for every rider. Real rides differ with wind, drafting, road surface and pacing. The rating bands are Garmin’s published table as of
    November 2026; manufacturers revise these tables, so check the source for the current version. This guide is general information, not
    individual training or nutrition advice.
   </p>}
  >
   <h2 id="which">W/kg only means something when you say which power and which weight</h2>
   <p>
    A W/kg figure is a ratio, so it changes with both halves. A rider with a {RIDER_A.watts} W FTP who weighs {RIDER_A.kg} kg is
    at {wkg(RIDER_A.watts, RIDER_A.kg)} W/kg at threshold. Their best 5-minute power, or a 5-second sprint, gives a much higher number.
    All of them are “their W/kg”, and a <Link to="/guides/power-curve/">power curve</Link> shows them all at once.
   </p>
   <ul>
    <li>Power: when riders quote one number, they usually mean FTP divided by weight. Shorter efforts give higher numbers and matter for short
     climbs and attacks, so say which one you mean. <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link> covers how FTP is estimated.</li>
    <li>Weight: W/kg uses body weight, but a climb doesn’t care where the mass is. The bike, bottles and kit go up the hill too, so the physics
     works on total mass.</li>
   </ul>
   <p>That second point changes comparisons. Take two riders on {BIKE_KG} kg bikes:</p>
   <div className="table-scroll">
    <table>
     <thead><tr><th></th><th>{RIDER_A.label}</th><th>{RIDER_B.label}</th></tr></thead>
     <tbody>
      <tr><td>FTP</td><td>{RIDER_A.watts} W</td><td>{RIDER_B.watts} W</td></tr>
      <tr><td>Body weight</td><td>{RIDER_A.kg} kg</td><td>{RIDER_B.kg} kg</td></tr>
      <tr><td>W/kg (body)</td><td>{wkg(RIDER_A.watts, RIDER_A.kg)}</td><td>{wkg(RIDER_B.watts, RIDER_B.kg)}</td></tr>
      <tr><td>W/kg (body + bike)</td><td>{wkg(RIDER_A.watts, RIDER_A.kg + BIKE_KG)}</td><td>{wkg(RIDER_B.watts, RIDER_B.kg + BIKE_KG)}</td></tr>
     </tbody>
    </table>
   </div>
   <p>
    By body weight, {RIDER_A.label} has {pct(bodyRatio)} more W/kg. By total mass the gap is {pct(systemRatio)}. On a 10% climb in the model
    below, {RIDER_A.label} finishes {pct(steep.b / steep.a - 1)} faster, closer to the total-mass figure. A fixed bike weight is a bigger share
    of a light rider’s total, which narrows the light rider’s edge a little.
   </p>

   <h2 id="climbs">On climbs W/kg predicts speed, because gravity takes most of the power</h2>
   <p>
    Your power goes three places: lifting rider and bike against gravity, overcoming the tyres’ rolling resistance, and pushing air aside.
    Air resistance grows with the square of speed, so it dominates when you’re fast. On a climb you’re slow and fighting gravity, so the
    split flips. Here is where {RIDER_A.label}’s {RIDER_A.watts} W goes over {DISTANCE_KM} km:
   </p>
   <PowerSplitChart/>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Gradient</th><th>Gravity</th><th>Rolling</th><th>Air</th></tr></thead>
     <tbody>
      {split.map(r => <tr key={r.gradient}><td>{r.gradient}%</td><td>{pct(r.gravity)}</td><td>{pct(r.rolling)}</td><td>{pct(r.aero)}</td></tr>)}
     </tbody>
    </table>
   </div>
   <p>
    Once gravity takes 80–90% of the power, climbing speed depends almost entirely on watts divided by total mass. That’s why, on
    an {DISTANCE_KM} km climb at 7%, {RIDER_A.label} finishes about {minSec(climbGap)} ahead of {RIDER_B.label} despite
    producing {RIDER_B.watts - RIDER_A.watts} W less.
   </p>

   <h2 id="flat">On the flat, absolute watts and drag decide</h2>
   <p>
    Put the same two riders on a flat road and the result reverses. Over {DISTANCE_KM} km at 0%, {RIDER_B.label}’s
    extra {RIDER_B.watts - RIDER_A.watts} W makes them about {minSec(flatGap)} faster. Weight barely matters on the flat, where it only adds a
    little rolling resistance. What matters is watts against air resistance, and that depends on frontal area and position.
   </p>
   <TimeGapChart/>
   <p>
    In this example the riders are level at about {cross ? `${cross.toFixed(0)}%` : 'a gentle gradient'}. Below that, the stronger, heavier
    rider is faster; above it, the rider with more W/kg is. The crossover is specific to these two riders. It assumes the same drag area for
    both, and a bigger rider usually has a larger frontal area, which would favour the lighter rider a little sooner. Wind, drafting and
    pacing move it too.
   </p>
   <p>
    So W/kg is the number for climbs and hilly races. For time trials, flat road races and pulling on the front, absolute watts and your
    aerodynamic position tell you more. In a bunch, drafting cuts everyone’s air resistance, which is one reason a heavier, more powerful
    rider can sit in comfortably on the flat and still struggle on a long climb.
    The <Link to="/guides/road-race-vs-criterium/">road race vs criterium</Link> guide shows how this plays out in racing.
   </p>

   <h2 id="ratings">W/kg rating tables are rough bands; your own trend tells you more</h2>
   <p>
    Rating tables group FTP W/kg into broad levels. Garmin’s device manuals publish one, based on Hunter Allen and Andrew Coggan’s
    book <cite>Training and Racing with a Power Meter</cite>:
   </p>
   <RatingBands/>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Rating</th>{RATINGS.map(r => <th key={r.sex}>{r.sex} (FTP W/kg)</th>)}</tr></thead>
     <tbody>
      {[...RATINGS[0].bands].reverse().map(band => (
       <tr key={band.label}><td>{band.label}</td>
        {RATINGS.map(r => {
         const i = r.bands.findIndex(b => b.label === band.label), b = r.bands[i], next = r.bands[i + 1];
         return <td key={r.sex}>{!i ? `below ${next.from.toFixed(2)}` : next ? `${b.from.toFixed(2)}–${(next.from - .01).toFixed(2)}` : `${b.from.toFixed(2)} and above`}</td>;
        })}
       </tr>
      ))}
     </tbody>
    </table>
   </div>
   <p>
    Other published versions of the Coggan power profile use different cut-offs, so treat any band as approximate. The tables also inherit
    every error in your FTP estimate: a test that reads 5% high moves you up the table without changing how fast you climb.
   </p>
   <p>
    The more useful comparison is with yourself. If your FTP W/kg rises from 3.2 to 3.5, you will climb the same hills faster, whatever band
    that lands in. The <Link to="/tools/power-zones/" data-track="guide_to_tool">power zone calculator</Link> shows your W/kg at FTP each time
    you update your FTP.
   </p>

   <h2 id="raise">You can raise W/kg with more power or less mass, and power is the safer lever</h2>
   <p>
    On a climb a kilogram is a kilogram, whether it’s on you or on the bike. For a {t.rider.kg} kg rider holding {t.rider.watts} W
    ({wkg(t.rider.watts, t.rider.kg)} W/kg) on an {DISTANCE_KM} km, {t.gradient}% climb with an {BIKE_KG} kg bike, the model gives a time
    of {formatClock(t.base)}, and:
   </p>
   <div className="table-scroll">
    <table>
     <thead><tr><th>Change</th><th>Time saved</th></tr></thead>
     <tbody>
      <tr><td>1 kg less body weight</td><td>about {Math.round(t.bodyKg)} s</td></tr>
      <tr><td>1 kg less bike weight</td><td>about {Math.round(t.bikeKg)} s</td></tr>
      <tr><td>3.5 W more power</td><td>about {Math.round(t.watts35)} s</td></tr>
     </tbody>
    </table>
   </div>
   <p>On this climb, 1 kg is worth about {Math.round(wattsForOneKg)} W.</p>
   <p>
    Power comes from consistent training: building aerobic endurance, then adding threshold and VO2max work.
    <Link to="/guides/endurance-threshold-vo2/"> Endurance, threshold and VO2max</Link> explains each type, and
    the <Link to="/tools/workout-builder/" data-track="guide_to_tool">workout builder</Link> turns them into structured sessions you can ride.
   </p>
   <p>
    Mass is where riders get hurt. Under-fuelling to make weight can lead to Relative Energy Deficiency in Sport (REDs), which the
    International Olympic Committee links to lower bone density, hormonal disruption, illness, injury and lower performance. A lighter rider
    who can’t recover or hold power hasn’t improved their W/kg in any way that counts. If you want to change body composition, do it slowly,
    fuel your training, and talk to a doctor or a registered sports dietitian first. Lighter equipment costs money but carries none of
    that risk.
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
    {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'What your W/kg means on a real climb.', event: 'guide_to_tool'},
    {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Your zones in watts and your W/kg at FTP.', event: 'guide_to_tool'},
    {to: '/guides/pacing-a-climb/', label: 'Pacing a climb', why: 'How to spend your watts on the way up.'},
   ]}/>
  </Article>
 );
}
