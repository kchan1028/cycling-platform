import React, {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, NextSteps, PageHead, PublicLayout} from '../../components';
import {track} from '../../analytics';
import {pageMeta} from '../../site';
import {CASSETTES, CHAINRINGS, KMH_PER_MPH, RIMS, circumferenceMm, development, gearInches, parseTeeth, speedKmh, stepPct} from '../../gear';

const meta = pageMeta('/tools/gear-calculator/');

type Show = 'kmh' | 'mph' | 'dev' | 'inches';
const SHOW: {key: Show; label: string}[] = [
 {key: 'kmh', label: 'Speed (km/h)'}, {key: 'mph', label: 'Speed (mph)'}, {key: 'dev', label: 'Metres per pedal turn'}, {key: 'inches', label: 'Gear inches'},
];
const num = (text: string) => (text.trim() === '' ? NaN : Number(text));
const inRange = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high;

export default function GearCalculator() {
 const [ringsText, setRingsText] = useState('50, 34');
 const [cogsText, setCogsText] = useState(CASSETTES[3].cogs.join(', '));
 const [bsd, setBsd] = useState(622);
 const [tireText, setTireText] = useState('28');
 const [circText, setCircText] = useState('');
 const [rpmText, setRpmText] = useState('90');
 const [show, setShow] = useState<Show>('kmh');
 const started = useRef(false);
 const completed = useRef(false);

 const touched = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
  set(event.target.value);
  if (!started.current) { started.current = true; track('calculator_started', {tool: 'gear'}); }
 };

 const rings = parseTeeth(ringsText, 20, 60)?.sort((a, b) => b - a) ?? null;
 const cogs = parseTeeth(cogsText, 9, 52)?.sort((a, b) => a - b) ?? null;
 const tire = num(tireText), rpm = num(rpmText), customCirc = num(circText);
 const errors = [
  (!rings || rings.length > 3) && 'Enter one to three chainrings between 20 and 60 teeth, such as 50, 34.',
  (!cogs || cogs.length > 14) && 'Enter up to 14 cogs between 9 and 52 teeth, such as 11, 12, 13.',
  !inRange(tire, 18, 70) && 'Enter a tyre width between 18 and 70 mm.',
  circText.trim() !== '' && !inRange(customCirc, 1500, 2500) && 'Enter a measured circumference between 1,500 and 2,500 mm, or leave it blank.',
  !inRange(rpm, 30, 150) && 'Enter a cadence between 30 and 150 rpm.',
 ].filter(Boolean) as string[];
 const ok = errors.length === 0 && rings && cogs;
 const circ = circText.trim() !== '' && inRange(customCirc, 1500, 2500) ? customCirc : circumferenceMm(bsd, tire);
 const diameter = circ / Math.PI;

 useEffect(() => {
  if (ok && started.current && !completed.current) { completed.current = true; track('calculator_completed', {tool: 'gear'}); }
 }, [ok]);

 const cell = (ring: number, cog: number) => {
  if (show === 'kmh') return speedKmh(ring, cog, circ, rpm).toFixed(1);
  if (show === 'mph') return (speedKmh(ring, cog, circ, rpm) / KMH_PER_MPH).toFixed(1);
  if (show === 'dev') return development(ring, cog, circ).toFixed(2);
  return gearInches(ring, cog, diameter).toFixed(1);
 };
 const unit = show === 'kmh' ? `km/h at ${rpm} rpm` : show === 'mph' ? `mph at ${rpm} rpm` : show === 'dev' ? 'metres per pedal turn' : 'gear inches';
 const easiest = ok ? speedKmh(rings![rings!.length - 1], cogs![cogs!.length - 1], circ, rpm) : 0;
 const hardest = ok ? speedKmh(rings![0], cogs![0], circ, rpm) : 0;

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Enter your chainrings, cassette and tyre size to see how fast each gear goes at your cadence, how far it moves you per pedal turn, and how big the jumps between cogs are. Free, with no signup."/>
   <div className="wrap tool">
    <form onSubmit={e => e.preventDefault()} aria-label="Gear calculator">
     <div className="field">
      <label htmlFor="rings">Chainrings (teeth)</label>
      <input id="rings" value={ringsText} onChange={touched(setRingsText)} placeholder="e.g. 50, 34"/>
      <div className="chips" role="group" aria-label="Common chainrings">
       {CHAINRINGS.map(r => <button key={r.join('/')} type="button" className="chip" aria-pressed={ringsText === r.join(', ')} onClick={() => setRingsText(r.join(', '))}>{r.join('/')}</button>)}
      </div>
     </div>
     <div className="field">
      <label htmlFor="cogs">Cassette cogs (teeth)</label>
      <input id="cogs" value={cogsText} onChange={touched(setCogsText)} placeholder="e.g. 11, 12, 13, 14" style={{maxWidth: 'none'}}/>
      <div className="chips" role="group" aria-label="Example cassettes">
       {CASSETTES.map(c => <button key={c.label} type="button" className="chip" aria-pressed={cogsText === c.cogs.join(', ')} onClick={() => setCogsText(c.cogs.join(', '))}>{c.label}</button>)}
      </div>
      <small>Example spacings. Check your own cassette’s cog list; the same range can be spaced differently.</small>
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="rim">Wheel size</label>
       <select id="rim" value={bsd} onChange={e => setBsd(Number(e.target.value))}>
        {RIMS.map(r => <option key={r.bsd} value={r.bsd}>{r.label}</option>)}
       </select>
      </div>
      <div className="field">
       <label htmlFor="tire">Tyre width (mm)</label>
       <input id="tire" inputMode="numeric" type="number" min={18} max={70} value={tireText} onChange={touched(setTireText)}/>
      </div>
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="rpm">Cadence (rpm)</label>
       <input id="rpm" inputMode="numeric" type="number" min={30} max={150} value={rpmText} onChange={touched(setRpmText)}/>
      </div>
      <div className="field">
       <label htmlFor="circ">Measured circumference (mm, optional)</label>
       <input id="circ" inputMode="numeric" type="number" min={1500} max={2500} placeholder={String(Math.round(circumferenceMm(bsd, inRange(tire, 18, 70) ? tire : 28)))} value={circText} onChange={touched(setCircText)}/>
       <small>Overrides the estimate from wheel and tyre size.</small>
      </div>
     </div>
     {errors.map(e => <p key={e} role="alert" style={{color: '#ffb84d', margin: 0}}>{e}</p>)}
     <small className="muted">Nothing you enter is sent or stored.</small>
    </form>

    <div className="result" aria-live="polite">
     {ok ? (
      <>
       <div className="stat-row">
        <div><span>Easiest gear at {rpm} rpm</span><strong>{easiest.toFixed(1)} km/h</strong></div>
        <div><span>Hardest gear at {rpm} rpm</span><strong>{hardest.toFixed(1)} km/h</strong></div>
        <div><span>Wheel circumference</span><strong>{Math.round(circ)} mm</strong></div>
       </div>
       <div className="chips" role="group" aria-label="What the table shows">
        {SHOW.map(s => <button key={s.key} type="button" className="chip" aria-pressed={show === s.key} onClick={() => setShow(s.key)}>{s.label}</button>)}
       </div>
       <div className="table-scroll">
        <table>
         <caption className="muted small" style={{textAlign: 'left', captionSide: 'top', paddingBottom: 6}}>Each cell: {unit}. Step is the jump from the next smaller cog.</caption>
         <thead><tr><th scope="col">Cog</th>{rings!.map(r => <th key={r} scope="col" className="num">{r}T ring</th>)}<th scope="col" className="num">Step</th></tr></thead>
         <tbody>
          {cogs!.map((cog, i) => (
           <tr key={cog}>
            <th scope="row" className="num">{cog}T</th>
            {rings!.map(r => <td key={r} className="num">{cell(r, cog)}</td>)}
            <td className="num muted">{i === 0 ? '' : `${Math.round(stepPct(cogs![i - 1], cog))}%`}</td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      </>
     ) : (
      <p className="muted" style={{marginTop: 0}}>Your gear table appears here.</p>
     )}
    </div>
   </div>

   <div className="wrap">
    <div className="prose">
     <h2 id="read">Reading the table</h2>
     <p>
      Each cell is one chainring and cog combination. Speed is what that gear gives at the cadence you entered; metres per pedal turn (also
      called development or rollout) and gear inches describe the gear without any cadence, so you can compare bikes and wheel sizes directly.
      The step column shows how big each shift is: the percentage by which each cog is larger than the one before it. Small, even steps keep your cadence steady when you
      shift; big steps are where cadence drops or jumps on a shift, which matters most in fast group riding.
     </p>
     <p>
      Not every combination is worth riding. Big ring with the biggest cogs, or small ring with the smallest, crosses the chain at a steep angle,
      which is noisier and wears parts faster, and the same gear usually exists on the other ring.
     </p>

     <h2 id="climbs">Choosing gears for climbs</h2>
     <p>
      Work backwards from the climb. The <Link to="/tools/climb-calculator/">climb calculator</Link> gives your speed on a gradient at your
      power; find that speed in your easiest gear here and check the cadence it needs. If your easiest gear forces a cadence well below what you
      normally ride, a smaller chainring or bigger cog will make long climbs easier on your legs. The <Link to="/guides/cycling-cadence/">cadence
      guide</Link> explains why the same watts feel different at different cadences, and <Link to="/guides/gearing-for-climbs/">gearing for climbs</Link> works through
      the whole calculation with examples.
     </p>

     <h2 id="method">Methodology</h2>
     <p>
      Gear ratio is chainring teeth divided by cog teeth. Wheel diameter is the ISO rim bead seat diameter (622 mm for 700c and 29", 584 mm for
      650b, 559 mm for 26") plus twice the tyre width, and circumference is π times that diameter. A loaded tyre rolls slightly smaller than
      this, so a measured rollout (mark the tyre, roll one full turn with your weight on the bike, measure the distance) is more accurate;
      enter it in the optional field. Speed is metres per pedal turn × cadence. Gear inches is the ratio times wheel diameter in inches, the
      old penny-farthing convention. Cassette presets are example spacings, not any one manufacturer’s specification.
     </p>

     <NextSteps items={[
      {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'Your speed on a climb, to match against your easiest gear.'},
      {to: '/guides/cycling-cadence/', label: 'Cycling cadence', why: 'Why cadence matters for the same power.'},
      {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Add cadence targets to a structured workout.', event: 'guide_to_tool'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
